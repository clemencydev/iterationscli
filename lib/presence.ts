// Who else is in a shared workspace right now, and where their pointer is.
// Nothing here is saved: it goes from browser to browser over the workspace's
// live channel. To keep that cheap a pointer is sampled at the screen's rate
// but sent in batches, ten a second, and the other side plays the batch back
// at its own rate. Nothing at all is sent while nobody else is there.
// What sends and what time it is are passed in, so it runs under `node --test`.

/** Where a pointer is: in the thing named by `anchor`, x as a share of its width. */
export type Spot = { anchor: string; x: number; y: number }
export type Point = Spot & { at: number }
export type Person = {
  /** One browser tab. */
  id: string
  user: number
  name: string
  color: string
  view: string
  ticket: string | null
  /** Pointer positions still to be shown, by when. */
  path: Point[]
  heard: number
}
type Where = { view: string; ticket: string | null }
export type LiveMessage =
  | ({ t: "hi" | "here"; from: string; user: number; name: string } & Where)
  | { t: "bye"; from: string }
  | { t: "move"; from: string; a: string[]; p: number[] }
  | { t: "caret"; from: string; u: string }

const BATCH = 100
const SAMPLE = 14
/** People say they are still there this often, and are gone after that long. */
const BEAT = 25_000
const GONE = 60_000
/** Playback runs a little behind, so an uneven connection does not show. */
const BEHIND = 40
const MAX_BEHIND = 500
const MAX_PEOPLE = 24
const MAX_POINTS = 64
/** The horizontal place travels as a whole number out of this many. */
const FINE = 10_000

export const PERSON_COLORS = [
  "#f97316",
  "#22c55e",
  "#3b82f6",
  "#ec4899",
  "#eab308",
  "#14b8a6",
  "#a855f7",
  "#ef4444",
]
/** The same name has the same color everywhere: pointer, comments, lists. */
export const personColor = (name: string) =>
  PERSON_COLORS[
    [...name].reduce((sum, c) => sum + c.charCodeAt(0), 0) %
      PERSON_COLORS.length
  ]

export class Presence {
  readonly people = new Map<string, Person>()
  readonly id: string
  readonly send: (message: LiveMessage) => void
  private readonly changed: () => void
  private readonly now: () => number
  private me: { user: number; name: string } & Where
  private batch: Point[] = []
  private timer: ReturnType<typeof setTimeout> | undefined
  private beat: ReturnType<typeof setInterval>
  /** Text carets (LatexSource) arrive here. */
  onCaret: (update: string) => void = () => {}
  /** Somebody new wants to know everything. */
  onNew: () => void = () => {}

  constructor(
    id: string,
    me: { user: number; name: string } & Where,
    send: (message: LiveMessage) => void,
    changed: () => void,
    now: () => number = () => performance.now()
  ) {
    this.id = id
    this.me = me
    this.send = send
    this.changed = changed
    this.now = now
    this.beat = setInterval(() => this.tick(), BEAT)
  }

  /** Says hello; whoever is there answers. */
  join() {
    this.send({ t: "hi", from: this.id, ...this.me })
  }
  /** This person's name, or what they have open, changed. */
  set(next: Partial<{ name: string } & Where>) {
    const was = this.me
    this.me = { ...was, ...next }
    if (
      this.people.size &&
      (was.name !== this.me.name ||
        was.view !== this.me.view ||
        was.ticket !== this.me.ticket)
    )
      this.send({ t: "here", from: this.id, ...this.me })
  }
  private tick() {
    const now = this.now()
    for (const [id, person] of this.people)
      if (now - person.heard > GONE) {
        this.people.delete(id)
        this.changed()
      }
    if (this.people.size) this.send({ t: "here", from: this.id, ...this.me })
  }

  /** The pointer moved here. */
  move(spot: Spot) {
    if (!this.people.size) return
    const at = this.now()
    const last = this.batch[this.batch.length - 1]
    if (last && at - last.at < SAMPLE) this.batch[this.batch.length - 1] = { ...spot, at: last.at }
    else if (this.batch.length < MAX_POINTS) this.batch.push({ ...spot, at })
    this.timer ??= setTimeout(() => this.flush(), BATCH)
  }
  private flush() {
    this.timer = undefined
    const points = this.batch.splice(0)
    if (!points.length || !this.people.size) return
    const anchors = [...new Set(points.map((p) => p.anchor))]
    this.send({
      t: "move",
      from: this.id,
      a: anchors,
      p: points.flatMap((p) => [
        Math.round(p.at - points[0].at),
        anchors.indexOf(p.anchor),
        Math.round(p.x * FINE),
        Math.round(p.y),
      ]),
    })
  }
  caret(update: string) {
    if (this.people.size) this.send({ t: "caret", from: this.id, u: update })
  }

  /** What came in. It is from another browser, so nothing is taken for granted. */
  receive(message: unknown) {
    const m = message as LiveMessage | null
    if (!m || typeof m !== "object" || typeof m.from !== "string") return
    if (m.from === this.id || m.from.length > 64) return
    if (m.t === "bye") {
      if (this.people.delete(m.from)) this.changed()
      return
    }
    const now = this.now()
    const known = this.people.get(m.from)
    if (m.t === "hi" || m.t === "here") {
      if (!known && this.people.size >= MAX_PEOPLE) return
      const user = Number.isSafeInteger(m.user) ? m.user : 0
      const name = String(m.name ?? "").slice(0, 40) || "Someone"
      const next: Person = {
        id: m.from,
        user,
        name,
        color: personColor(name),
        view: String(m.view ?? "").slice(0, 40),
        ticket: typeof m.ticket === "string" ? m.ticket.slice(0, 64) : null,
        path: known?.path ?? [],
        heard: now,
      }
      this.people.set(m.from, next)
      if (m.t === "hi") {
        this.send({ t: "here", from: this.id, ...this.me })
        this.onNew()
      }
      if (
        !known ||
        known.name !== next.name ||
        known.view !== next.view ||
        known.ticket !== next.ticket
      )
        this.changed()
      return
    }
    if (!known) return
    known.heard = now
    if (m.t === "caret" && typeof m.u === "string") this.onCaret(m.u)
    if (m.t !== "move" || !Array.isArray(m.a) || !Array.isArray(m.p)) return
    const path = known.path
    const end = path[path.length - 1]?.at ?? 0
    // Straight on from the last batch, unless that has fallen behind.
    const start =
      end > now && end < now + MAX_BEHIND ? end + SAMPLE : now + BEHIND
    if (end >= now + MAX_BEHIND) path.splice(0, path.length - 1)
    for (let i = 0; i + 3 < m.p.length && i < MAX_POINTS * 4; i += 4) {
      const [after, which, x, y] = m.p.slice(i, i + 4)
      const anchor = m.a[which]
      if (typeof anchor !== "string" || ![after, x, y].every(Number.isFinite)) continue
      path.push({
        anchor,
        x: x / FINE,
        y,
        at: start + Math.min(Math.max(0, after), BATCH * 3),
      })
    }
  }

  leave() {
    if (this.people.size) this.send({ t: "bye", from: this.id })
  }
  close() {
    this.leave()
    clearInterval(this.beat)
    clearTimeout(this.timer)
    this.people.clear()
  }
}

/**
 * Where on its path a pointer is now: the two positions it is between and how
 * far along. Positions that have been passed are dropped, except the last.
 */
export function along(path: Point[], now: number) {
  while (path.length > 1 && path[1].at <= now) path.shift()
  const [from, to] = path
  if (!from) return null
  if (!to || from.at > now) return { from, to: from, share: 0 }
  return { from, to, share: (now - from.at) / Math.max(1, to.at - from.at) }
}
