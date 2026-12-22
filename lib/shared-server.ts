// What the shared workspace routes (app/api/workspaces/*) have in common. The
// rules about who may do what are in the database functions they call
// (supabase/schema.sql), so a route cannot forget to check.
import { createHash, randomBytes } from "node:crypto"
import { NextResponse, type NextRequest } from "next/server"
import * as Y from "yjs"
import { notConfigured, reply } from "./api"
import { signed_in_user } from "./crypt"
import { createClient } from "./supabase/client"
import { realtimeKey } from "./supabase/env"

const REFUSED: Record<string, [number, string]> = {
  // 410 rather than 404: a browser drops its copy on this, and must not do so
  // because an address was wrong for a moment.
  not_member: [410, "That workspace does not exist, or you are not in it."],
  read_only: [403, "You can view this workspace but not change it."],
  not_owner: [403, "Only the owner of the workspace can do that."],
  yourself: [400, "Hand the workspace to somebody else instead."],
  no_such_member: [404, "That person is not in the workspace."],
  bad_invite: [404, "This invite link has expired or was turned off."],
  too_many: [400, "You already own 50 shared workspaces. Delete one first."],
  full: [413, "This workspace is full. Delete some restore points."],
}

export const isUuid = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value)

type Context = { params: Promise<{ id: string }> }
/** The workspace a route was called for. */
export async function workspaceId({ params }: Context) {
  const { id } = await params
  if (!isUuid(id)) throw new Refused("not_member")
  return id
}

/** A workspace's name as it may be stored, or null. */
export function cleanName(value: unknown) {
  const name = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : ""
  return name && name.length <= 80 ? name : null
}

export const newToken = () => randomBytes(24).toString("base64url")
export const hashToken = (token: string) =>
  createHash("sha256").update(token).digest("hex")

/** Calls a database function; throws `Refused` when it says no. */
export async function call<T>(name: string, args: Record<string, unknown>) {
  const { data, error } = await createClient().rpc(name, args)
  if (error) throw error
  const refused = (data as { error?: string } | null)?.error
  if (refused) throw new Refused(refused)
  return data as T
}
export class Refused extends Error {}

/**
 * Runs a route for the signed-in account and turns what goes wrong into an
 * answer. Every shared workspace route goes through here.
 */
export async function asUser(
  req: NextRequest,
  run: (user: number) => Promise<NextResponse>
) {
  const missing = notConfigured()
  if (missing) return missing
  const user = await signed_in_user(req)
  if (user === null) return reply(401, "Sign in to use shared workspaces.")
  try {
    return await run(user)
  } catch (error) {
    if (error instanceof Refused)
      return reply(...(REFUSED[error.message] ?? [400, "That did not work."]))
    const code = (error as { code?: string } | null)?.code
    // The functions are not in the database (yet).
    if (code === "PGRST202" || code === "42883")
      return reply(
        503,
        "Shared workspaces are not set up on this server yet. Run supabase/schema.sql."
      )
    // The account behind this session is gone.
    if (code === "23503") return reply(401, "Sign in to use shared workspaces.")
    console.error(`${req.method} ${req.nextUrl.pathname} failed:`, error)
    return reply(500, "Something went wrong. Please try again.")
  }
}

/** Where a browser can listen for changes, when a publishable key is set. */
export function live(topic: string) {
  const at = realtimeKey()
  return at && { ...at, topic: `workspace:${topic}` }
}

/**
 * Tells everyone in a workspace that there is something new. Only its number
 * is sent: the contents are fetched through the API, which checks who asks.
 */
export async function announce(topic: string, seq: number) {
  if (!realtimeKey()) return
  try {
    await createClient()
      .channel(`workspace:${topic}`)
      .httpSend("change", { seq }, { timeout: 3000 })
  } catch (error) {
    // They will still see it at their next look.
    console.error("Could not announce a workspace change:", error)
  }
}

const LARGE = 1_000_000
/** How many small changes pile up before they are merged into one. */
export const MERGE_EVERY = 100

/** Merges the small changes of a workspace, so opening it stays quick. */
export async function compact(workspace: string) {
  const loose = await call<{ seq: number; data: string }[]>("ws_loose", {
    p_workspace: workspace,
  })
  if (loose.length < MERGE_EVERY / 2) return
  const updates = loose.map((u) => Buffer.from(u.data, "base64"))
  const doc = new Y.Doc()
  for (const update of updates) Y.applyUpdate(doc, update)
  // Loading it drops what was overwritten since (every step of a drag). That
  // needs the changes from the start; later ones are joined as they are.
  const whole = !doc.store.pendingStructs && !doc.store.pendingDs
  const data = Buffer.from(
    whole ? Y.encodeStateAsUpdate(doc) : Y.mergeUpdates(updates)
  ).toString("base64")
  if (data.length > LARGE * 1.5) return
  await call("ws_compact", {
    p_workspace: workspace,
    p_from: loose[0].seq,
    p_to: loose[loose.length - 1].seq,
    p_count: loose.length,
    p_data: data,
  })
}

/** Whether these bytes are a change a browser can apply. */
export function isUpdate(bytes: Uint8Array) {
  try {
    Y.decodeUpdate(bytes)
    return true
  } catch {
    return false
  }
}
