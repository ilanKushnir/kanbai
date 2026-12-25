import { HttpError } from "./api";

const WINDOW_MS = 15 * 60_000;

/**
 * Password attempts per key in the last 15 minutes.
 * shortcut: in memory, so per process and gone on restart; move it to the
 * database if the app ever runs as more than one process.
 */
const attempts = new Map<string, number[]>();

/** Count an attempt before checking the password, so parallel guesses count too. 429 past `max`. */
export function countAttempt(key: string, max: number, now = Date.now()) {
  if (attempts.size > 10_000) {
    for (const [k, times] of attempts) if (now - times[times.length - 1] >= WINDOW_MS) attempts.delete(k);
  }
  const recent = (attempts.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= max) {
    const minutes = Math.ceil((recent[0] + WINDOW_MS - now) / 60_000);
    throw new HttpError(429, `Too many attempts. Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`, "rate_limited");
  }
  attempts.set(key, [...recent, now]);
}

/** The attempt was right: don't hold it against the person. */
export function forgetAttempt(key: string) {
  const rest = attempts.get(key)?.slice(0, -1);
  if (rest?.length) attempts.set(key, rest);
  else attempts.delete(key);
}

/** The caller's address as the proxy in front of the app reports it. Without a proxy it's unknown, and a caller can make one up. */
export function clientIp(req: Request): string | null {
  return req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? null;
}
