import { redis } from '@devvit/web/server'
import { addDays, listDates } from '../../shared/baseline'
import {
  ENTRYPOINT_WINDOW_DAYS,
  normalizeEntrypoint,
  pickEntrypointField,
  summarizeEntrypoints,
  type EntrypointSummary,
} from '../../shared/entrypoint'
import { ANALYTICS_TTL_SECONDS } from './growth'

// daily:{date}:entrypoint:app_open — hash: surface → app opens that UTC day.
// Counts only, no user IDs; expires with the other daily analytics.
const entrypointKey = (dateISO: string): string => `daily:${dateISO}:entrypoint:app_open`

/** Counts one app open under the surface named by the raw request header. */
export const recordAppOpenEntrypoint = async (
  rawEntrypoint: string | undefined,
  dateISO: string
): Promise<void> => {
  const key = entrypointKey(dateISO)
  const existing = Object.keys(await redis.hGetAll(key))
  const field = pickEntrypointField(normalizeEntrypoint(rawEntrypoint), existing)
  await redis.hIncrBy(key, field, 1)
  await redis.expire(key, ANALYTICS_TTL_SECONDS)
}

/** Opens by surface over the complete UTC days before `today`. */
export const readEntrypointSummary = async (today: string): Promise<EntrypointSummary> => {
  const dates = listDates(addDays(today, -ENTRYPOINT_WINDOW_DAYS), addDays(today, -1))
  const days = await Promise.all(dates.map((date) => redis.hGetAll(entrypointKey(date))))
  return summarizeEntrypoints(days)
}
