import { NextResponse, type NextRequest } from "next/server"
import { body, reply } from "@/lib/api"
import { isId } from "@/lib/board-access"
import { asUser, call, Refused, workspaceId } from "@/lib/shared-server"

type Context = { params: Promise<{ id: string }> }

export const GET = (req: NextRequest, context: Context) =>
  asUser(req, async (user) => {
    const people = await call<object | null>("ws_people", {
      p_workspace: await workspaceId(context),
      p_user: user,
    })
    if (!people) throw new Refused("not_member")
    return NextResponse.json(people)
  })

/** Changes what somebody may do; making them owner hands the workspace over. */
export const PATCH = (req: NextRequest, context: Context) =>
  asUser(req, async (user) => {
    const input = await body(req)
    if (!isId(input?.id)) return reply(400, "Say whose role to change.")
    if (!["owner", "editor", "viewer"].includes(String(input.role)))
      return reply(400, "A role is owner, editor or viewer.")
    await call("ws_set_role", {
      p_workspace: await workspaceId(context),
      p_user: user,
      p_target: input.id,
      p_role: input.role,
    })
    return NextResponse.json({})
  })

/** Takes somebody out, or leaves when no `id` is given. */
export const DELETE = (req: NextRequest, context: Context) =>
  asUser(req, async (user) => {
    const input = await body(req)
    if (input?.id !== undefined && !isId(input.id))
      return reply(400, "Say who to remove.")
    await call("ws_remove", {
      p_workspace: await workspaceId(context),
      p_user: user,
      p_target: input?.id ?? user,
    })
    return NextResponse.json({})
  })
