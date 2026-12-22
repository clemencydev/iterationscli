import { after, NextResponse, type NextRequest } from "next/server"
import { body, reply } from "@/lib/api"
import { removeAllFiles } from "@/lib/shared-files"
import {
  announce,
  asUser,
  call,
  cleanName,
  compact,
  isUpdate,
  live,
  MERGE_EVERY,
  Refused,
  workspaceId,
} from "@/lib/shared-server"

type Context = { params: Promise<{ id: string }> }
/** Vercel refuses larger requests itself. */
const MAX_BYTES = 4_000_000


type Pulled = {
  name: string
  topic: string
  seq: number
  role: string
  updates: { seq: number; data: string }[]
}

/** The changes saved after `?after=`, in order, a few megabytes at a time. */
export const GET = (req: NextRequest, context: Context) =>
  asUser(req, async (user) => {
    const from = Number(req.nextUrl.searchParams.get("after") ?? 0)
    if (!Number.isSafeInteger(from) || from < 0) return reply(400, "Bad number.")
    const pulled = await call<Pulled | null>("ws_pull", {
      p_workspace: await workspaceId(context),
      p_user: user,
      p_after: from,
    })
    if (!pulled) throw new Refused("not_member")
    const { topic, ...rest } = pulled
    return NextResponse.json({ ...rest, user, live: live(topic) })
  })

/** Saves one change: the body is a Yjs update. */
export const POST = (req: NextRequest, context: Context) =>
  asUser(req, async (user) => {
    const id = await workspaceId(context)
    const bytes = Buffer.from(await req.arrayBuffer())
    if (bytes.length * 1.34 > MAX_BYTES)
      return reply(413, "That change is too large to share.")
    if (!isUpdate(bytes)) return reply(400, "That is not a change.")
    const { seq, topic } = await call<{ seq: number; topic: string }>("ws_push", {
      p_workspace: id,
      p_user: user,
      p_data: bytes.toString("base64"),
    })
    after(async () => {
      await announce(topic, seq)
      if (seq % MERGE_EVERY === 0)
        await compact(id).catch((error) =>
          console.error("Could not merge workspace changes:", error)
        )
    })
    return NextResponse.json({ seq })
  })

export const PATCH = (req: NextRequest, context: Context) =>
  asUser(req, async (user) => {
    const name = cleanName((await body(req))?.name)
    if (!name) return reply(400, "Give it a name of at most 80 characters.")
    await call("ws_rename", {
      p_workspace: await workspaceId(context),
      p_user: user,
      p_name: name,
    })
    return NextResponse.json({ name })
  })

/** Deletes the workspace for everyone in it. */
export const DELETE = (req: NextRequest, context: Context) =>
  asUser(req, async (user) => {
    const id = await workspaceId(context)
    await call("ws_delete", { p_workspace: id, p_user: user })
    after(() =>
      removeAllFiles(id).catch((error) =>
        console.error("Could not delete a workspace's files:", error)
      )
    )
    return NextResponse.json({})
  })
