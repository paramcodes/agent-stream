/** Exponential backoff schedule per assignment: 500ms → 10s cap. */
export const BACKOFF_SCHEDULE_MS = [500, 1_000, 2_000, 4_000, 8_000, 10_000] as const;

export const MAX_BACKOFF_MS = 10_000;

/**
 * Delay before reconnect attempt {@link attempt} (0-indexed).
 */
export function getBackoffDelayMs(attempt: number): number {
  if (attempt <= 0) {
    return BACKOFF_SCHEDULE_MS[0];
  }
  const index = Math.min(attempt, BACKOFF_SCHEDULE_MS.length - 1);
  return BACKOFF_SCHEDULE_MS[index] ?? MAX_BACKOFF_MS;
}

export function getNextRetryAt(now: number, attempt: number): number {
  return now + getBackoffDelayMs(attempt);
}
