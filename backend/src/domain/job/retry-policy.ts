export const MAX_ATTEMPTS = 3
const BASE_DELAY_MS = 10_000

/** The same call would fail the same way: a missing or refused credential, a spent quota, an empty answer. */
const FATAL: readonly string[] = [
  'provider_not_configured',
  'provider_rejected',
  'ai_quota_exceeded',
  'unsupported_format',
  'no_recipe_found',
]

/** `null` = give up. Otherwise the date of the next attempt (10 s, then 20 s, then give up). */
export function nextAttemptAt(errorType: string, attempts: number, now: Date): Date | null {
  if (FATAL.includes(errorType) || attempts >= MAX_ATTEMPTS) return null
  return new Date(now.getTime() + BASE_DELAY_MS * 2 ** (attempts - 1))
}

export function isFatal(errorType: string): boolean {
  return FATAL.includes(errorType)
}

/** The next photo would get the same answer. A refusal may be about one photo only. */
export function concernsEveryPhoto(errorType: string): boolean {
  return errorType === 'provider_not_configured' || errorType === 'ai_quota_exceeded'
}
