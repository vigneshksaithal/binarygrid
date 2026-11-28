import { describe, expect, it } from 'vitest'
import {
  describeEntrypoints,
  MAX_ENTRYPOINTS,
  normalizeEntrypoint,
  pickEntrypointField,
  summarizeEntrypoints,
} from './entrypoint'

describe('normalizeEntrypoint', () => {
  it('keeps a plain surface name, lowercased and trimmed', () => {
    expect(normalizeEntrypoint(' Feed_Home ')).toBe('feed_home')
    expect(normalizeEntrypoint('games-hub')).toBe('games-hub')
  })

  it('names a missing or blank value unknown', () => {
    expect(normalizeEntrypoint(undefined)).toBe('unknown')
    expect(normalizeEntrypoint('')).toBe('unknown')
    expect(normalizeEntrypoint('   ')).toBe('unknown')
  })

  it('folds values that are too long or hold other characters into other', () => {
    expect(normalizeEntrypoint('a'.repeat(41))).toBe('other')
    expect(normalizeEntrypoint('feed home')).toBe('other')
    expect(normalizeEntrypoint('feed:home')).toBe('other')
    expect(normalizeEntrypoint('t2_abc/../x')).toBe('other')
  })

  it('accepts a 40-character name', () => {
    expect(normalizeEntrypoint('a'.repeat(40))).toBe('a'.repeat(40))
  })
})

describe('pickEntrypointField', () => {
  const fullHash = Array.from({ length: MAX_ENTRYPOINTS }, (_, index) => `surface${index}`)

  it('uses the surface while the hash has room for a new field', () => {
    expect(pickEntrypointField('feed', ['subreddit'])).toBe('feed')
  })

  it('keeps counting a surface the hash already holds, even when full', () => {
    expect(pickEntrypointField('surface3', fullHash)).toBe('surface3')
  })

  it('counts a new surface as other once the hash is full', () => {
    expect(pickEntrypointField('feed', fullHash)).toBe('other')
  })
})

describe('summarizeEntrypoints', () => {
  it('adds the days together and lists surfaces by share, largest first', () => {
    const summary = summarizeEntrypoints([
      { feed: '6', subreddit: '2' },
      { feed: '3', subreddit: '1', unknown: '8' },
    ])

    expect(summary).toEqual({
      total: 20,
      surfaces: [
        { name: 'feed', opens: 9, percent: 45 },
        { name: 'unknown', opens: 8, percent: 40 },
        { name: 'subreddit', opens: 3, percent: 15 },
      ],
    })
  })

  it('keeps the top five and folds the rest into other', () => {
    const summary = summarizeEntrypoints([
      { a: '6', b: '5', c: '4', d: '3', e: '2', f: '1', other: '1' },
    ])

    expect(summary.surfaces.map((surface) => surface.name)).toEqual([
      'a',
      'b',
      'c',
      'd',
      'e',
      'other',
    ])
    expect(summary.surfaces.at(-1)).toEqual({ name: 'other', opens: 2, percent: 9 })
  })

  it('skips counts that are not whole positive numbers', () => {
    expect(summarizeEntrypoints([{ feed: '2', bad: 'x', negative: '-3', zero: '0' }])).toEqual({
      total: 2,
      surfaces: [{ name: 'feed', opens: 2, percent: 100 }],
    })
  })

  it('has no surfaces without counts', () => {
    expect(summarizeEntrypoints([])).toEqual({ total: 0, surfaces: [] })
  })
})

describe('describeEntrypoints', () => {
  it('lists each surface with its share of opens', () => {
    expect(
      describeEntrypoints({
        total: 20,
        surfaces: [
          { name: 'feed', opens: 12, percent: 60 },
          { name: 'subreddit', opens: 8, percent: 40 },
        ],
      })
    ).toBe('Opens by surface (7 days, 20 opens): feed 60%, subreddit 40%')
  })

  it('says when nothing is recorded', () => {
    expect(describeEntrypoints({ total: 0, surfaces: [] })).toBe(
      'Opens by surface: none recorded yet'
    )
  })
})
