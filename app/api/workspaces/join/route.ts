import { NextResponse, type NextRequest } from "next/server"
import { body, reply } from "@/lib/api"
import { asUser, call, hashToken, Refused } from "@/lib/shared-server"

/** What an invite link leads to. In the body, so tokens stay out of logs. */
export const PUT = (req: NextRequest) =>
  asUser(req, async () => {
    const token = (await body(req))?.token
    if (typeof token !== "string") return reply(400, "No invite.")
    const invite = await call<object | null>("ws_invited", {
      p_hash: hashToken(token),
    })
    if (!invite) throw new Refused("bad_invite")
    return NextResponse.json(invite)
  })

/** Accepts it. */
export const POST = (req: NextRequest) =>
  asUser(req, async (user) => {
    const token = (await body(req))?.token
    if (typeof token !== "string") return reply(400, "No invite.")
    return NextResponse.json(
      await call("ws_join", { p_hash: hashToken(token), p_user: user })
    )
  })
