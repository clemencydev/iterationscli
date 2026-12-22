"use client"

// The pointers of the other people in a shared workspace. A pointer is sent as
// a place in something both screens show (a ticket, a column, the whiteboard),
// so it points at the same thing whatever the size of the window or the zoom.
import { useEffect, useRef, type CSSProperties, type RefObject } from "react"
import { along, type Person, type Presence, type Spot } from "@/lib/presence"
import styles from "./live.module.css"

const BOARD = "board"
/** How long a pointer that stopped stays in full. */
const RESTS_AFTER = 8000

/** Where on the page a pointer event is, as something others can find too. */
function spotOf(event: PointerEvent): Spot | null {
  const under = event.target instanceof Element ? event.target : null
  const world = under
    ?.closest("[data-live-surface]")
    ?.querySelector<HTMLElement>("[data-live-world]")
  if (world) {
    const box = world.getBoundingClientRect()
    const zoom = Number(world.dataset.liveWorld) || 1
    return {
      anchor: BOARD,
      // Whiteboard places are absolute; the scale undoes the one for shares.
      x: (event.clientX - box.left) / zoom / 1000,
      y: (event.clientY - box.top) / zoom,
    }
  }
  const anchor = under?.closest<HTMLElement>("[data-live]")
  if (!anchor) return null
  const box = anchor.getBoundingClientRect()
  return {
    anchor: anchor.dataset.live!,
    x: (event.clientX - box.left) / Math.max(1, box.width),
    y: event.clientY - box.top + anchor.scrollTop,
  }
}

/** The same place on this screen; null when it is not showing here. */
function placeOf(spot: Spot, dialog: Element | null): [number, number] | null {
  if (spot.anchor === BOARD) {
    const world = document.querySelector<HTMLElement>("[data-live-world]")
    const surface = world
      ?.closest("[data-live-surface]")
      ?.getBoundingClientRect()
    // Nothing under a dialog shows through it.
    if (!world || !surface || (dialog && !dialog.contains(world))) return null
    const box = world.getBoundingClientRect()
    const zoom = Number(world.dataset.liveWorld) || 1
    return inside(
      surface,
      box.left + spot.x * 1000 * zoom,
      box.top + spot.y * zoom
    )
  }
  // With the same ticket open twice, the last one is on top.
  const all = document.querySelectorAll<HTMLElement>(
    `[data-live="${CSS.escape(spot.anchor)}"]`
  )
  const anchor = all[all.length - 1]
  if (!anchor || (dialog && !dialog.contains(anchor))) return null
  const box = anchor.getBoundingClientRect()
  if (!box.width) return null
  const pane = anchor.closest("dialog,[data-pane],[data-live-frame]")
  return inside(
    pane?.getBoundingClientRect() ?? box,
    box.left + spot.x * box.width,
    box.top + spot.y - anchor.scrollTop
  )
}
const inside = (box: DOMRect, x: number, y: number): [number, number] | null =>
  x >= box.left - 2 &&
  x <= box.right + 2 &&
  y >= box.top - 2 &&
  y <= box.bottom + 2
    ? [x, y]
    : null

export default function LiveCursors({
  presence,
  people,
}: {
  presence: RefObject<Presence | null>
  people: Person[]
}) {
  const layer = useRef<HTMLDivElement>(null)
  const anyone = people.length > 0

  // This person's pointer, for the others.
  useEffect(() => {
    if (!anyone) return
    const onMove = (event: PointerEvent) => {
      const spot = spotOf(event)
      if (spot) presence.current?.move(spot)
    }
    window.addEventListener("pointermove", onMove, {
      passive: true,
      capture: true,
    })
    window.addEventListener("pointerdown", onMove, {
      passive: true,
      capture: true,
    })
    return () => {
      window.removeEventListener("pointermove", onMove, true)
      window.removeEventListener("pointerdown", onMove, true)
    }
  }, [anyone, presence])

  // Theirs, drawn straight to the page: React has no part in 60 frames a second.
  useEffect(() => {
    if (!anyone) return
    let frame = 0
    let over: Element | null = null
    const draw = () => {
      frame = requestAnimationFrame(draw)
      const box = layer.current
      if (!box) return
      // A dialog covers everything but what was put on top after it.
      const dialog =
        [...document.querySelectorAll("dialog:modal")].at(-1) ?? null
      if (
        box.showPopover &&
        (dialog !== over || !box.matches(":popover-open"))
      ) {
        over = dialog
        if (box.matches(":popover-open")) box.hidePopover()
        box.showPopover()
      }
      const now = performance.now()
      for (const child of box.children) {
        const cursor = child as HTMLElement
        const person = presence.current?.people.get(cursor.dataset.person!)
        const at = person && along(person.path, now)
        const from = at && placeOf(at.from, dialog)
        const to = at && (at.to === at.from ? from : placeOf(at.to, dialog))
        if (!from || !to || !at) {
          cursor.style.opacity = "0"
          continue
        }
        const x = from[0] + (to[0] - from[0]) * at.share
        const y = from[1] + (to[1] - from[1]) * at.share
        cursor.style.transform = `translate3d(${x}px, ${y}px, 0)`
        cursor.style.opacity = now - at.to.at > RESTS_AFTER ? "0.35" : "1"
      }
    }
    draw()
    return () => cancelAnimationFrame(frame)
  }, [anyone, presence])

  if (!anyone) return null
  return (
    <div
      ref={layer}
      popover="manual"
      className={styles.layer}
      aria-hidden="true"
    >
      {people.map((person) => (
        <div
          key={person.id}
          data-person={person.id}
          className={styles.cursor}
          style={{ "--person": person.color } as CSSProperties}
        >
          <svg width="18" height="20" viewBox="0 0 18 20">
            <path
              d="M1.5 1.5v14.5l4-3.6 2.6 6 2.9-1.3-2.6-5.9 5.6-.4z"
              fill="var(--person)"
              stroke="#fff"
              strokeWidth="1.3"
              strokeLinejoin="round"
            />
          </svg>
          <span>{person.name}</span>
        </div>
      ))}
    </div>
  )
}

/** A person as a small round initial. */
export function Avatar({
  name,
  color,
  size,
}: {
  name: string
  color: string
  size?: "small"
}) {
  return (
    <span
      className={styles.avatar}
      data-size={size}
      style={{ "--person": color } as CSSProperties}
      aria-hidden="true"
    >
      {name.trim().charAt(0).toUpperCase() || "?"}
    </span>
  )
}

/** Who else is here. Choosing somebody goes to where they are. */
export function People({
  people,
  where,
  onGo,
}: {
  people: Person[]
  where: (person: Person) => string
  onGo: (person: Person) => void
}) {
  if (!people.length) return null
  return (
    <div className={styles.people}>
      {people.map((person) => (
        <button
          key={person.id}
          title={`${person.name}: ${where(person)}`}
          aria-label={`Go to ${person.name} in ${where(person)}`}
          onClick={() => onGo(person)}
        >
          <Avatar name={person.name} color={person.color} />
        </button>
      ))}
    </div>
  )
}
