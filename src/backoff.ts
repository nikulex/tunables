/** The waits before a lost connection is tried again: from 200ms, doubling up to 30s. */
export const wait = (attempt: number) => Math.min(200 * 2 ** attempt, 30_000)
