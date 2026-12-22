import { NextResponse, type NextRequest } from "next/server"
import { body, reply } from "@/lib/api"
import { asUser, call, cleanName } from "@/lib/shared-server"

/** The shared workspaces the account is in. */
export const GET = (req: NextRequest) =>
  asUser(req, async (user) =>
    NextResponse.json({
      account: user,
      workspaces: await call("ws_list", { p_user: user }),
    })
  )

/** Makes an empty one, owned by the account. */
export const POST = (req: NextRequest) =>
  asUser(req, async (user) => {
    const name = cleanName((await body(req))?.name)
    if (!name) return reply(400, "Give it a name of at most 80 characters.")
    return NextResponse.json(
      await call("ws_create", { p_user: user, p_name: name })
    )
  })
