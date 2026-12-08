/**
 * In-memory fixed-window rate limiter. Good enough for a single Render instance; state is lost
 * on restart. Keys never contain secrets (nickname keys, IPs, account IDs only).
 */
type Window = { count: number; resetAt: number };

const windows = new Map<string, Window>();
const MAX_KEYS = 50_000;

export type Limit = { bucket: string; limit: number; windowMs: number };

const MINUTE = 60_000;
export const LIMITS = {
  signupPerIp: { bucket: "signup:ip", limit: 10, windowMs: 60 * MINUTE },
  signinPerNickname: { bucket: "signin:nick", limit: 10, windowMs: 15 * MINUTE },
  signinPerIp: { bucket: "signin:ip", limit: 30, windowMs: 15 * MINUTE },
  createCirclePerAccount: { bucket: "circle:acct", limit: 20, windowMs: 60 * MINUTE },
  invitePreviewPerIp: { bucket: "preview:ip", limit: 60, windowMs: 15 * MINUTE },
  acceptPerAccount: { bucket: "accept:acct", limit: 20, windowMs: 15 * MINUTE },
  acceptPerIp: { bucket: "accept:ip", limit: 40, windowMs: 15 * MINUTE },
  joinLinkPerAccount: { bucket: "joinlink:acct", limit: 30, windowMs: 15 * MINUTE },
} satisfies Record<string, Limit>;

function prune(now: number) {
  for (const [k, w] of windows) if (w.resetAt <= now) windows.delete(k);
}

/** Counts one hit; returns false when the key is over its limit for the current window. */
export function hit({ bucket, limit, windowMs }: Limit, key: string, now = Date.now()): boolean {
  const k = `${bucket}:${key}`;
  let w = windows.get(k);
  if (!w || w.resetAt <= now) {
    if (windows.size >= MAX_KEYS) prune(now);
    w = { count: 0, resetAt: now + windowMs };
    windows.set(k, w);
  }
  w.count += 1;
  return w.count <= limit;
}

/** Clears all windows (tests). */
export function resetRateLimits(): void {
  windows.clear();
}
