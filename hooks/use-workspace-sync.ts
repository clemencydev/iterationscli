"use client"

import { useEffect, useRef, useState } from "react"
import {
  isWorkspace,
  normalizeWorkspace,
  type Workspace,
} from "@/lib/alpha"
import {
  linkSending,
  linkSynced,
  readLink,
  reconcile,
  setAside,
} from "@/lib/sync"

/**
 * local       Cloud sync is not configured or unreachable — browser storage only.
 * signed-out  Supabase is configured but nobody is signed in — browser storage only.
 * synced / saving / error  Signed in; the workspace is mirrored to the account.
 */
export type SyncStatus =
  | "checking"
  | "local"
  | "signed-out"
  | "synced"
  | "saving"
  | "error"

const ENDPOINT = "/api/kamako/workspace"

/**
 * Mirrors the workspace to the signed-in account through /api/kamako/workspace.
 * Browser storage stays the source of truth whenever the cloud is unavailable,
 * so the workspace always works offline and without an account. Which copy is
 * opened when both exist is decided in lib/sync.ts.
 */
export function useWorkspaceSync(
  workspace: Workspace,
  ready: boolean,
  onRemote: (workspace: Workspace, setAside: boolean) => void
): SyncStatus {
  const [status, setStatus] = useState<SyncStatus>("checking")
  // Saving starts only after the account copy has been read once, so a failed
  // first read can never overwrite newer work stored in the account.
  const [account, setAccount] = useState<number | null>(null)
  const latest = useRef(workspace)
  const saved = useRef<Workspace | null>(null)
  const receive = useRef(onRemote)
  useEffect(() => {
    latest.current = workspace
    receive.current = onRemote
  })

  useEffect(() => {
    if (!ready) return
    const controller = new AbortController()
    void (async () => {
      try {
        const res = await fetch(ENDPOINT, {
          credentials: "include",
          signal: controller.signal,
        })
        if (!res.ok) return setStatus("error")
        const body = (await res.json()) as {
          configured?: boolean
          signedIn?: boolean
          account?: number
          workspace?: unknown
        }
        if (!body.configured) return setStatus("local")
        if (!body.signedIn || typeof body.account !== "number")
          return setStatus("signed-out")
        // Something is stored that this version cannot read: leave it alone.
        if (body.workspace && !isWorkspace(body.workspace))
          return setStatus("error")
        const local = latest.current
        const remote = isWorkspace(body.workspace)
          ? normalizeWorkspace(body.workspace)
          : null
        const choice = reconcile(local, remote, body.account, readLink())
        if (remote && choice.use === "account") {
          if (choice.aside)
            try {
              setAside(local)
            } catch {
              // No room to keep this browser's work, so do not replace it.
              return setStatus("error")
            }
          linkSynced(body.account, remote)
          saved.current = remote
          receive.current(remote, choice.aside)
        }
        setAccount(body.account)
        setStatus("synced")
      } catch {
        if (!controller.signal.aborted) setStatus("local")
      }
    })()
    return () => controller.abort()
  }, [ready])

  useEffect(() => {
    if (account === null || saved.current === workspace) return
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      setStatus("saving")
      linkSending(account, workspace)
      try {
        const res = await fetch(ENDPOINT, {
          method: "PUT",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ workspace }),
          signal: controller.signal,
        })
        if (res.status === 401) {
          setAccount(null)
          return setStatus("signed-out")
        }
        if (!res.ok) return setStatus("error")
        saved.current = workspace
        linkSynced(account, workspace)
        setStatus("synced")
      } catch {
        if (!controller.signal.aborted) setStatus("error")
      }
    }, 1200)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [workspace, account])

  return status
}
