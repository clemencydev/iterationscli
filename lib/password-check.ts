import type { NextRequest } from "next/server"
import { compare } from "bcrypt"
import type { createClient } from "@/lib/supabase/client"
import { reply } from "@/lib/api"
import { attemptKey, countAttempt, tooMany } from "@/lib/rate-limit"

/**
 * Asks for the password again before something a borrowed, still signed-in
 * browser should not be able to do. Null when it is right, else the answer to
 * send. Wrong guesses are counted like wrong sign-ins.
 */
export async function checkPassword(
  req: NextRequest,
  db: ReturnType<typeof createClient>,
  user_id: number,
  password: unknown
) {
  if (typeof password !== "string" || !password)
    return reply(400, "Enter your current password.")
  const key = attemptKey(req, "password-check", String(user_id))
  if (await tooMany(db, key, 10))
    return reply(429, "Too many attempts. Wait 15 minutes and try again.")
  const { data, error } = await db
    .from("users")
    .select("password")
    .eq("user_id", user_id)
    .maybeSingle()
  if (error) throw error
  if (data && (await compare(password, data.password))) return null
  await countAttempt(db, key)
  return reply(403, "That is not your current password.")
}
