import { reddit, redis } from '@devvit/web/server'
import { addDays } from '../../shared/baseline'
import type { Difficulty } from '../../shared/types/puzzle'
import { formatTime } from '../../shared/utils/format'
import { ensurePostIdPrefix, leaderboardKey, leaderboardMetaKey, parseLeaderboardMeta } from '../routes/utils'
import { readPostStamp } from './puzzle-number'

// The daily results comment: when the morning post for a date goes up, the app
// comments on it with the previous date's fastest solvers, tagged with u/, and
// how many solved. A tag sends each tagged player a Reddit notification that
// lands on today's puzzle, and the comment adds activity to the new post.
//
// Reddit sends no mention notifications for a comment that tags more than three
// users, so it tags exactly the top three of one board. Hard is shown first,
// falling back to Medium then Easy when nobody solved the harder board.
// A previous date's boards are its daily post plus its evening catch-up, if any.

export const RESULTS_TAGGED = 3
const RESULTS_ORDER: readonly Difficulty[] = ['hard', 'medium', 'easy']
const DIFFICULTY_LABEL: Record<Difficulty, string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard' }
const UNKNOWN_PLAYER = 'Unknown player'
const CLAIM = 'pending'
// Reddit usernames: 3 to 20 letters, digits, `_` or `-`.
const USERNAME = /^[A-Za-z0-9_-]{3,20}$/

export type ResultsSolver = { username: string; timeSeconds: number }

export type DateResults = {
  number: number
  solvers: number
  difficulty: Difficulty
  top: ResultsSolver[]
}

export type ResultsCommentOutcome =
  | { status: 'posted'; commentId: string }
  | { status: 'skipped'; reason: 'already_posted' | 'no_results' }
  | { status: 'failed'; message: string }

const resultsCommentKey = (date: string): string => `results-comment:${date}`

const recordedPost = (record: string | null | undefined): string | null =>
  record && record.startsWith('t3_') ? record : null

/** The previous date's posts: its daily post first, then its catch-up. */
const datePosts = async (date: string): Promise<string[]> => {
  const [daily, catchUp] = await Promise.all([
    redis.get(`puzzle:daily-post:${date}`),
    redis.get(`puzzle:daily-post:${date}:catch-up`),
  ])
  return [recordedPost(daily), recordedPost(catchUp)].filter((id): id is string => id !== null)
}

// Each post's top few on one board, merged: a player on both posts keeps their faster time.
const topSolvers = async (postIds: readonly string[], difficulty: Difficulty) => {
  const best = new Map<string, ResultsSolver>()
  for (const postId of postIds) {
    const puzzleId = `${postId}:${difficulty}`
    // Read past the tag count so unnamed or invalid entries can be skipped.
    const ranked = await redis.zRange(leaderboardKey(puzzleId), 0, RESULTS_TAGGED * 3 - 1, {
      by: 'rank',
    })
    if (ranked.length === 0) continue
    const metas = await redis.hMGet(
      leaderboardMetaKey(puzzleId),
      ranked.map((entry) => entry.member)
    )
    ranked.forEach((entry, index) => {
      const { username } = parseLeaderboardMeta(metas[index] ?? undefined)
      if (username === UNKNOWN_PLAYER || !USERNAME.test(username)) return
      const known = best.get(entry.member)
      if (!known || entry.score < known.timeSeconds) {
        best.set(entry.member, { username, timeSeconds: entry.score })
      }
    })
  }
  return [...best.values()]
    .sort((a, b) => a.timeSeconds - b.timeSeconds)
    .slice(0, RESULTS_TAGGED)
}

const countSolvers = async (postIds: readonly string[]): Promise<number> => {
  const solvers = new Set<string>()
  for (const postId of postIds) {
    for (const difficulty of RESULTS_ORDER) {
      const members = await redis.zRange(leaderboardKey(`${postId}:${difficulty}`), 0, -1, {
        by: 'rank',
      })
      for (const { member } of members) solvers.add(member)
    }
  }
  return solvers.size
}

/** A date's results, or null when it had no post, no number or no named solver. */
export const readDateResults = async (date: string): Promise<DateResults | null> => {
  const postIds = await datePosts(date)
  const first = postIds[0]
  if (!first) return null
  const stamp = await readPostStamp(first)
  if (!stamp) return null
  for (const difficulty of RESULTS_ORDER) {
    const top = await topSolvers(postIds, difficulty)
    if (top.length === 0) continue
    return { number: stamp.number, solvers: await countSolvers(postIds), difficulty, top }
  }
  return null
}

const MEDALS = ['🥇', '🥈', '🥉'] as const

export const formatResultsComment = ({ number, solvers, difficulty, top }: DateResults): string =>
  [
    `**Binary Grid #${number} results**`,
    '',
    `Fastest on ${DIFFICULTY_LABEL[difficulty]}:`,
    '',
    ...top.map(
      ({ username, timeSeconds }, index) =>
        `${MEDALS[index] ?? `${index + 1}.`} u/${username} · ${formatTime(timeSeconds)}  `
    ),
    '',
    `${solvers} ${solvers === 1 ? 'player' : 'players'} solved #${number}. Can you make the list today?`,
  ].join('\n')

/**
 * Comments yesterday's results on a date's morning post, once per date. A
 * failure releases the date so a retry of the post can try again, and never
 * fails the post itself: callers ignore the outcome except for logs.
 */
export const postResultsComment = async (
  date: string,
  postId: string
): Promise<ResultsCommentOutcome> => {
  const key = resultsCommentKey(date)
  try {
    if (!(await redis.set(key, CLAIM, { nx: true }))) {
      return { status: 'skipped', reason: 'already_posted' }
    }
  } catch (error) {
    return { status: 'failed', message: error instanceof Error ? error.message : 'Unknown error' }
  }
  let comment: Awaited<ReturnType<typeof reddit.submitComment>>
  try {
    const results = await readDateResults(addDays(date, -1))
    if (!results) {
      // Kept, so a retry of the post doesn't read the boards again.
      await redis.set(key, 'none')
      return { status: 'skipped', reason: 'no_results' }
    }
    comment = await reddit.submitComment({
      id: ensurePostIdPrefix(postId),
      text: formatResultsComment(results),
    })
  } catch (error) {
    // Reddit never got the comment, so a retry of the post may try again.
    await redis.del(key).catch(() => undefined)
    return { status: 'failed', message: error instanceof Error ? error.message : 'Unknown error' }
  }
  // The comment is up: the claim stays even if these steps fail, so it never posts twice.
  await redis.set(key, comment.id).catch(() => undefined)
  try {
    // Marks it as the app's; the score thread keeps the sticky slot.
    await comment.distinguish(false)
  } catch {
    // An app that isn't a moderator can't distinguish; the comment still stands.
  }
  return { status: 'posted', commentId: comment.id }
}
