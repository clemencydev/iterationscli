import { NextRequest, NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/client"
import { passwordProblem, usernameProblem } from "@/lib/account-rules"
import { body, notConfigured, reply } from "@/lib/api"
import { hash_password, start_session } from "@/lib/crypt"
import { attemptKey, countAttempt, tooMany } from "@/lib/rate-limit"

const UNIQUE_VIOLATION = "23505"

export async function POST(req: NextRequest) {
  const missing = notConfigured()
  if (missing) return missing
  const input = await body(req)
  const problem =
    usernameProblem(input?.username) ?? passwordProblem(input?.password)
  if (problem) return reply(400, problem)
  const username = (input!.username as string).trim()
  try {
    const db = createClient()
    const key = attemptKey(req, "sign-up")
    if (await tooMany(db, key, 10))
      return reply(429, "Too many new accounts. Wait 15 minutes and try again.")
    const { data: user, error } = await db
      .from("users")
      .insert({
        username,
        password: await hash_password(input!.password as string),
      })
      .select("user_id")
      .single()
    if (error?.code === UNIQUE_VIOLATION)
      return reply(409, "That username is taken. Try another one.")
    if (error) throw error
    await countAttempt(db, key)
    try {
      await starterBoard(db, user.user_id)
    } catch (error) {
      // Half an account would keep the username without being usable.
      await db.from("users").delete().eq("user_id", user.user_id)
      throw error
    }
    const res = NextResponse.json({ message: "Account created." })
    await start_session(res, user.user_id)
    return res
  } catch (error) {
    console.error("POST /api/auth/sign-up failed:", error)
    return reply(500, "Could not create your account right now. Please try again.")
  }
}

/** The board /dashboard opens on. */
async function starterBoard(db: ReturnType<typeof createClient>, user_id: number) {
  const board = await db
    .from("boards")
    .insert({ user_id, name: "starterBoard" })
    .select("board_id")
    .single()
  if (board.error) throw board.error
  const column = await db
    .from("columns")
    .insert({ board_id: board.data.board_id, column_header: "To Do" })
    .select("column_id")
    .single()
  if (column.error) throw column.error
  const ticket = await db
    .from("tickets")
    .insert({ column_id: column.data.column_id, ticket_header: "Your first ticket" })
  if (ticket.error) throw ticket.error
}
