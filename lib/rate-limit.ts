import { createHmac } from "node:crypto"
import type { NextRequest } from "next/server"
import type { createClient } from "@/lib/supabase/client"

type Client = ReturnType<typeof createClient>

const WINDOW_MS = 15 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000

/**
 * What attempts are counted by: the caller's address and, for a sign-in, the
 * username. Hashed, so the table holds neither. The username is never counted
 * alone, or anyone could lock somebody else out.
 */
export function attemptKey(req: NextRequest, action: string, username = "") {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? ""
  return createHmac("sha256", process.env.JWT_SECRET ?? "")
    .update(`${action}|${ip}|${username.toLowerCase()}`)
    .digest("hex")
}

/** Whether `key` has used up its attempts for the last 15 minutes. */
export async function tooMany(db: Client, key: string, limit: number) {
  const { count, error } = await db
    .from("auth_attempts")
    .select("id", { count: "exact", head: true })
    .eq("key", key)
    .gte("at", new Date(Date.now() - WINDOW_MS).toISOString())
  // A database without the table yet can still be signed in to.
  if (error) console.error("Rate limit check failed:", error.message)
  return !error && (count ?? 0) >= limit
}

export async function countAttempt(db: Client, key: string) {
  const { error } = await db.from("auth_attempts").insert({ key })
  if (error) console.error("Rate limit write failed:", error.message)
  await db
    .from("auth_attempts")
    .delete()
    .lt("at", new Date(Date.now() - DAY_MS).toISOString())
}
