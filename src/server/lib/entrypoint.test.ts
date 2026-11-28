import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@devvit/web/server', async () =>
  (await import('../test-helpers/devvit-fake')).createDevvitServerFake()
)

import { redis } from '@devvit/web/server'
import { MAX_ENTRYPOINTS } from '../../shared/entrypoint'
import { recordAppOpenEntrypoint } from './entrypoint'
import { ANALYTICS_TTL_SECONDS } from './growth'

const DATE = '2026-11-28'
const KEY = `daily:${DATE}:entrypoint:app_open`

describe('recordAppOpenEntrypoint', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    ;(redis as unknown as { __clearStore: () => void }).__clearStore()
  })

  it('counts opens per surface and expires the day with the other analytics', async () => {
    await recordAppOpenEntrypoint('feed', DATE)
    await recordAppOpenEntrypoint('feed', DATE)
    await recordAppOpenEntrypoint('bad value!', DATE)

    expect(await redis.hGetAll(KEY)).toEqual({ feed: '2', other: '1' })
    expect(redis.expire).toHaveBeenCalledWith(KEY, ANALYTICS_TTL_SECONDS)
  })

  it('counts a new surface as other once the day holds the maximum', async () => {
    for (let index = 0; index < MAX_ENTRYPOINTS; index += 1) {
      await recordAppOpenEntrypoint(`surface${index}`, DATE)
    }
    await recordAppOpenEntrypoint('latecomer', DATE)
    await recordAppOpenEntrypoint('surface0', DATE)

    const counts = await redis.hGetAll(KEY)
    expect(Object.keys(counts)).toHaveLength(MAX_ENTRYPOINTS + 1)
    expect(counts.other).toBe('1')
    expect(counts.surface0).toBe('2')
    expect(counts.latecomer).toBeUndefined()
  })
})
