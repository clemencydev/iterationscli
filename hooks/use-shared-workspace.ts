"use client"

import { useEffect, useRef, useState } from "react"
import {
  applyAwarenessUpdate,
  Awareness,
  encodeAwarenessUpdate,
} from "y-protocols/awareness"
import type { Workspace } from "@/lib/alpha"
import { usedBlobs } from "@/lib/files"
import {
  ask,
  fromBase64,
  lastAccount,
  rememberAccount,
  shelf,
  toBase64,
  wire,
} from "@/lib/shared-client"
import { personColor, Presence, type Person } from "@/lib/presence"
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
/** How often a moving text caret is sent. */
const CARET_EVERY = 100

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
 * workspace is given. `me` is what the others are told about this person.
 */
export function useSharedWorkspace(
  id: string | undefined,
  onRead: (shared: SharedPart, first: boolean) => void,
  me: { name: string; view: string; ticket: string | null }
) {
  const [state, setState] = useState<SharedState>({
    status: "opening",
    name: "",
    role: "viewer",
    problem: "",
  })
  const room = useRef<Room | null>(null)
  const presence = useRef<Presence | null>(null)
  const [people, setPeople] = useState<Person[]>([])
  /** Text carets in the files people type in together. */
  const [awareness, setAwareness] = useState<Awareness | null>(null)
  const self = useRef(me)
  useEffect(() => {
    self.current = me
    presence.current?.set(me)
  }, [me])
  const myName = me.name
  useEffect(() => {
    if (!awareness) return
    const color = personColor(myName)
    awareness.setLocalStateField("user", {
      name: myName,
      color,
      colorLight: `${color}44`,
    })
  }, [awareness, myName])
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
    let forgetCarets: (() => void) | undefined
    let connect: ((send: Presence["send"]) => Presence) | undefined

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
      const carets = new Awareness(made.shared.doc)
      let said: ReturnType<typeof setTimeout> | undefined
      const sayCaret = () => {
        said ??= setTimeout(() => {
          said = undefined
          presence.current?.caret(
            toBase64(encodeAwarenessUpdate(carets, [carets.clientID]))
          )
        }, CARET_EVERY)
      }
      carets.on("update", (_: unknown, origin: unknown) => {
        if (origin === "local") sayCaret()
      })
      forgetCarets = () => {
        clearTimeout(said)
        carets.destroy()
      }
      setAwareness(carets)
      connect = (send) => {
        presence.current?.close()
        const here = new Presence(
          crypto.randomUUID(),
          { user: account, ...self.current },
          send,
          () => setPeople([...here.people.values()])
        )
        here.onCaret = (update) => {
          try {
            applyAwarenessUpdate(carets, fromBase64(update), "remote")
          } catch {
            // Not a caret.
          }
        }
        here.onNew = sayCaret
        presence.current = here
        return here
      }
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
        const channel = client.channel(next)
        const here = connect?.((message) => {
          if (live && topic === next)
            void channel.send({ type: "broadcast", event: "live", payload: message })
        })
        channel
          .on("broadcast", { event: "live" }, ({ payload }) => {
            if (current) here?.receive(payload)
          })
          .on("broadcast", { event: "change" }, ({ payload }) => {
            if (current && Number.isSafeInteger(payload?.seq))
              made.noticed(payload.seq)
          })
          .subscribe((status) => {
            if (topic !== next) return
            live = status === "SUBSCRIBED"
            // Something may have been said while it was connecting.
            if (live && current) {
              void made.look()
              here?.join()
            }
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
    const onLeave = () => {
      presence.current?.leave()
      void room.current?.settle()
    }
    // Back from the browser's cache: the others were told goodbye.
    const onReturn = (event: PageTransitionEvent) => {
      if (event.persisted) presence.current?.join()
    }
    document.addEventListener("visibilitychange", onShow)
    window.addEventListener("online", look)
    window.addEventListener("pagehide", onLeave)
    window.addEventListener("pageshow", onReturn)
    looked = Date.now()
    void start()

    return () => {
      current = false
      clearInterval(timer)
      document.removeEventListener("visibilitychange", onShow)
      window.removeEventListener("online", look)
      window.removeEventListener("pagehide", onLeave)
      window.removeEventListener("pageshow", onReturn)
      presence.current?.close()
      presence.current = null
      setPeople([])
      forgetCarets?.()
      setAwareness(null)
      unlisten?.()
      void room.current?.close()
      room.current = null
    }
  }, [id])

  return { state: id ? state : null, room, presence, people, awareness }
}
