import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@devvit/web/client', () => ({ showShareSheet: vi.fn(), getShareData: vi.fn() }))

import { getShareData, showShareSheet } from '@devvit/web/client'
import { formatResultShareText, openedFromSharedResult, shareResult } from './share-sheet'

const SOLVE = { dayNumber: 42, completionTime: 83, difficulty: 'medium', streak: 5 } as const

beforeEach(() => {
  vi.mocked(showShareSheet).mockReset()
  vi.mocked(getShareData).mockReset()
})

describe('formatResultShareText', () => {
  it('adds the challenge line under the score', () => {
    expect(formatResultShareText(SOLVE)).toMatch(/^Binary Grid #42 .+\nCan you beat my time\?$/u)
  })
})

describe('shareResult', () => {
  it('opens the share sheet with the score and the shared-result marker', async () => {
    vi.mocked(showShareSheet).mockResolvedValue(undefined)

    await expect(shareResult(SOLVE)).resolves.toBe(true)
    expect(showShareSheet).toHaveBeenCalledWith({
      title: 'Binary Grid #42',
      text: formatResultShareText(SOLVE),
      data: 'result',
    })
  })

  it('resolves false when Reddit cannot open it', async () => {
    vi.mocked(showShareSheet).mockRejectedValue(new Error('no client'))

    await expect(shareResult(SOLVE)).resolves.toBe(false)
  })
})

describe('openedFromSharedResult', () => {
  it('is true only for a shared result', () => {
    vi.mocked(getShareData).mockReturnValue('result')
    expect(openedFromSharedResult()).toBe(true)

    vi.mocked(getShareData).mockReturnValue(undefined)
    expect(openedFromSharedResult()).toBe(false)
  })

  it('is false outside Reddit', () => {
    vi.mocked(getShareData).mockImplementation(() => {
      throw new Error('no context')
    })
    expect(openedFromSharedResult()).toBe(false)
  })
})
