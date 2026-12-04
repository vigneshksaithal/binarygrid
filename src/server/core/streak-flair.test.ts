import { beforeEach, describe, expect, it, vi } from 'vitest'

const fake = await vi.hoisted(async () =>
  (await import('../test-helpers/devvit-fake')).createDevvitServerFake()
)
vi.mock('@devvit/web/server', () => fake)

import { FAKE_USER_ID } from '../test-helpers/devvit-fake'
import { isReplaceableFlair, syncStreakFlair } from './streak-flair'

const withFlair = (flair: { flairText?: string; flairCssClass?: string } | undefined) =>
  fake.reddit.getUserByUsername.mockResolvedValue({
    getUserFlairBySubreddit: () => Promise.resolve(flair),
  })

describe('isReplaceableFlair', () => {
  it('replaces no flair and the streak flair this app set', () => {
    expect(isReplaceableFlair(undefined)).toBe(true)
    expect(isReplaceableFlair({})).toBe(true)
    expect(isReplaceableFlair({ flairText: '🔥 9-day streak' })).toBe(true)
  })

  it('keeps flair a player or moderator chose', () => {
    expect(isReplaceableFlair({ flairText: 'Puzzle nerd' })).toBe(false)
    expect(isReplaceableFlair({ flairText: '🔥 9-day streak and counting' })).toBe(false)
    expect(isReplaceableFlair({ flairCssClass: 'gold' })).toBe(false)
  })
})

describe('syncStreakFlair', () => {
  beforeEach(() => fake.reset())

  it('sets the streak flair on a player with no flair', async () => {
    await syncStreakFlair(FAKE_USER_ID, 'alice', 5)

    expect(fake.reddit.setUserFlair).toHaveBeenCalledWith({
      subredditName: 'binarygrid',
      username: 'alice',
      text: '🔥 5-day streak',
    })
  })

  it('leaves a one-day streak alone', async () => {
    await syncStreakFlair(FAKE_USER_ID, 'alice', 1)

    expect(fake.reddit.setUserFlair).not.toHaveBeenCalled()
  })

  it('never overwrites flair the player chose', async () => {
    withFlair({ flairText: 'Puzzle nerd' })

    await syncStreakFlair(FAKE_USER_ID, 'alice', 5)

    expect(fake.reddit.setUserFlair).not.toHaveBeenCalled()
  })

  it('updates its own flair when the streak grows', async () => {
    withFlair({ flairText: '🔥 5-day streak' })

    await syncStreakFlair(FAKE_USER_ID, 'alice', 6)

    expect(fake.reddit.setUserFlair).toHaveBeenCalledWith(
      expect.objectContaining({ text: '🔥 6-day streak' })
    )
  })

  it('makes no Reddit call when the flair already shows the streak', async () => {
    await syncStreakFlair(FAKE_USER_ID, 'alice', 5)
    fake.reddit.getUserByUsername.mockClear()
    fake.reddit.setUserFlair.mockClear()

    await syncStreakFlair(FAKE_USER_ID, 'alice', 5)

    expect(fake.reddit.getUserByUsername).not.toHaveBeenCalled()
    expect(fake.reddit.setUserFlair).not.toHaveBeenCalled()
  })

  it('skips a player Reddit cannot find', async () => {
    fake.reddit.getUserByUsername.mockResolvedValue(undefined)

    await syncStreakFlair(FAKE_USER_ID, 'alice', 5)

    expect(fake.reddit.setUserFlair).not.toHaveBeenCalled()
  })
})
