// Whose board is it? The server routes use a key that bypasses row level
// security, so every read or write of a column or ticket has to check this.
import type { createClient } from "./supabase/client"

type Client = ReturnType<typeof createClient>

/** Whether the board belongs to the account. */
export async function ownsBoard(db: Client, user_id: number, board_id: number) {
  const { data, error } = await db
    .from("boards")
    .select("board_id")
    .eq("board_id", board_id)
    .eq("user_id", user_id)
    .maybeSingle()
  if (error) throw error
  return !!data
}

/** The board a column is on, or null when there is no such column. */
export async function boardOfColumn(db: Client, column_id: number) {
  const { data, error } = await db
    .from("columns")
    .select("board_id")
    .eq("column_id", column_id)
    .maybeSingle()
  if (error) throw error
  return (data?.board_id as number | undefined) ?? null
}

export async function ownsColumn(db: Client, user_id: number, column_id: number) {
  const board = await boardOfColumn(db, column_id)
  return board !== null && ownsBoard(db, user_id, board)
}

/** The column a ticket is in, or null when there is no such ticket. */
export async function columnOfTicket(db: Client, ticket_id: number) {
  const { data, error } = await db
    .from("tickets")
    .select("column_id")
    .eq("ticket_id", ticket_id)
    .maybeSingle()
  if (error) throw error
  return (data?.column_id as number | undefined) ?? null
}

/** Ids arrive in request bodies, so anything may be in their place. */
export const isId = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) > 0
