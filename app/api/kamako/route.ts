import { NextRequest, NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/client"
import { notConfigured, reply } from "@/lib/api"
import { signed_in_user } from "@/lib/crypt"

/** The signed-in account's board, with its columns and their tickets. */
export async function GET(req: NextRequest) {
  const missing = notConfigured()
  if (missing) return missing
  const user_id = await signed_in_user(req)
  if (user_id === null) return reply(401, "Sign in to see your board.")
  try {
    const db = createClient()
    // An account has one board.
    const board = await db
      .from("boards")
      .select("*")
      .eq("user_id", user_id)
      .order("board_id")
      .limit(1)
      .maybeSingle()
    if (board.error) throw board.error
    if (!board.data) return reply(404, "Board not found.")
    const columns = await db
      .from("columns")
      .select("*")
      .eq("board_id", board.data.board_id)
      .order("created_at")
    if (columns.error) throw columns.error
    const tickets = await db
      .from("tickets")
      .select("*")
      .in("column_id", columns.data.map((c) => c.column_id))
      .order("created_at")
    if (tickets.error) throw tickets.error
    return NextResponse.json({
      message: "data obtained",
      data: {
        ...board.data,
        columns: columns.data.map((column) => ({
          ...column,
          tickets: tickets.data.filter((t) => t.column_id === column.column_id),
        })),
      },
    })
  } catch (error) {
    console.error("GET /api/kamako failed:", error)
    return reply(500, "Could not load your board.")
  }
}
