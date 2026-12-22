"use client"

import { useEffect, useRef, useState } from "react"
import type { Workspace } from "@/lib/alpha"
import { usedBlobs } from "@/lib/files"
import {
  ask,
  lastAccount,
  rememberAccount,
  shelf,
  wire,
} from "@/lib/shared-client"
import type { SharedDoc } from "@/lib/shared-doc"
import {
  Room,
  WireError,
  type Role,
  type RoomStatus,
} from "@/lib/shared-room"

/** How often to look for changes without and with a live channel. */
const LOOK_EVERY = 2000
const LOOK_EVERY_LIVE = 20000

export type SharedState = {
  status: RoomStatus
  name: string
  role: Role
  problem: string
}
type SharedPart = ReturnType<SharedDoc["read"]>

/**
 * Opens a shared workspace and follows it. `onRead` gets its contents when it
 * opens and whenever somebody else changes something. Returns null when no
 * workspace is given.
 */
export function useSharedWorkspace(
  id: string | undefined,
  onRead: (shared: SharedPart, first: boolean) => void
) {
  const [state, setState] = useState<SharedState>({
    status: "opening",
    name: "",
    role: "viewer",
    problem: "",
  })
  const room = useRef<Room | null>(null)
  const receive = useRef(onRead)
  useEffect(() => {
    receive.current = onRead
  })

  useEffect(() => {
    if (!id) return
    let current = true
    let unlisten: (() => void) | undefined
    let topic = ""
    let live = false
    let looked = 0

    const start = async () => {
      let account: number | null
      try {
        account = (await ask<{ account: number }>("")).account
        rememberAccount(account)
      } catch (error) {
        const refused = error instanceof WireError ? error.status : 0
        if (refused === 401) {
          rememberAccount(null)
          if (current) setState((s) => ({ ...s, status: "signed-out" }))
          return
        }
        account = lastAccount()
        // Not set up here, or never opened on this device: keep trying.
        if (account === null || refused === 503) {
          if (current)
            setState((s) => ({
              ...s,
              status: "offline",
              problem: refused ? (error as Error).message : "",
            }))
          return
        }
      }
      if (!current) return
      const made: Room = new Room(
        wire(id),
        shelf(account, id, () => usedBlobs(made.shared.read() as Workspace)),
        {
          onOpen: () => receive.current(made.shared.read(), true),
          onChange: () => receive.current(made.shared.read(), false),
          onInfo: () => {
            if (!current) return
            if (made.status === "reset") return window.location.reload()
            setState({
              status: made.status,
              name: made.name,
              role: made.role,
              problem: made.problem,
            })
            void listen(made)
          },
        }
      )
      room.current = made
      await made.open()
    }

    /** Follows the live channel, which only says that something changed. */
    const listen = async (made: Room) => {
      if (!made.live || made.live.topic === topic) return
      const { url, key, topic: next } = made.live
      topic = next
      unlisten?.()
      live = false
      try {
        const { createClient } = await import("@supabase/supabase-js")
        if (!current || topic !== next) return
        const client = createClient(url, key, {
          auth: { persistSession: false, autoRefreshToken: false },
        })
        client
          .channel(next)
          .on("broadcast", { event: "change" }, ({ payload }) => {
            if (current && Number.isSafeInteger(payload?.seq))
              made.noticed(payload.seq)
          })
          .subscribe((status) => {
            if (topic !== next) return
            live = status === "SUBSCRIBED"
            // Something may have been said while it was connecting.
            if (live && current) void made.look()
          })
        unlisten = () => void client.removeAllChannels()
      } catch {
        // Looking every couple of seconds still works.
      }
    }

    const look = () => {
      looked = Date.now()
      if (room.current) void room.current.look()
      else void start()
    }
    const timer = setInterval(() => {
      if (document.visibilityState !== "visible") return
      const every = live && !room.current?.waiting ? LOOK_EVERY_LIVE : LOOK_EVERY
      if (Date.now() - looked >= every) look()
    }, 500)
    const onShow = () => {
      if (document.visibilityState === "visible") look()
      else void room.current?.settle()
    }
    const onLeave = () => void room.current?.settle()
    document.addEventListener("visibilitychange", onShow)
    window.addEventListener("online", look)
    window.addEventListener("pagehide", onLeave)
    looked = Date.now()
    void start()

    return () => {
      current = false
      clearInterval(timer)
      document.removeEventListener("visibilitychange", onShow)
      window.removeEventListener("online", look)
      window.removeEventListener("pagehide", onLeave)
      unlisten?.()
      void room.current?.close()
      room.current = null
    }
  }, [id])

  return { state: id ? state : null, room }
}
