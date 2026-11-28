// Where app opens come from. Devvit's webview script (0.15.6) adds this header to
// every same-origin fetch when Reddit says which surface the player navigated from.
export const ENTRYPOINT_HEADER = 'devvit-client-navigation-entrypoint'

// Bounds the daily hash at about 20 surfaces plus `other` (two first opens of
// new surfaces racing can add one more): Reddit chooses these names, so an
// unexpected flood of distinct values must not grow storage without limit.
export const MAX_ENTRYPOINTS = 20
export const UNKNOWN_ENTRYPOINT = 'unknown'
export const OTHER_ENTRYPOINT = 'other'

/** The readout covers the last complete week, so weekday swings even out. */
export const ENTRYPOINT_WINDOW_DAYS = 7
const SHOWN_SURFACES = 5
const PERCENT = 100
const ENTRYPOINT_PATTERN = /^[a-z0-9_-]{1,40}$/

export type EntrypointShare = { name: string; opens: number; percent: number }
export type EntrypointSummary = { total: number; surfaces: EntrypointShare[] }

/** A safe hash field for the raw header: unknown when absent, other when malformed. */
export const normalizeEntrypoint = (raw: string | undefined): string => {
  const value = raw?.trim().toLowerCase() ?? ''
  if (value === '') return UNKNOWN_ENTRYPOINT
  return ENTRYPOINT_PATTERN.test(value) ? value : OTHER_ENTRYPOINT
}

/** The field to count under, given the fields the day's hash already holds. */
export const pickEntrypointField = (entrypoint: string, existing: readonly string[]): string => {
  const hasRoom = existing.length < MAX_ENTRYPOINTS
  return hasRoom || existing.includes(entrypoint) ? entrypoint : OTHER_ENTRYPOINT
}

const parseOpens = (value: string): number => {
  const opens = Number(value)
  return Number.isInteger(opens) && opens > 0 ? opens : 0
}

const addDays = (days: readonly Readonly<Record<string, string>>[]): Map<string, number> => {
  const totals = new Map<string, number>()
  for (const day of days) {
    for (const [name, value] of Object.entries(day)) {
      const opens = parseOpens(value)
      if (opens > 0) totals.set(name, (totals.get(name) ?? 0) + opens)
    }
  }
  return totals
}

const byOpensThenName = (a: [string, number], b: [string, number]): number =>
  b[1] - a[1] || a[0].localeCompare(b[0])

/** Adds daily counts together: the top surfaces by opens, the rest folded into other. */
export const summarizeEntrypoints = (
  days: readonly Readonly<Record<string, string>>[]
): EntrypointSummary => {
  const totals = addDays(days)
  const otherOpens = totals.get(OTHER_ENTRYPOINT) ?? 0
  totals.delete(OTHER_ENTRYPOINT)
  const ranked = [...totals].sort(byOpensThenName)
  const shown = ranked.slice(0, SHOWN_SURFACES)
  const folded = ranked.slice(SHOWN_SURFACES).reduce((opens, [, count]) => opens + count, otherOpens)
  if (folded > 0) shown.push([OTHER_ENTRYPOINT, folded])

  const total = shown.reduce((opens, [, count]) => opens + count, 0)
  const surfaces = shown.map(([name, opens]) => ({
    name,
    opens,
    percent: Math.round((opens / total) * PERCENT),
  }))
  return { total, surfaces }
}

/** One readout line, e.g. "Opens by surface (7 days, 20 opens): feed 60%, subreddit 40%". */
export const describeEntrypoints = ({ total, surfaces }: EntrypointSummary): string => {
  if (total === 0) return 'Opens by surface: none recorded yet'
  const shares = surfaces.map(({ name, percent }) => `${name} ${percent}%`).join(', ')
  return `Opens by surface (${ENTRYPOINT_WINDOW_DAYS} days, ${total} opens): ${shares}`
}
