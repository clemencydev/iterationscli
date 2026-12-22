"use client"

import { useEffect, useEffectEvent, useRef, useState } from "react"
import type { Workspace } from "@/lib/alpha"
import {
  forgetFolders,
  openFolder,
  pickFolder,
  rememberFolder,
  scanFolder,
  type LinkState,
} from "@/lib/disk"
import {
  addLinkedFolder,
  describeSync,
  MAX_LINKED,
  syncLinkedFolder,
} from "@/lib/linked-folder"

/** How often a linked folder is read again while the page is in view. */
const EVERY = 5000

export type LinkedFolders = {
  states: Record<string, LinkState>
  /** Asks for a folder and links it. Returns the explorer folder it became. */
  link: () => Promise<string | null>
  /** Asks the browser for access again, after a restart. */
  reconnect: (root: string) => Promise<void>
}

/**
 * Keeps linked folders in step with the disk: read when the page opens, when
 * it comes back into view (from Blender, say), and every few seconds while it
 * is showing. Linking can be undone; following the disk is bookkeeping, so it
 * goes through `amend` and never becomes an undo step.
 */
export function useLinkedFolders(
  w: Workspace,
  ready: boolean,
  {
    change,
    amend,
    notify,
  }: {
    change: (fn: (current: Workspace) => Workspace) => boolean
    amend: (fn: (current: Workspace) => Workspace) => void
    notify: (message: string) => void
  }
): LinkedFolders {
  const [states, setStates] = useState<Record<string, LinkState>>({})
  const reading = useRef(new Set<string>())
  const roots = (w.folders ?? []).filter((f) => f.linked).map((f) => f.id)
  const key = roots.join()

  const read = async (root: string, quiet: boolean) => {
    if (reading.current.has(root)) return
    reading.current.add(root)
    try {
      const { files, more } = await scanFolder(root)
      let said = ""
      amend((current) => {
        const { workspace, counts } = syncLinkedFolder(current, root, files)
        said = describeSync(counts)
        return workspace
      })
      if (said && !quiet) notify(`Project folder: ${said}.`)
      if (more && quiet)
        notify(
          `Only the first ${MAX_LINKED} asset files of that folder are shown. Link a folder further in to see the rest.`
        )
    } catch {
      // Moved or unplugged; its files stay listed and the next look may work.
    } finally {
      reading.current.delete(root)
    }
  }
  const look = useEffectEvent(async () => {
    for (const root of roots) {
      const state = await openFolder(root).catch(() => "gone" as const)
      setStates((prev) =>
        prev[root] === state ? prev : { ...prev, [root]: state }
      )
      if (state === "ready") await read(root, false)
    }
  })

  useEffect(() => {
    if (!ready || !key) return
    const now = () => {
      if (document.visibilityState === "visible") void look()
    }
    now()
    const timer = setInterval(now, EVERY)
    window.addEventListener("focus", now)
    document.addEventListener("visibilitychange", now)
    return () => {
      clearInterval(timer)
      window.removeEventListener("focus", now)
      document.removeEventListener("visibilitychange", now)
    }
  }, [ready, key])

  // Shortly after opening, like unused file contents: an unlink can be undone
  // for as long as the page stays open.
  const forget = useEffectEvent(
    () => void forgetFolders(new Set(roots)).catch(() => {})
  )
  useEffect(() => {
    if (!ready) return
    const timer = setTimeout(forget, 2000)
    return () => clearTimeout(timer)
  }, [ready])

  const link = async () => {
    try {
      const handle = await pickFolder()
      if (!handle) return null
      let root = ""
      change((current) => {
        const made = addLinkedFolder(current, handle.name)
        root = made.id
        return made.workspace
      })
      await rememberFolder(root, handle)
      setStates((prev) => ({ ...prev, [root]: "ready" }))
      notify(`Reading "${handle.name}"…`)
      await read(root, true)
      notify(
        `"${handle.name}" is linked. Its files stay where they are, and previews follow when you save over them.`
      )
      return root
    } catch (error) {
      notify(
        error instanceof Error ? error.message : "Could not link that folder."
      )
      return null
    }
  }
  const reconnect = async (root: string) => {
    const state = await openFolder(root, true).catch(() => "gone" as const)
    setStates((prev) => ({ ...prev, [root]: state }))
    if (state === "ready") await read(root, false)
    if (state === "gone")
      notify(
        "This browser no longer has that folder. Remove it and link it again."
      )
  }
  return { states, link, reconnect }
}
