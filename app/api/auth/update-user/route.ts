import { NextRequest, NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/client"
import { passwordProblem, usernameProblem } from "@/lib/account-rules"
import { body, notConfigured, reply } from "@/lib/api"
import { hash_password, signed_in_user } from "@/lib/crypt"
import { checkPassword } from "@/lib/password-check"

const UNIQUE_VIOLATION = "23505"

/**
 * Changes the username, the password or both. An empty field is left alone.
 * A new password needs the current one with it.
 */
export async function PATCH(req: NextRequest) {
  const missing = notConfigured()
  if (missing) return missing
  const user_id = await signed_in_user(req)
  if (user_id === null) return reply(401, "Sign in to change your account.")
  const input = await body(req)
  try {
    const db = createClient()
    const { data: user, error } = await db
      .from("users")
      .select("username")
      .eq("user_id", user_id)
      .maybeSingle()
    if (error) throw error
    if (!user) return reply(401, "Sign in to change your account.")

    const changes: { username?: string; password?: string } = {}
    if (input?.username && input.username !== user.username) {
      const problem = usernameProblem(input.username)
      if (problem) return reply(400, problem)
      changes.username = (input.username as string).trim()
    }
    if (input?.password) {
      const problem = passwordProblem(input.password)
      if (problem) return reply(400, problem)
      const refused = await checkPassword(
        req,
        db,
        user_id,
        input.current_password
      )
      if (refused) return refused
      changes.password = await hash_password(input.password as string)
    }
    if (!Object.keys(changes).length)
      return NextResponse.json({ message: "Nothing to change." })

    const { error: failed } = await db
      .from("users")
      .update(changes)
      .eq("user_id", user_id)
    if (failed?.code === UNIQUE_VIOLATION)
      return reply(409, "That username is taken. Try another one.")
    if (failed) throw failed
    return NextResponse.json({ message: "Your account was updated." })
  } catch (error) {
    console.error("PATCH /api/auth/update-user failed:", error)
    return reply(500, "Could not update your account right now. Please try again.")
  }
}
