import { context, reddit, redis } from '@devvit/web/server'

// Streak flair: "🔥 12-day streak" next to a player's name in every comment on the
// subreddit. It shows the streak to everyone reading the subreddit, which a score
// comment can't. It never replaces flair a player or moderator chose: only an empty
// flair or one this app wrote is changed.

/** Streaks shorter than this leave flair alone, so one solve doesn't stamp everyone. */
export const MIN_FLAIR_STREAK = 2

const FLAIR_PATTERN = /^🔥 \d+-day streak$/u

export const formatStreakFlair = (streak: number): string => `🔥 ${streak}-day streak`

const lastFlairKey = (userId: string): string => `user:${userId}:flair:streak`

type FlairShape = { flairText?: string | undefined; flairCssClass?: string | undefined }

/** True when the player has no flair at all, or the streak flair this app set. */
export const isReplaceableFlair = (flair: FlairShape | undefined): boolean => {
  if (!flair?.flairText) return !flair?.flairCssClass
  return FLAIR_PATTERN.test(flair.flairText)
}

const canReplaceFlair = async (username: string, subredditName: string): Promise<boolean> => {
  const user = await reddit.getUserByUsername(username)
  if (!user) return false
  return isReplaceableFlair(await user.getUserFlairBySubreddit(subredditName))
}

/**
 * Sets the player's flair to their streak. It skips a streak the flair already shows,
 * so most solves make no Reddit call. Callers run it in the background: a missing
 * flair permission or any Reddit error must never fail a solve.
 */
export const syncStreakFlair = async (
  userId: string,
  username: string,
  streak: number
): Promise<void> => {
  const { subredditName } = context
  if (!subredditName || streak < MIN_FLAIR_STREAK) return

  const text = formatStreakFlair(streak)
  if ((await redis.get(lastFlairKey(userId))) === text) return

  if (!(await canReplaceFlair(username, subredditName))) return

  await reddit.setUserFlair({ subredditName, username, text })
  await redis.set(lastFlairKey(userId), text)
}
