import { NextRequest, NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/client"
import { body, notConfigured, reply } from "@/lib/api"
import { boardOfColumn, isId, ownsBoard } from "@/lib/board-access"
import { signed_in_user } from "@/lib/crypt"

/** Saves a column, creating it under the id the client gave it if it is new. */
export async function PUT(req: NextRequest) {
  const missing = notConfigured()
  if (missing) return missing
  const user_id = await signed_in_user(req)
  if (user_id === null) return reply(401, "Sign in to change your board.")
  const input = await body(req)
  const { board_id, column_id, column_header } = input ?? {}
  if (!isId(board_id) || !isId(column_id) || typeof column_header !== "string")
    return reply(400, "Missing fields.")
  try {
    const db = createClient()
    if (!(await ownsBoard(db, user_id, board_id)))
      return reply(404, "Board not found.")
    const current = await boardOfColumn(db, column_id)
    // Somebody else's column answers as if it were not there.
    if (current !== null && current !== board_id)
      return reply(404, "Column not found.")
    const { error } =
      current === null
        ? await db.from("columns").insert({ board_id, column_id, column_header })
        : await db
            .from("columns")
            .update({ column_header })
            .eq("board_id", board_id)
            .eq("column_id", column_id)
    if (error) throw error
    return NextResponse.json({ message: "Saved." })
  } catch (error) {
    console.error("PUT /api/kamako/columns failed:", error)
    return reply(500, "Could not save the column.")
  }
}

/** Deletes a column; its tickets go with it (on delete cascade). */
export async function DELETE(req: NextRequest) {
  const missing = notConfigured()
  if (missing) return missing
  const user_id = await signed_in_user(req)
  if (user_id === null) return reply(401, "Sign in to change your board.")
  const column_id = (await body(req))?.column_id
  if (!isId(column_id)) return reply(400, "Missing fields.")
  try {
    const db = createClient()
    const board_id = await boardOfColumn(db, column_id)
    // One that was never saved is only on screen: there is nothing to delete.
    if (board_id === null) return NextResponse.json({ message: "Deleted." })
    if (!(await ownsBoard(db, user_id, board_id)))
      return reply(404, "Column not found.")
    const { error } = await db
      .from("columns")
      .delete()
      .eq("column_id", column_id)
      .eq("board_id", board_id)
    if (error) throw error
    return NextResponse.json({ message: "Deleted." })
  } catch (error) {
    console.error("DELETE /api/kamako/columns failed:", error)
    return reply(500, "Could not delete the column.")
  }
}
