import { NextResponse, type NextRequest } from "next/server"
import { body, reply } from "@/lib/api"
import {
  asUser,
  call,
  hashToken,
  newToken,
  workspaceId,
} from "@/lib/shared-server"

type Context = { params: Promise<{ id: string }> }

/** Makes an invite link. The token is only ever in this answer. */
export const POST = (req: NextRequest, context: Context) =>
  asUser(req, async (user) => {
    const role = (await body(req))?.role ?? "editor"
    if (role !== "editor" && role !== "viewer")
      return reply(400, "Invite somebody as editor or viewer.")
    const token = newToken()
    await call("ws_invite", {
      p_workspace: await workspaceId(context),
      p_user: user,
      p_role: role,
      p_hash: hashToken(token),
    })
    return NextResponse.json({ token })
  })

/** Turns off every invite link of the workspace. */
export const DELETE = (req: NextRequest, context: Context) =>
  asUser(req, async (user) => {
    await call("ws_uninvite", {
      p_workspace: await workspaceId(context),
      p_user: user,
    })
    return NextResponse.json({})
  })
