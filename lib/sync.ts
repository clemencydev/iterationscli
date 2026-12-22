// Which copy of the workspace wins when an account is opened in a browser that
// already has one. Neither copy is ever thrown away: what is not opened is set
// aside in this browser, to be restored from Customize.
import type { Workspace } from "./alpha"

/** What this browser last exchanged with an account. */
export type SyncLink = {
  account: number
  /** `updated` of the copy both sides are known to have had. */
  synced: string
  /**
   * `updated` of saves whose answer never came (the page closed first). The
   * account may hold any of them, and they are this browser's own.
   */
  sent: string[]
}

export type Reconciled =
  /** Send this browser's copy to the account. */
  | { use: "local" }
  /** Open the account's copy; `aside` when this browser's has work of its own. */
  | { use: "account"; aside: boolean }

const updated = (w: Pick<Workspace, "updated">) => w.updated ?? ""

/** Whether anything was ever made in it. */
export const hasWork = (w: Workspace) =>
  !!w.updated ||
  !!(
    w.tasks.length ||
    w.objects?.length ||
    w.strokes.length ||
    w.notes ||
    w.features?.length ||
    w.files?.length
  )

export function reconcile(
  local: Workspace,
  remote: Workspace | null,
  account: number,
  link: SyncLink | null
): Reconciled {
  if (!remote) return { use: "local" }
  if (local.updated && updated(local) === updated(remote))
    return { use: "account", aside: false }
  const own = link?.account === account ? link : null
  // The account still has what this browser gave it or got from it, so what
  // is here is that and whatever was done since.
  if (own && [own.synced, ...own.sent].includes(updated(remote)))
    return { use: "local" }
  const unchanged = own?.synced === updated(local)
  return { use: "account", aside: !unchanged && hasWork(local) }
}

const LINK = "iterations:sync"
export const ASIDE_STORAGE = "iterations:set-aside"

export function readLink(): SyncLink | null {
  try {
    const saved = JSON.parse(localStorage.getItem(LINK) ?? "null")
    return typeof saved?.account === "number" &&
      typeof saved.synced === "string" &&
      Array.isArray(saved.sent)
      ? saved
      : null
  } catch {
    return null
  }
}
function writeLink(link: SyncLink) {
  try {
    localStorage.setItem(LINK, JSON.stringify(link))
  } catch {
    // Without it the next visit sets work aside rather than guessing.
  }
}
/** The account is gone, so nothing in this browser belongs to it any more. */
export function forgetLink() {
  try {
    localStorage.removeItem(LINK)
  } catch {
    // Without storage there was no link either.
  }
}
/** Both sides have this copy now. */
export const linkSynced = (account: number, w: Workspace) =>
  writeLink({ account, synced: updated(w), sent: [] })
/** This copy is on its way to the account. */
export function linkSending(account: number, w: Workspace) {
  const link = readLink()
  const own = link?.account === account ? link : null
  writeLink({
    account,
    synced: own?.synced ?? "",
    sent: [...(own?.sent ?? []), updated(w)].slice(-20),
  })
}

export type SetAside = { id: string; date: string; workspace: Workspace }

export function readAside(): SetAside[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(ASIDE_STORAGE) ?? "[]")
    return Array.isArray(saved) ? saved.filter((item) => item?.workspace) : []
  } catch {
    return []
  }
}
/** Throws when the browser has no room for it; then nothing may be replaced. */
export const writeAside = (items: SetAside[]) =>
  localStorage.setItem(ASIDE_STORAGE, JSON.stringify(items))
export const setAside = (workspace: Workspace) =>
  writeAside([
    ...readAside(),
    { id: crypto.randomUUID(), date: new Date().toISOString(), workspace },
  ])
