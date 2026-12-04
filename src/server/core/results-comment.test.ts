import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const fake = await vi.hoisted(async () =>
  (await import('../test-helpers/devvit-fake')).createDevvitServerFake()
)
vi.mock('@devvit/web/server', () => fake)

import app from '../routes/index'
import { formatResultsComment } from './results-comment'

const MORNING_TASK = '/internal/schedule/daily-morning'
const EVENING_TASK = '/internal/schedule/daily-evening'
const DAY_ONE_MORNING = new Date('2026-10-22T08:00:00.000Z')
const DAY_ONE_EVENING = new Date('2026-10-22T20:00:00.000Z')
const DAY_TWO_MORNING = new Date('2026-10-23T08:00:00.000Z')
const DAY_TWO_EVENING = new Date('2026-10-23T20:00:00.000Z')

let postCount = 0
const distinguish = vi.fn(() => Promise.resolve())

const runTask = async (path: string, at: Date) => {
  vi.setSystemTime(at)
  const name = path === MORNING_TASK ? 'daily-post-morning' : 'daily-post-evening'
  const response = await app.fetch(
    new Request(`http://localhost${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name }),
    })
  )
  return { status: response.status, body: await response.json() }
}

const solve = async (postId: string, difficulty: string, userId: string, username: string, time: number) => {
  const puzzleId = `${postId}:${difficulty}`
  await fake.redis.zAdd(`leaderboard:${puzzleId}`, { member: userId, score: time })
  await fake.redis.hSet(`leaderboard:${puzzleId}:meta`, {
    [userId]: JSON.stringify({ username, avatarUrl: null, attempts: 1 }),
  })
}

const resultsComments = () =>
  fake.reddit.submitComment.mock.calls
    .map(([options]) => options as unknown as { id: string; text: string })
    .filter(({ text }) => text.includes('results**'))

beforeEach(() => {
  vi.resetAllMocks()
  vi.useFakeTimers({ toFake: ['Date'] })
  fake.redis.__clearStore()
  postCount = 0
  fake.reddit.submitCustomPost.mockImplementation(() => {
    postCount += 1
    return Promise.resolve({ id: `t3_post_${postCount}` })
  })
  fake.reddit.submitComment.mockImplementation(() =>
    Promise.resolve({ id: 't1_comment_123', distinguish })
  )
  fake.settings.getAll.mockResolvedValue({})
})

afterEach(() => {
  vi.useRealTimers()
})

describe('daily results comment', () => {
  it("comments yesterday's top three on Hard, tagged, on today's morning post", async () => {
    await runTask(MORNING_TASK, DAY_ONE_MORNING)
    await solve('t3_post_1', 'hard', 't2_a', 'alice', 95)
    await solve('t3_post_1', 'hard', 't2_b', 'bob', 42)
    await solve('t3_post_1', 'hard', 't2_c', 'carol', 61)
    await solve('t3_post_1', 'hard', 't2_d', 'dave', 120)
    await solve('t3_post_1', 'easy', 't2_e', 'erin', 10)

    const result = await runTask(MORNING_TASK, DAY_TWO_MORNING)

    expect(result.status).toBe(200)
    const comments = resultsComments()
    expect(comments).toHaveLength(1)
    expect(comments[0]?.id).toBe('t3_post_2')
    const text = comments[0]?.text ?? ''
    expect(text).toContain('**Binary Grid #1 results**')
    expect(text).toContain('Fastest on Hard')
    expect(text.indexOf('u/bob')).toBeLessThan(text.indexOf('u/carol'))
    expect(text.indexOf('u/carol')).toBeLessThan(text.indexOf('u/alice'))
    expect(text).not.toContain('u/dave')
    expect(text).not.toContain('u/erin')
    expect(text).toContain('5 players solved #1')
    expect(distinguish).toHaveBeenCalledWith(false)
  })

  it('falls back to Medium when nobody solved Hard', async () => {
    await runTask(MORNING_TASK, DAY_ONE_MORNING)
    await solve('t3_post_1', 'medium', 't2_a', 'alice', 50)

    await runTask(MORNING_TASK, DAY_TWO_MORNING)

    const text = resultsComments()[0]?.text ?? ''
    expect(text).toContain('Fastest on Medium')
    expect(text).toContain('1 player solved #1')
  })

  it("merges the evening catch-up's board, keeping each player's faster time", async () => {
    fake.settings.getAll.mockResolvedValue({ dailyPostSlot: ['twice'] })
    await runTask(MORNING_TASK, DAY_ONE_MORNING)
    await runTask(EVENING_TASK, DAY_ONE_EVENING)
    await solve('t3_post_1', 'hard', 't2_a', 'alice', 90)
    await solve('t3_post_2', 'hard', 't2_a', 'alice', 30)
    await solve('t3_post_2', 'hard', 't2_b', 'bob', 40)

    await runTask(MORNING_TASK, DAY_TWO_MORNING)
    await runTask(EVENING_TASK, DAY_TWO_EVENING)

    const comments = resultsComments()
    expect(comments).toHaveLength(1)
    expect(comments[0]?.id).toBe('t3_post_3')
    const text = comments[0]?.text ?? ''
    expect(text).toContain('u/alice · 00:30')
    expect(text).toContain('2 players solved #1')
  })

  it('posts nothing when yesterday had no solvers, or no post', async () => {
    await runTask(MORNING_TASK, DAY_ONE_MORNING)
    await runTask(MORNING_TASK, DAY_TWO_MORNING)
    expect(resultsComments()).toHaveLength(0)
  })

  it('never fails the post when the comment fails, and comments once', async () => {
    await runTask(MORNING_TASK, DAY_ONE_MORNING)
    await solve('t3_post_1', 'hard', 't2_a', 'alice', 50)
    fake.reddit.submitComment.mockImplementation((options: unknown) =>
      (options as { text: string }).text.includes('results**')
        ? Promise.reject(new Error('Reddit is down'))
        : Promise.resolve({ id: 't1_comment_123', distinguish })
    )

    const result = await runTask(MORNING_TASK, DAY_TWO_MORNING)

    expect(result.status).toBe(200)
    expect(result.body.status).toBe('posted')
    expect(await fake.redis.get('results-comment:2026-10-23')).toBeUndefined()
  })

  it('skips players without a valid username', async () => {
    await runTask(MORNING_TASK, DAY_ONE_MORNING)
    await solve('t3_post_1', 'hard', 't2_a', 'Unknown player', 20)
    await solve('t3_post_1', 'hard', 't2_b', 'bob', 40)

    await runTask(MORNING_TASK, DAY_TWO_MORNING)

    const text = resultsComments()[0]?.text ?? ''
    expect(text).toContain('🥇 u/bob')
    expect(text).not.toContain('Unknown')
  })
})

describe('formatResultsComment', () => {
  it('tags at most three players', () => {
    const text = formatResultsComment({
      number: 7,
      solvers: 3,
      difficulty: 'hard',
      top: [
        { username: 'a_1', timeSeconds: 5 },
        { username: 'b_2', timeSeconds: 65 },
        { username: 'c_3', timeSeconds: 70 },
      ],
    })
    expect(text.match(/u\//g)).toHaveLength(3)
    expect(text).toContain('🥈 u/b_2 · 01:05')
  })
})
