import { NextRequest, NextResponse } from "next/server"
import { compare } from "bcrypt"
import { createClient } from "@/lib/supabase/client"
import { body, notConfigured, reply } from "@/lib/api"
import { start_session } from "@/lib/crypt"
import { attemptKey, countAttempt, tooMany } from "@/lib/rate-limit"

// Compared against when there is no such account, so the answer takes as long.
const NO_ACCOUNT = "$2b$10$ComsEMFnsbe6IJSSlwoMOOxt57dUTT2EdzbQIexscyPC/Ace9Tm3u"

export async function POST(req: NextRequest) {
  const missing = notConfigured()
  if (missing) return missing
  const input = await body(req)
  const username = typeof input?.username === "string" ? input.username.trim() : ""
  const password = typeof input?.password === "string" ? input.password : ""
  if (!username || !password)
    return reply(400, "Enter your username and password.")
  try {
    const db = createClient()
    const key = attemptKey(req, "sign-in", username)
    if (await tooMany(db, key, 10))
      return reply(429, "Too many attempts. Wait 15 minutes and try again.")
    const { data, error } = await db
      .from("users")
      .select("user_id, password")
      .eq("username", username)
      .maybeSingle()
    if (error) throw error
    const right = await compare(password, data?.password ?? NO_ACCOUNT)
    if (!data || !right) {
      await countAttempt(db, key)
      return reply(401, "Wrong username or password.")
    }
    const res = NextResponse.json({ message: "Signed in." })
    await start_session(res, data.user_id)
    return res
  } catch (error) {
    console.error("POST /api/auth/sign-in failed:", error)
    return reply(500, "Could not sign you in right now. Please try again.")
  }
}
