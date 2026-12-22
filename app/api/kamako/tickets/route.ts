import { NextRequest, NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/client"
import { body, notConfigured, reply } from "@/lib/api"
import { columnOfTicket, isId, ownsColumn } from "@/lib/board-access"
import { signed_in_user } from "@/lib/crypt"

/** Saves a ticket, creating it under the id the client gave it if it is new. */
export async function PUT(req: NextRequest) {
  const missing = notConfigured()
  if (missing) return missing
  const user_id = await signed_in_user(req)
  if (user_id === null) return reply(401, "Sign in to change your board.")
  const input = await body(req)
  const { column_id, ticket_id, text, descText } = input ?? {}
  if (!isId(column_id) || !isId(ticket_id) || typeof text !== "string" || !text)
    return reply(400, "Missing fields.")
  const ticket = {
    ticket_header: text,
    ticket_description: typeof descText === "string" ? descText : "",
  }
  try {
    const db = createClient()
    if (!(await ownsColumn(db, user_id, column_id)))
      return reply(404, "Column not found.")
    const current = await columnOfTicket(db, ticket_id)
    // Somebody else's ticket answers as if it were not there.
    if (current !== null && current !== column_id)
      return reply(404, "Ticket not found.")
    const { error } =
      current === null
        ? await db.from("tickets").insert({ ticket_id, column_id, ...ticket })
        : await db
            .from("tickets")
            .update(ticket)
            .eq("ticket_id", ticket_id)
            .eq("column_id", column_id)
    if (error) throw error
    return NextResponse.json({ message: "Saved." })
  } catch (error) {
    console.error("PUT /api/kamako/tickets failed:", error)
    return reply(500, "Could not save the ticket.")
  }
}

export async function DELETE(req: NextRequest) {
  const missing = notConfigured()
  if (missing) return missing
  const user_id = await signed_in_user(req)
  if (user_id === null) return reply(401, "Sign in to change your board.")
  const ticket_id = (await body(req))?.ticket_id
  if (!isId(ticket_id)) return reply(400, "Missing fields.")
  try {
    const db = createClient()
    const column_id = await columnOfTicket(db, ticket_id)
    // One that was never saved is only on screen: there is nothing to delete.
    if (column_id === null) return NextResponse.json({ success: true })
    if (!(await ownsColumn(db, user_id, column_id)))
      return reply(404, "Ticket not found.")
    const { error } = await db
      .from("tickets")
      .delete()
      .eq("ticket_id", ticket_id)
      .eq("column_id", column_id)
    if (error) throw error
    return NextResponse.json({ success: true })
  } catch (error) {
    console.error("DELETE /api/kamako/tickets failed:", error)
    return reply(500, "Could not delete the ticket.")
  }
}
