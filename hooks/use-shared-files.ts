"use client"

import { useEffect, useRef, useState, type RefObject } from "react"
import type { Workspace } from "@/lib/alpha"
import { isTexSource, usedBlobs } from "@/lib/files"
import {
  fetchFilesFrom,
  filesArrived,
  getLocalBlob,
  replaceBlob,
} from "@/lib/file-store"
import { ask } from "@/lib/shared-client"
import { QUIET } from "@/lib/shared-doc"
import { WireError, type Room } from "@/lib/shared-room"

/** Texts longer than this are shared as files rather than typed in together. */
const MAX_SOURCE = 500_000

/**
 * Shares the contents of files in a shared workspace. Text sources are part of
 * the shared document, so several people can type in them; everything else
 * goes to cloud storage and is fetched when somebody looks at it. Returns how
 * many files are still being sent from here.
 */
export function useSharedFiles(
  id: string | undefined,
  room: RefObject<Room | null>,
  w: Workspace,
  ready: boolean,
  editor: boolean,
  notify: (message: string) => void
) {
  const [sending, setSending] = useState(0)
  /** Goes up when files were added while others were being sent. */
  const [round, setRound] = useState(0)
  const tell = useRef(notify)
  const latest = useRef(w)
  useEffect(() => {
    tell.current = notify
    latest.current = w
  })

  useEffect(() => {
    const shared = room.current?.shared
    if (!id || !ready || !shared) return
    const { sources, stored } = shared
    fetchFilesFrom(async (key) => {
      const text = sources.get(key)
      if (text) return new Blob([text.toString()], { type: "text/plain" })
      if (!stored.has(key)) return undefined
      const { url } = await ask<{ url: string }>(`/${id}/files?key=${key}`)
      const res = await fetch(url)
      return res.ok ? res.blob() : undefined
    })
    const onStored = (event: { keysChanged: Set<string> }) =>
      filesArrived(event.keysChanged)
    stored.observe(onStored as never)

    // Text that is typed in is also kept as an ordinary file here, for
    // everything that reads files.
    const changed = new Set<string>()
    let timer: ReturnType<typeof setTimeout> | undefined
    const keep = () => {
      clearTimeout(timer)
      timer = undefined
      for (const key of changed) {
        const text = sources.get(key)?.toString()
        if (text !== undefined)
          void replaceBlob(key, new Blob([text], { type: "text/plain" })).catch(
            () => {}
          )
      }
      changed.clear()
    }
    const onText = (events: { path: (string | number)[]; keys?: unknown }[]) => {
      for (const event of events)
        if (event.path.length) changed.add(String(event.path[0]))
        else
          for (const key of (event as unknown as { keysChanged: Set<string> })
            .keysChanged)
            changed.add(key)
      timer ??= setTimeout(keep, 800)
    }
    sources.observeDeep(onText as never)
    // Texts that changed while this device was away.
    for (const key of sources.keys()) changed.add(key)
    timer = setTimeout(keep, 800)
    return () => {
      if (timer) keep()
      stored.unobserve(onStored as never)
      sources.unobserveDeep(onText as never)
      fetchFilesFrom(null)
    }
  }, [id, ready, room])

  // Sends whatever is only on this device.
  const refused = useRef(new Set<string>())
  const busy = useRef(false)
  const again = useRef(false)
  const files = w.files
  useEffect(() => {
    if (!id || !ready || !editor) return
    let current = true
    const send = async () => {
      const shared = room.current?.shared
      if (!shared || !current) return
      if (busy.current) {
        again.current = true
        return
      }
      busy.current = true
      try {
        const names = new Map((latest.current.files ?? []).map((f) => [f.blob, f.name]))
        const waiting: { key: string; blob: Blob }[] = []
        for (const key of usedBlobs(latest.current)) {
          if (
            refused.current.has(key) ||
            shared.sources.has(key) ||
            shared.stored.has(key)
          )
            continue
          const blob = await getLocalBlob(key)
          if (!blob) continue
          const name = names.get(key)
          if (name && isTexSource(name) && blob.size <= MAX_SOURCE)
            shared.shareSource(key, await blob.text())
          else waiting.push({ key, blob })
        }
        for (const [i, { key, blob }] of waiting.entries()) {
          if (room.current?.shared !== shared) return
          setSending(waiting.length - i)
          try {
            const { url } = await ask<{ url: string }>(`/${id}/files`, "POST", {
              key,
              size: blob.size,
            })
            const res = await fetch(url, {
              method: "PUT",
              headers: {
                "Content-Type": blob.type || "application/octet-stream",
                "x-upsert": "true",
              },
              body: blob,
            })
            if (!res.ok) throw new Error(`Upload failed (${res.status}).`)
            shared.doc.transact(() => shared.stored.set(key, blob.size), QUIET)
          } catch (error) {
            // Refused for good, or a connection that may come back.
            if (error instanceof WireError && [400, 413].includes(error.status)) {
              refused.current.add(key)
              tell.current(`${names.get(key) ?? "A file"} was not shared. ${error.message}`)
            } else break
          }
        }
      } finally {
        busy.current = false
        setSending(0)
        if (again.current) {
          again.current = false
          setRound((n) => n + 1)
        }
      }
    }
    const soon = setTimeout(() => void send(), 600)
    // Whatever did not get through is tried again.
    const later = setInterval(() => void send(), 20000)
    return () => {
      current = false
      clearTimeout(soon)
      clearInterval(later)
    }
  }, [id, ready, editor, room, files, round])

  // Shortly after opening, contents that nothing refers to any more go.
  useEffect(() => {
    if (!id || !ready || !editor) return
    const timer = setTimeout(async () => {
      const open = room.current
      if (!open || open.status !== "synced") return
      const used = usedBlobs(latest.current)
      const { sources, stored, doc } = open.shared
      const old = [...stored.keys()].filter((key) => !used.has(key)).slice(0, 1000)
      const texts = [...sources.keys()].filter((key) => !used.has(key))
      if (old.length) {
        const gone = await ask(`/${id}/files`, "DELETE", { keys: old }).then(
          () => true,
          () => false
        )
        if (!gone) return
      }
      if (old.length || texts.length)
        doc.transact(() => {
          for (const key of old) stored.delete(key)
          for (const key of texts) sources.delete(key)
        }, QUIET)
    }, 30000)
    return () => clearTimeout(timer)
  }, [id, ready, editor, room])

  return sending
}
