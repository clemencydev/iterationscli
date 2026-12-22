import { NextResponse } from "next/server"
import { isAuthConfigured, isSupabaseConfigured } from "@/lib/supabase/env"

export const reply = (status: number, message: string) =>
  NextResponse.json({ message }, { status })

/** A clear answer when the server has no database or session secret, else null. */
export const notConfigured = () =>
  isSupabaseConfigured() && isAuthConfigured()
    ? null
    : reply(
        503,
        "Accounts are not set up on this server yet. You can still use the workspace without one."
      )

/** The request's JSON object, or null when it is not one. */
export async function body(req: Request): Promise<Record<string, unknown> | null> {
  const value: unknown = await req.json().catch(() => null)
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}
