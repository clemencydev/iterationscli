import { NextRequest, NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/client"
import { body, notConfigured, reply } from "@/lib/api"
import { end_session, signed_in_user } from "@/lib/crypt"
import { checkPassword } from "@/lib/password-check"

const SIGN_IN = "Sign in to see your account."

/** What the account page shows. */
export async function GET(req: NextRequest) {
  const missing = notConfigured()
  if (missing) return missing
  const user_id = await signed_in_user(req)
  if (user_id === null) return reply(401, SIGN_IN)
  try {
    const db = createClient()
    const [user, workspace] = await Promise.all([
      db
        .from("users")
        .select("username, created_at")
        .eq("user_id", user_id)
        .maybeSingle(),
      db
        .from("workspaces")
        .select("updated_at")
        .eq("user_id", user_id)
        .maybeSingle(),
    ])
    if (user.error) throw user.error
    if (workspace.error) throw workspace.error
    if (!user.data) return reply(401, SIGN_IN)
    return NextResponse.json({
      username: user.data.username,
      created: user.data.created_at,
      saved: workspace.data?.updated_at ?? null,
    })
  } catch (error) {
    console.error("GET /api/auth/account failed:", error)
    return reply(
      500,
      "Could not load your account right now. Please try again."
    )
  }
}

/** Deletes the account with its boards and workspace. Needs the password. */
export async function DELETE(req: NextRequest) {
  const missing = notConfigured()
  if (missing) return missing
  const user_id = await signed_in_user(req)
  if (user_id === null) return reply(401, SIGN_IN)
  const input = await body(req)
  try {
    const db = createClient()
    const refused = await checkPassword(req, db, user_id, input?.password)
    if (refused) return refused
    // Boards, columns, tickets and the workspace go with it (on delete cascade).
    const { error } = await db.from("users").delete().eq("user_id", user_id)
    if (error) throw error
    const res = NextResponse.json({ message: "Your account was deleted." })
    end_session(res)
    return res
  } catch (error) {
    console.error("DELETE /api/auth/account failed:", error)
    return reply(
      500,
      "Could not delete your account right now. Please try again."
    )
  }
}
