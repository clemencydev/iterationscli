import { NextResponse, type NextRequest } from "next/server"
import { body, reply } from "@/lib/api"
import {
  downloadAddress,
  MAX_FILE,
  removeFiles,
  uploadAddress,
} from "@/lib/shared-files"
import { asUser, call, isUuid, Refused, workspaceId } from "@/lib/shared-server"

type Context = { params: Promise<{ id: string }> }

/** The workspace asked about, once this account may do that with its files. */
async function allowed(context: Context, user: number, write: boolean) {
  const id = await workspaceId(context)
  const people = await call<{ members: { role: string; you: boolean }[] } | null>(
    "ws_people",
    { p_workspace: id, p_user: user }
  )
  const role = people?.members.find((m) => m.you)?.role
  if (!role) throw new Refused("not_member")
  if (write && role === "viewer") throw new Refused("read_only")
  return id
}

/** Where to fetch a file's contents (`?key=`). */
export const GET = (req: NextRequest, context: Context) =>
  asUser(req, async (user) => {
    const id = await allowed(context, user, false)
    const key = req.nextUrl.searchParams.get("key")
    if (!isUuid(key)) return reply(400, "That is not a file.")
    const url = await downloadAddress(id, key)
    return url ? NextResponse.json({ url }) : reply(404, "That file is not here yet.")
  })

/** Where to send a file's contents. */
export const POST = (req: NextRequest, context: Context) =>
  asUser(req, async (user) => {
    const id = await allowed(context, user, true)
    const { key, size } = (await body(req)) ?? {}
    if (!isUuid(key) || !Number.isSafeInteger(size) || Number(size) < 0)
      return reply(400, "That is not a file.")
    if (Number(size) > MAX_FILE)
      return reply(413, "Files over 50 MB cannot be shared.")
    const url = await uploadAddress(id, key, Number(size))
    return url
      ? NextResponse.json({ url })
      : reply(413, "This workspace has no room for more files. Delete some first.")
  })

/** Drops the contents of files nobody refers to any more. */
export const DELETE = (req: NextRequest, context: Context) =>
  asUser(req, async (user) => {
    const id = await allowed(context, user, true)
    const keys = (await body(req))?.keys
    if (!Array.isArray(keys) || keys.length > 1000 || !keys.every(isUuid))
      return reply(400, "Those are not files.")
    await removeFiles(id, keys)
    return NextResponse.json({})
  })
