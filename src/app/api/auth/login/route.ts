import { handler, ok, HttpError } from "@/lib/api";
import { parse, readJson } from "@/lib/parse";
import { loginSchema } from "@/lib/validation";
import { hashPassword, verifyPassword } from "@/lib/password";
import { createSession } from "@/lib/auth";
import { clientIp, countAttempt, forgetAttempt } from "@/lib/rate-limit";
import { db } from "@/lib/db";

// A throwaway hash so the no-such-user path still spends scrypt time — otherwise
// response latency reveals whether an email has an account (a timing oracle).
const DUMMY_HASH = hashPassword("login-timing-equalizer");

export const POST = handler(async (req: Request) => {
  const input = parse(loginSchema, await readJson(req));
  const email = input.email.trim().toLowerCase();
  const ip = clientIp(req);
  // The last one holds even when the address is made up; it is high so that a
  // stranger's guesses don't easily lock the owner out.
  const limits: [key: string, max: number][] = [[`login ${ip} ${email}`, 10], [`login ${email}`, 100]];
  if (ip) limits.unshift([`login ${ip}`, 40]);
  for (const [key, max] of limits) countAttempt(key, max);
  const user = await db.user.findUnique({ where: { email } });

  // Same response — and same work — whether the email exists or not.
  const passwordOk = await verifyPassword(input.password, user?.passwordHash ?? (await DUMMY_HASH));
  if (!user || user.status !== "active" || !passwordOk) {
    throw new HttpError(401, "Incorrect email or password.", "bad_credentials");
  }

  for (const [key] of limits) forgetAttempt(key);
  await createSession(user.id);
  return ok({ ok: true });
});
