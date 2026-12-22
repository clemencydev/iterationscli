// Keeps one browser's copy of a shared workspace in step with the server.
// Changes made here are kept on this device until the server has them, so
// working offline, a dropped connection or a closed tab loses nothing. What
// the network and the storage are is passed in, so it runs under `node --test`.
import * as Y from "yjs"
import { LOCAL, QUIET, REMOTE, SharedDoc } from "./shared-doc.ts"

export type Role = "owner" | "editor" | "viewer"
export type Pulled = {
  name: string
  role: Role
  /** The signed-in account. */
  user: number
  /** Number of the last change the server has. */
  seq: number
  updates: { seq: number; data: Uint8Array }[]
  live: { url: string; key: string; topic: string } | null
}
export type RoomStatus =
  | "opening"
  | "synced"
  | "saving"
  /** No connection. Changes are kept here and sent later. */
  | "offline"
  | "signed-out"
  /** Deleted, or this person is no longer in it. */
  | "gone"
  /** May only view it now, and had unsent changes: open it again. */
  | "reset"
  /** The server refuses a change made here (too large, or no room). */
  | "refused"

/** The server's answer when it is a refusal. Anything else thrown is a lost connection. */
export class WireError extends Error {
  status: number
  constructor(status: number, message = "") {
    super(message)
    this.status = status
  }
}
export type Wire = {
  pull: (after: number) => Promise<Pulled>
  push: (update: Uint8Array) => Promise<{ seq: number }>
}
export type Kept = {
  state: Uint8Array
  cursor: number
  name: string
  role: Role
}
export type Shelf = {
  load: () => Promise<{ kept?: Kept; unsent: { id: string; update: Uint8Array }[] }>
  save: (kept: Kept) => Promise<void>
  hold: (id: string, update: Uint8Array) => Promise<void>
  release: (id: string) => Promise<void>
  clear: () => Promise<void>
}
export type RoomEvents = {
  /** The workspace can be shown; from this device's copy when offline. */
  onOpen: () => void
  /** Somebody else's changes arrived. */
  onChange: () => void
  onInfo: () => void
}

const FLUSH_AFTER = 150
/** Typing in a text file is sent a few letters at a time. */
const FLUSH_TYPING_AFTER = 450
const SAVE_AFTER = 1000
/** Largest change sent at once; the server takes a little more. */
const MAX_SEND = 2_000_000

export class Room {
  readonly shared = new SharedDoc()
  status: RoomStatus = "opening"
  /** What the server said when it refused a change. */
  problem = ""
  name = ""
  role: Role = "viewer"
  live: Pulled["live"] = null
  private readonly wire: Wire
  private readonly shelf: Shelf
  private readonly events: RoomEvents
  private opened = false
  private closed = false
  private cursor = 0
  /** Number of the newest change known to exist. */
  private newest = 0
  private fresh: Uint8Array[] = []
  private unsent: { id: string; update: Uint8Array }[] = []
  private working: Promise<void> | null = null
  private again = false
  private pullNext = true
  /** A parcel the server would not take; not sent again until the page is. */
  private blocked: string | undefined
  private flushTimer: ReturnType<typeof setTimeout> | undefined
  private saveTimer: ReturnType<typeof setTimeout> | undefined

  constructor(wire: Wire, shelf: Shelf, events: RoomEvents) {
    this.wire = wire
    this.shelf = shelf
    this.events = events
    this.shared.doc.on("update", (update: Uint8Array, origin: unknown) => {
      this.saveSoon()
      if (origin === REMOTE) return
      this.fresh.push(update)
      this.flushTimer ??= setTimeout(() => {
        this.flushTimer = undefined
        void this.work()
      }, origin === LOCAL || origin === QUIET ? FLUSH_AFTER : FLUSH_TYPING_AFTER)
    })
  }

  async open() {
    const found = await this.shelf.load().catch(() => null)
    if (this.closed) return
    if (found?.kept) {
      const { state, cursor, name, role } = found.kept
      this.receive([state])
      Object.assign(this, { cursor, name, role })
    }
    if (found?.unsent.length) {
      this.unsent = found.unsent
      this.receive(found.unsent.map((u) => u.update))
    }
    if (found?.kept) this.ready()
    await this.look()
  }
  /** Nothing more to exchange. */
  private get over() {
    return this.status === "gone" || this.status === "reset"
  }
  private ready() {
    if (this.opened || this.closed) return
    this.opened = true
    this.events.onOpen()
  }

  /** Asks the server for anything new, and sends what is waiting. */
  look() {
    this.pullNext = true
    return this.work()
  }
  /** The server said change `seq` exists. */
  noticed(seq: number) {
    if (seq > this.newest) this.newest = seq
    if (this.newest > this.cursor) void this.work()
  }

  private work(): Promise<void> {
    if (this.closed || this.over) return Promise.resolve()
    if (this.working) {
      this.again = true
      return this.working
    }
    this.working = (async () => {
      do {
        this.again = false
        try {
          await this.exchange()
        } catch (error) {
          await this.failed(error)
          break
        }
      } while (this.again && !this.closed)
    })().finally(() => {
      this.working = null
    })
    return this.working
  }

  private async exchange() {
    if (this.pullNext || this.newest > this.cursor) {
      this.pullNext = false
      try {
        await this.pull()
      } catch (error) {
        this.pullNext = true
        throw error
      }
    }
    this.seal()
    if (this.blocked) return
    while (this.unsent.length && !this.closed) {
      this.become("saving")
      const next = this.unsent[0]
      const { seq } = await this.wire.push(next.update)
      this.unsent = this.unsent.filter((u) => u !== next)
      await this.shelf.release(next.id).catch(() => {})
      this.newest = Math.max(this.newest, seq)
      // Nobody else saved in between; otherwise theirs is still to come.
      if (seq === this.cursor + 1) this.cursor = seq
      this.saveSoon()
      this.seal()
    }
    if (this.newest > this.cursor) this.again = true
    else this.become("synced")
  }

  private async pull() {
    for (;;) {
      const got = await this.wire.pull(this.cursor)
      if (this.closed) return
      const changed =
        got.name !== this.name ||
        got.role !== this.role ||
        got.live?.topic !== this.live?.topic
      this.name = got.name
      this.role = got.role
      this.live = got.live
      this.newest = got.seq
      if (got.updates.length) {
        this.receive(got.updates.map((u) => u.data))
        this.cursor = got.updates[got.updates.length - 1].seq
        this.saveSoon()
        if (this.opened) this.events.onChange()
      }
      if (changed) this.events.onInfo()
      if (!got.updates.length || this.cursor >= got.seq) break
    }
    this.newest = this.cursor
    this.ready()
  }

  private receive(updates: Uint8Array[]) {
    this.shared.doc.transact(() => {
      for (const update of updates)
        try {
          Y.applyUpdate(this.shared.doc, update, REMOTE)
        } catch (error) {
          console.error("Skipped a change that could not be read:", error)
        }
    }, REMOTE)
  }

  /** Gathers the changes made since last time into parcels, kept until sent. */
  private seal() {
    clearTimeout(this.flushTimer)
    this.flushTimer = undefined
    const fresh = this.fresh.splice(0)
    for (let i = 0; i < fresh.length; ) {
      const parcel = [fresh[i]]
      let size = fresh[i++].length
      while (i < fresh.length && size + fresh[i].length <= MAX_SEND) {
        size += fresh[i].length
        parcel.push(fresh[i++])
      }
      const made = { id: crypto.randomUUID(), update: Y.mergeUpdates(parcel) }
      this.unsent.push(made)
      void this.shelf.hold(made.id, made.update).catch(() => {})
    }
  }

  private async failed(error: unknown) {
    if (this.closed) return
    const status = error instanceof WireError ? error.status : 0
    if (status === 410) {
      await this.shelf.clear().catch(() => {})
      return this.become("gone")
    }
    if (status === 401) return this.become("signed-out")
    if (status === 403) {
      // No longer allowed to edit. What is waiting will never be taken, so
      // start over from what the server has.
      await this.shelf.clear().catch(() => {})
      return this.become("reset")
    }
    if (status === 400 || status === 413) {
      this.problem = (error as Error).message
      this.blocked = this.unsent[0]?.id
      return this.become("refused")
    }
    this.become("offline")
  }
  private become(status: RoomStatus) {
    if (this.status === status) return
    this.status = status
    this.events.onInfo()
  }

  private saveSoon() {
    if (this.closed) return
    this.saveTimer ??= setTimeout(() => void this.save(), SAVE_AFTER)
  }
  private async save() {
    clearTimeout(this.saveTimer)
    this.saveTimer = undefined
    if (this.over || !this.opened) return
    // First what is unsent, so the copy never holds a change nobody will send.
    this.seal()
    if (this.unsent.length && !this.working) void this.work()
    await this.shelf
      .save({
        state: Y.encodeStateAsUpdate(this.shared.doc),
        cursor: this.cursor,
        name: this.name,
        role: this.role,
      })
      .catch(() => {})
  }

  /** Whether changes made here have not reached the server. */
  get waiting() {
    return this.fresh.length + this.unsent.length > 0
  }
  /** The page may go away: put everything where it survives, and try to send it. */
  async settle() {
    await Promise.all([this.save(), this.waiting ? this.work() : undefined])
  }
  async close() {
    if (this.closed) return
    await this.settle()
    this.closed = true
    clearTimeout(this.flushTimer)
    clearTimeout(this.saveTimer)
  }
}
