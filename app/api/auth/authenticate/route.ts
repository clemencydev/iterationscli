import { NextRequest, NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/client"
import { notConfigured, reply } from "@/lib/api"
import { signed_in_user } from "@/lib/crypt"

// Who is signed in. Nobody being signed in is an ordinary answer, not a
// failed request: { username: null }.
export async function GET(req: NextRequest) {
  if (notConfigured()) return NextResponse.json({ username: null })
  const user_id = await signed_in_user(req)
  if (user_id === null) return NextResponse.json({ username: null })
  try {
    const { data, error } = await createClient()
      .from("users")
      .select("username")
      .eq("user_id", user_id)
      .maybeSingle()
    if (error) throw error
    return NextResponse.json({ username: data?.username ?? null })
  } catch (error) {
    console.error("GET /api/auth/authenticate failed:", error)
    return reply(500, "Could not check who is signed in.")
  }
}
