import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import type { DB } from "./database";

// OWASP's 32 MiB scrypt profile keeps password checks affordable on a till.
const options = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
export function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  const value = scryptSync(password, salt, 64, options).toString("hex");
  return `scrypt$${options.N}$${options.r}$${options.p}$${salt}$${value}`;
}
export function verifyPassword(password: string, hash: string) {
  if (
    typeof hash !== "string" ||
    typeof password !== "string" ||
    password.length > 200
  )
    return false;
  const modern = /^scrypt\$32768\$8\$3\$([a-f0-9]{32})\$([a-f0-9]{128})$/.exec(
    hash,
  );
  const legacy = /^([a-f0-9]{32}):([a-f0-9]{128})$/.exec(hash);
  const match = modern || legacy;
  if (!match) return false;
  const actual = scryptSync(
    password,
    match[1],
    64,
    modern ? options : undefined,
  );
  return timingSafeEqual(Buffer.from(match[2], "hex"), actual);
}
export const needsPasswordUpgrade = (hash: string) =>
  !hash.startsWith("scrypt$");
export const dummyPasswordHash = hashPassword(randomBytes(32).toString("hex"));

/** Main-process throttles survive app restarts; no entered passwords are stored. */
export class AuthenticationAttempts {
  constructor(private database: () => DB) {}
  get(key: string): { count: number; until: number } | undefined {
    const row = this.database()
      .prepare("SELECT * FROM auth_throttles WHERE key=?")
      .get(key) as
      | {
          failed_count: number;
          window_started_at: number;
          locked_until: number;
        }
      | undefined;
    if (!row) return undefined;
    if (
      Date.now() - row.window_started_at > 15 * 60_000 &&
      row.locked_until <= Date.now()
    ) {
      this.delete(key);
      return undefined;
    }
    return { count: row.failed_count, until: row.locked_until };
  }
  set(key: string, attempt: { count: number; until: number }) {
    const now = Date.now();
    const until =
      attempt.count >= 5
        ? now +
          Math.min(
            15 * 60_000,
            60_000 * 2 ** Math.min(4, Math.floor((attempt.count - 5) / 5)),
          )
        : 0;
    this.database()
      .prepare(
        `INSERT INTO auth_throttles(key,failed_count,window_started_at,locked_until) VALUES(?,?,?,?)
      ON CONFLICT(key) DO UPDATE SET failed_count=excluded.failed_count,locked_until=excluded.locked_until`,
      )
      .run(key, attempt.count, now, until);
    this.database()
      .prepare(
        "DELETE FROM auth_throttles WHERE window_started_at<? AND locked_until<?",
      )
      .run(now - 86400000, now);
  }
  delete(key: string) {
    this.database().prepare("DELETE FROM auth_throttles WHERE key=?").run(key);
  }
}
