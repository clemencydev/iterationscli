"use client"

// The feature map: what the game will have, before it is code. Every feature
// is a node; a line from one to another means the first has to exist before
// the second. Dragging, linking and arranging happen on the map, and the
// tickets and assets a feature needs are in the panel beside it.
import { useEffect, useRef, useState, type CSSProperties } from "react"
import { addTask, type Workspace } from "@/lib/alpha"
import { assetFiles, assetType } from "@/lib/assets"
import {
  addFeature,
  addNeed,
  arrangeFeatures,
  buildOrder,
  connectFeature,
  deleteFeature,
  featureStatus,
  FEATURE_SIZE,
  featuresText,
  featureTasks,
  linkFeatureTask,
  needFile,
  NEED_KINDS,
  STATE_NAMES,
  updateFeature,
  updateNeed,
  type AssetNeed,
  type Feature,
  type FeatureState,
  type FeatureStatus,
  type NeedKind,
} from "@/lib/features"
import type { GameKind } from "@/lib/game-template"
import { startGame } from "@/lib/game-template"
import {
  Choice,
  plural,
  Section,
  TextField,
  useBox,
  type Change,
} from "./game-parts"
import styles from "./game.module.css"

type Camera = { x: number; y: number; zoom: number }
type Point = { x: number; y: number }
type Box = { width: number; height: number }
const { width: W, height: H } = FEATURE_SIZE
const STATES: FeatureState[] = ["building", "ready", "blocked", "idea", "done"]
const clampZoom = (zoom: number) => Math.min(4, Math.max(0.1, zoom))

/** The camera that shows every feature, no closer than life size. */
function fitted(features: Point[], box: Box): Camera {
  if (!features.length || !box.width) return { x: 0, y: 0, zoom: 1 }
  const left = Math.min(...features.map((f) => f.x))
  const top = Math.min(...features.map((f) => f.y))
  const right = Math.max(...features.map((f) => f.x)) + W
  const bottom = Math.max(...features.map((f) => f.y)) + H
  const zoom = clampZoom(
    Math.min(
      1,
      (box.width - 80) / (right - left),
      (box.height - 80) / (bottom - top)
    )
  )
  return {
    zoom,
    x: (box.width - (left + right) * zoom) / 2,
    y: (box.height - (top + bottom) * zoom) / 2,
  }
}

/** A line that leaves to the right and arrives from the left. */
function curve(from: Point, to: Point) {
  const pull = Math.max(40, Math.min(160, Math.abs(to.x - from.x) / 2))
  return `M${from.x} ${from.y}C${from.x + pull} ${from.y} ${to.x - pull} ${to.y} ${to.x} ${to.y}`
}

const freeName = (w: Workspace) => {
  const taken = (w.features ?? []).map((f) => f.name.toLowerCase())
  if (!taken.includes("new feature")) return "New feature"
  for (let n = 2; ; n++)
    if (!taken.includes(`new feature ${n}`)) return `New feature ${n}`
}

type Gesture =
  | { kind: "pan"; from: Point; camera: Camera; moved: boolean }
  | { kind: "move"; id: string; from: Point; start: Point }
  | { kind: "link"; id: string }

type Props = {
  w: Workspace
  change: Change
  /** The feature whose panel is open. */
  selected: string | null
  onSelect: (id: string | null) => void
  onOpenTask: (id: string) => void
  onOpenFile: (id: string) => void
  notify: (message: string) => void
}

export default function FeatureMap(props: Props) {
  const { w, change, selected, onSelect, notify } = props
  const features = w.features ?? []
  const [mapRef, box, map] = useBox<HTMLDivElement>()
  // Null until it is moved: until then everything is kept in view.
  const [camera, setCamera] = useState<Camera | null>(null)
  const view = camera ?? fitted(features, box)
  const [panning, setPanning] = useState(false)
  /** Where a feature being dragged is now; saved when it is let go. */
  const [moving, setMoving] = useState<(Point & { id: string }) | null>(null)
  /** The end of a line being drawn, and the feature under it. */
  const [link, setLink] = useState<
    (Point & { id: string; over?: string }) | null
  >(null)
  const [only, setOnly] = useState<FeatureState | null>(null)
  const [naming, setNaming] = useState<string | null>(null)
  const gesture = useRef<Gesture | null>(null)

  const status = new Map(features.map((f) => [f.id, featureStatus(w, f)]))
  const feature = features.find((f) => f.id === selected)
  const placeOf = (f: Feature): Point => (moving?.id === f.id ? moving : f)

  const latest = useRef(view)
  useEffect(() => {
    latest.current = view
  })
  useEffect(() => {
    const element = map.current
    if (!element) return
    const wheel = (event: WheelEvent) => {
      event.preventDefault()
      if (gesture.current) return
      const rect = element.getBoundingClientRect()
      const x = event.clientX - rect.left
      const y = event.clientY - rect.top
      const delta =
        event.deltaY *
        (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.height : 1)
      setCamera((saved) => {
        const c = saved ?? latest.current
        const zoom = clampZoom(c.zoom * Math.exp(-delta * 0.0015))
        return {
          zoom,
          x: x - ((x - c.x) * zoom) / c.zoom,
          y: y - ((y - c.y) * zoom) / c.zoom,
        }
      })
    }
    element.addEventListener("wheel", wheel, { passive: false })
    return () => element.removeEventListener("wheel", wheel)
  }, [map])

  const zoomTo = (value: number) => {
    const zoom = clampZoom(value)
    const x = box.width / 2
    const y = box.height / 2
    setCamera({
      zoom,
      x: x - ((x - view.x) * zoom) / view.zoom,
      y: y - ((y - view.y) * zoom) / view.zoom,
    })
  }
  const worldPoint = (e: { clientX: number; clientY: number }): Point => {
    const rect = map.current!.getBoundingClientRect()
    return {
      x: (e.clientX - rect.left - view.x) / view.zoom,
      y: (e.clientY - rect.top - view.y) / view.zoom,
    }
  }
  const featureAt = (at: Point, except?: string) =>
    features.findLast(
      (f) =>
        f.id !== except &&
        at.x >= f.x &&
        at.x <= f.x + W &&
        at.y >= f.y &&
        at.y <= f.y + H
    )

  /** A new feature with its middle at a point, or near the middle of the map. */
  const create = (at?: Point, after?: string) => {
    let id = ""
    const spot = at ?? {
      x: (box.width / 2 - view.x) / view.zoom,
      y: (box.height / 2 - view.y) / view.zoom,
    }
    const place = {
      x: Math.round(spot.x - W / 2),
      y: Math.round(spot.y - H / 2),
    }
    // Not exactly on top of another one.
    while (
      !at &&
      features.some((f) => Math.hypot(f.x - place.x, f.y - place.y) < 30)
    ) {
      place.x += 30
      place.y += 30
    }
    const done = change((current) => {
      const made = addFeature(current, freeName(current), {
        ...place,
        after: after ? [after] : [],
      })
      id = made.id
      return made.workspace
    })
    if (!done) return
    setCamera(view)
    setNaming(id)
    onSelect(id)
  }
  const remove = (f: Feature) => {
    if (
      change(
        (current) => deleteFeature(current, f.id),
        `Deleted "${f.name}". Ctrl+Z brings it back.`
      )
    )
      onSelect(null)
  }
  const unlink = (f: Feature, before: Feature) =>
    change(
      (current) => connectFeature(current, f.id, before.id, false),
      `"${f.name}" no longer needs "${before.name}".`
    )

  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.button !== 1) return
    const target = e.target as Element
    const node = target.closest<HTMLElement>("[data-feature]")
    // The line itself takes the click.
    if (e.button === 0 && target.closest("[data-edge]")) return
    const at = { x: e.clientX, y: e.clientY }
    setCamera(view)
    if (e.button === 1 || !node) {
      if (e.button === 1) e.preventDefault()
      gesture.current = {
        kind: "pan",
        from: at,
        camera: view,
        moved: e.button === 1,
      }
      setPanning(true)
      return
    }
    const id = node.dataset.feature!
    const f = features.find((other) => other.id === id)!
    onSelect(id)
    if (target.closest("[data-port]")) {
      gesture.current = { kind: "link", id }
      setLink({ id, ...worldPoint(e) })
    } else
      gesture.current = {
        kind: "move",
        id,
        from: at,
        start: { x: f.x, y: f.y },
      }
  }
  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    const now = gesture.current
    if (!now) return
    // Let go outside the map before it had hold of the pointer.
    if (!e.buttons) return up(e, true)
    // Held only once it is a drag, so that clicks still land on what is under
    // them.
    const hold = () => e.currentTarget.setPointerCapture(e.pointerId)
    if (now.kind === "link") {
      hold()
      const at = worldPoint(e)
      return setLink({ id: now.id, ...at, over: featureAt(at, now.id)?.id })
    }
    const dx = e.clientX - now.from.x
    const dy = e.clientY - now.from.y
    if (now.kind === "pan") {
      if (Math.hypot(dx, dy) > 3) {
        now.moved = true
        hold()
      }
      return setCamera({
        ...now.camera,
        x: now.camera.x + dx,
        y: now.camera.y + dy,
      })
    }
    if (!moving && Math.hypot(dx, dy) < 4) return
    hold()
    setMoving({
      id: now.id,
      x: Math.round(now.start.x + dx / view.zoom),
      y: Math.round(now.start.y + dy / view.zoom),
    })
  }
  const up = (e: React.PointerEvent<HTMLDivElement>, cancelled = false) => {
    const now = gesture.current
    gesture.current = null
    setPanning(false)
    setMoving(null)
    setLink(null)
    if (!now || cancelled) return
    if (now.kind === "pan") {
      // A press in place puts the feature down.
      if (!now.moved) onSelect(null)
    } else if (now.kind === "move") {
      if (moving)
        change((current) =>
          updateFeature(current, now.id, { x: moving.x, y: moving.y })
        )
    } else {
      const at = worldPoint(e)
      const over = featureAt(at, now.id)
      const self = featureAt(at)
      if (over) change((current) => connectFeature(current, over.id, now.id))
      else if (!self) create({ x: at.x + W / 2, y: at.y }, now.id)
    }
  }

  const copy = () =>
    void navigator.clipboard.writeText(featuresText(w)).then(
      () => notify("Copied the feature map as text."),
      () => notify("The browser did not allow copying.")
    )

  const port = (f: Feature): Point => {
    const at = placeOf(f)
    return { x: at.x + W, y: at.y + H / 2 }
  }
  return (
    <section className={styles.view}>
      <div className={styles.bar} role="toolbar" aria-label="Feature map">
        <button className={styles.primary} onClick={() => create()}>
          + Feature
        </button>
        <button
          disabled={features.length < 2}
          title="What comes first on the left, what needs it to the right"
          onClick={() => {
            if (change(arrangeFeatures)) setCamera(null)
          }}
        >
          Arrange
        </button>
        <button
          disabled={!features.length}
          onClick={copy}
          title="For a design document or a chat"
        >
          Copy as text
        </button>
        <span className={styles.grow} />
        <button aria-label="Zoom out" onClick={() => zoomTo(view.zoom / 1.2)}>
          −
        </button>
        <button title="Actual size" onClick={() => zoomTo(1)}>
          {Math.round(view.zoom * 100)}%
        </button>
        <button aria-label="Zoom in" onClick={() => zoomTo(view.zoom * 1.2)}>
          +
        </button>
        <button onClick={() => setCamera(null)}>Fit</button>
      </div>
      <div className={styles.body}>
        <div className={styles.main}>
          <div
            ref={mapRef}
            className={styles.map}
            data-panning={panning ? "" : undefined}
            style={{
              backgroundPosition: `${view.x}px ${view.y}px`,
              backgroundSize: `${24 * view.zoom}px ${24 * view.zoom}px`,
            }}
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={(e) => up(e, true)}
            onDoubleClick={(e) => {
              if (!(e.target as Element).closest("[data-feature],[data-edge]"))
                create(worldPoint(e))
            }}
          >
            <div
              className={styles.world}
              style={{
                transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`,
              }}
            >
              <svg className={styles.edges} width={1} height={1}>
                <defs>
                  <marker
                    id="feature-arrow"
                    viewBox="0 0 8 8"
                    refX={7}
                    refY={4}
                    markerWidth={5}
                    markerHeight={5}
                    orient="auto"
                  >
                    <path d="M0 0L8 4L0 8Z" fill="context-stroke" />
                  </marker>
                </defs>
                {features.flatMap((f) =>
                  f.after.flatMap((id) => {
                    const before = features.find((other) => other.id === id)
                    if (!before) return []
                    const at = placeOf(f)
                    const d = curve(port(before), {
                      x: at.x - 3,
                      y: at.y + H / 2,
                    })
                    return (
                      <g key={`${id}-${f.id}`} data-edge="">
                        <path
                          className={styles.edgeHit}
                          d={d}
                          onClick={() => unlink(f, before)}
                        >
                          <title>
                            {`"${f.name}" needs "${before.name}". Click to remove.`}
                          </title>
                        </path>
                        <path
                          className={styles.edge}
                          d={d}
                          data-done={
                            status.get(id)?.state === "done" ? "" : undefined
                          }
                          data-lit={
                            selected === f.id || selected === id
                              ? ""
                              : undefined
                          }
                          markerEnd="url(#feature-arrow)"
                        />
                      </g>
                    )
                  })
                )}
                {link && (
                  <path
                    className={styles.edgeDraft}
                    d={curve(
                      port(features.find((f) => f.id === link.id)!),
                      link
                    )}
                  />
                )}
              </svg>
              {features.map((f) => (
                <Node
                  key={f.id}
                  {...{ w, change, feature: f, remove }}
                  at={placeOf(f)}
                  status={status.get(f.id)!}
                  selected={f.id === selected}
                  target={link?.over === f.id}
                  faded={!!only && status.get(f.id)!.state !== only}
                  onSelect={onSelect}
                  onName={() => {
                    onSelect(f.id)
                    setNaming(f.id)
                  }}
                />
              ))}
            </div>
            {!features.length && (
              <Empty w={w} change={change} onCreate={() => create()} />
            )}
          </div>
        </div>
        {features.length > 0 && (
          <aside className={styles.side}>
            {feature ? (
              <Details
                key={feature.id}
                {...props}
                feature={feature}
                status={status.get(feature.id)!}
                naming={naming === feature.id}
                onNamed={() => setNaming(null)}
                remove={remove}
                unlink={unlink}
              />
            ) : (
              <Overview {...{ w, status, only, setOnly, onSelect }} />
            )}
          </aside>
        )}
      </div>
    </section>
  )
}

// ---- A node ----------------------------------------------------------------

function Node({
  w,
  change,
  feature,
  at,
  status,
  selected,
  target,
  faded,
  onSelect,
  onName,
  remove,
}: {
  w: Workspace
  change: Change
  feature: Feature
  at: Point
  status: FeatureStatus
  selected: boolean
  target: boolean
  faded: boolean
  onSelect: (id: string | null) => void
  onName: () => void
  remove: (feature: Feature) => void
}) {
  const tasks = featureTasks(w, feature)
  const filled = feature.assets.filter((need) => needFile(w, need)).length
  return (
    <div
      className={styles.feature}
      data-feature={feature.id}
      data-state={status.state}
      data-selected={selected ? "" : undefined}
      data-target={target ? "" : undefined}
      data-faded={faded ? "" : undefined}
      tabIndex={0}
      role="group"
      aria-label={`${feature.name}, ${STATE_NAMES[status.state]}`}
      style={{ left: at.x, top: at.y, width: W, height: H } as CSSProperties}
      onDoubleClick={onName}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget || e.ctrlKey || e.metaKey || e.altKey)
          return
        const step = e.shiftKey ? 50 : 10
        const by = {
          ArrowLeft: [-step, 0],
          ArrowRight: [step, 0],
          ArrowUp: [0, -step],
          ArrowDown: [0, step],
        }[e.key]
        if (by)
          change((current) =>
            updateFeature(current, feature.id, {
              x: feature.x + by[0],
              y: feature.y + by[1],
            })
          )
        else if (e.key === "Enter") onName()
        else if (e.key === " ") onSelect(feature.id)
        else if (e.key === "Delete" || e.key === "Backspace") remove(feature)
        else if (e.key === "Escape") onSelect(null)
        else return
        e.preventDefault()
      }}
    >
      <strong title={feature.name}>{feature.name}</strong>
      <p>{feature.summary}</p>
      <div className={styles.featureFoot}>
        <span className={styles.state} data-state={status.state}>
          {STATE_NAMES[status.state]}
        </span>
        <span className={styles.meter}>
          <i style={{ width: `${status.progress * 100}%` }} />
        </span>
        {tasks.length > 0 && (
          <span title="Tickets done">
            ▤ {tasks.filter((t) => t.done).length}/{tasks.length}
          </span>
        )}
        {feature.assets.length > 0 && (
          <span title="Assets in place">
            ◈ {filled}/{feature.assets.length}
          </span>
        )}
      </div>
      <button
        className={styles.port}
        data-port=""
        tabIndex={-1}
        aria-hidden="true"
        title="Drag to the feature that needs this one, or to an empty spot for a new one"
      >
        →
      </button>
    </div>
  )
}

// ---- The panel with nothing selected ---------------------------------------

function Overview({
  w,
  status,
  only,
  setOnly,
  onSelect,
}: {
  w: Workspace
  status: Map<string, FeatureStatus>
  only: FeatureState | null
  setOnly: (state: FeatureState | null) => void
  onSelect: (id: string) => void
}) {
  const order = buildOrder(w).map((feature) => ({
    feature,
    ...status.get(feature.id)!,
  }))
  const total = order.reduce((sum, f) => sum + f.progress, 0) / order.length
  const inState = (...states: FeatureState[]) =>
    order.filter((f) => states.includes(f.state))
  const list = (found: typeof order) => (
    <div className={styles.list}>
      {found.map(({ feature, state, blockers, missing }) => (
        <div key={feature.id} className={styles.planItem}>
          <button onClick={() => onSelect(feature.id)}>
            {feature.name}
            <span className={styles.state} data-state={state}>
              {STATE_NAMES[state]}
            </span>
          </button>
          {blockers.length + missing.length > 0 && (
            <small>{[...blockers, ...missing].join(" · ")}</small>
          )}
        </div>
      ))}
    </div>
  )
  const now = inState("building", "ready")
  const blocked = inState("blocked")
  const ideas = inState("idea")
  return (
    <>
      <Section title="The game" count={`${Math.round(total * 100)}%`}>
        <div className={styles.row}>
          {STATES.map((state) => (
            <button
              key={state}
              aria-pressed={only === state}
              title={only === state ? "Show all" : "Show only these on the map"}
              onClick={() => setOnly(only === state ? null : state)}
            >
              <span className={styles.state} data-state={state}>
                {STATE_NAMES[state]} {inState(state).length}
              </span>
            </button>
          ))}
        </div>
      </Section>
      {now.length > 0 && <Section title="Build now">{list(now)}</Section>}
      {blocked.length > 0 && (
        <Section title="Waiting" count={blocked.length}>
          {list(blocked)}
        </Section>
      )}
      {ideas.length > 0 && (
        <Section title="Ideas" count={ideas.length}>
          <p>
            These have no tickets or assets yet, so there is nothing to measure.
          </p>
          {list(ideas)}
        </Section>
      )}
      <Section title="How it works">
        <p>
          Drag from the arrow on a feature to the one that needs it.
          Double-click an empty spot for a new feature. Click a line to remove
          it.
        </p>
      </Section>
    </>
  )
}

// ---- The panel of one feature ----------------------------------------------

/** The files that could fill a need, best guesses only. */
function candidates(w: Workspace, need: AssetNeed) {
  const fits: Record<NeedKind, string[]> = {
    model: ["model"],
    animation: ["model", "sprite"],
    sprite: ["sprite", "texture"],
    texture: ["texture", "sprite"],
    sound: ["sound"],
    other: [],
  }
  const wanted = fits[need.kind]
  const files = wanted.length
    ? assetFiles(w).filter((f) => wanted.includes(assetType(w, f) ?? ""))
    : (w.files ?? [])
  return files.toSorted((a, b) => a.name.localeCompare(b.name))
}

function Details({
  w,
  change,
  feature,
  status,
  naming,
  onNamed,
  onSelect,
  onOpenTask,
  onOpenFile,
  remove,
  unlink,
}: Props & {
  feature: Feature
  status: FeatureStatus
  naming: boolean
  onNamed: () => void
  remove: (feature: Feature) => void
  unlink: (feature: Feature, before: Feature) => void
}) {
  const [task, setTask] = useState("")
  const [need, setNeed] = useState("")
  const [kind, setKind] = useState<NeedKind>("sprite")
  const name = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!naming) return
    const input = name.current?.querySelector("input")
    input?.focus()
    input?.select()
    onNamed()
  }, [naming, onNamed])

  const all = w.features ?? []
  const tasks = featureTasks(w, feature)
  const before = all.filter((f) => feature.after.includes(f.id))
  const next = all.filter((f) => f.after.includes(feature.id))
  const update = (patch: Partial<Feature>) =>
    change((current) => updateFeature(current, feature.id, patch))
  return (
    <>
      <div className={styles.section}>
        <div className={styles.item} ref={name}>
          <TextField
            label="Feature name"
            required
            value={feature.name}
            onSave={(value) => update({ name: value })}
          />
          <button
            className={styles.remove}
            aria-label="Close"
            title="Back to the whole game"
            onClick={() => onSelect(null)}
          >
            ×
          </button>
        </div>
        <textarea
          aria-label="What it is"
          placeholder="What does the player get? One or two sentences."
          value={feature.summary ?? ""}
          onChange={(e) => update({ summary: e.target.value })}
        />
        <div className={styles.row}>
          <span className={styles.state} data-state={status.state}>
            {STATE_NAMES[status.state]} · {Math.round(status.progress * 100)}%
          </span>
          <span className={styles.grow} />
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={!!feature.done}
              onChange={(e) => update({ done: e.target.checked })}
            />
            Call it done
          </label>
        </div>
        {status.blockers.map((blocker) => (
          <p key={blocker} className={styles.warn}>
            {blocker[0].toUpperCase() + blocker.slice(1)}
          </p>
        ))}
      </div>

      <Section
        title="Tickets"
        count={
          tasks.length
            ? `${tasks.filter((t) => t.done).length}/${tasks.length}`
            : undefined
        }
      >
        {tasks.map((t) => (
          <div key={t.id} className={styles.item}>
            <button onClick={() => onOpenTask(t.id)} title={t.title}>
              {t.done ? "✓" : "○"} {t.title}
            </button>
            <button
              className={styles.remove}
              aria-label={`Take "${t.title}" off this feature`}
              title="Take off this feature"
              onClick={() =>
                change((current) =>
                  linkFeatureTask(current, feature.id, t.id, false)
                )
              }
            >
              ×
            </button>
          </div>
        ))}
        <form
          className={styles.row}
          onSubmit={(e) => {
            e.preventDefault()
            const title = task.trim()
            if (!title) return
            if (
              change((current) => {
                const ids = new Set(current.tasks.map((t) => t.id))
                const added = addTask(current, title)
                const made = added.tasks.find((t) => !ids.has(t.id))!
                return linkFeatureTask(added, feature.id, made.id)
              })
            )
              setTask("")
          }}
        >
          <input
            aria-label="New ticket"
            placeholder="New ticket…"
            value={task}
            onChange={(e) => setTask(e.target.value)}
          />
          <button disabled={!task.trim()}>Add</button>
        </form>
        {w.tasks.length > tasks.length && (
          <select
            aria-label="Add an existing ticket"
            value=""
            onChange={(e) =>
              e.target.value &&
              change((current) =>
                linkFeatureTask(current, feature.id, e.target.value)
              )
            }
          >
            <option value="">Or one from the board…</option>
            {w.tasks
              .filter((t) => !feature.taskIds.includes(t.id))
              .map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
          </select>
        )}
      </Section>

      <Section
        title="Assets it needs"
        count={
          feature.assets.length
            ? `${feature.assets.filter((n) => needFile(w, n)).length}/${feature.assets.length}`
            : undefined
        }
      >
        {feature.assets.map((n) => {
          const file = needFile(w, n)
          const files = candidates(w, n)
          return (
            <div
              key={n.id}
              className={styles.need}
              data-filled={file ? "" : undefined}
            >
              <div className={styles.item}>
                <b aria-hidden="true">{file ? "✓" : "○"}</b>
                <span title={n.name}>{n.name}</span>
                <small>{n.kind}</small>
                {file && (
                  <button
                    className={styles.remove}
                    aria-label={`Open ${file.name}`}
                    title={`Open ${file.name}`}
                    onClick={() => onOpenFile(file.id)}
                  >
                    →
                  </button>
                )}
                <button
                  className={styles.remove}
                  aria-label={`Remove ${n.name}`}
                  title="Remove"
                  onClick={() =>
                    change((current) =>
                      updateNeed(current, feature.id, n.id, null)
                    )
                  }
                >
                  ×
                </button>
              </div>
              <select
                aria-label={`File for ${n.name}`}
                value={file?.id ?? ""}
                onChange={(e) =>
                  change((current) =>
                    updateNeed(current, feature.id, n.id, {
                      fileId: e.target.value || undefined,
                    })
                  )
                }
              >
                <option value="">Not made yet</option>
                {files.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
                {/* Filled by hand with something of another kind. */}
                {file && !files.includes(file) && (
                  <option value={file.id}>{file.name}</option>
                )}
              </select>
            </div>
          )
        })}
        <form
          className={styles.row}
          onSubmit={(e) => {
            e.preventDefault()
            if (
              need.trim() &&
              change((current) => addNeed(current, feature.id, kind, need))
            )
              setNeed("")
          }}
        >
          <select
            aria-label="Kind of asset"
            value={kind}
            onChange={(e) => setKind(e.target.value as NeedKind)}
          >
            {NEED_KINDS.map((k) => (
              <option key={k} value={k}>
                {k[0].toUpperCase() + k.slice(1)}
              </option>
            ))}
          </select>
          <input
            aria-label="Asset it needs"
            placeholder="Dash sound"
            value={need}
            onChange={(e) => setNeed(e.target.value)}
          />
          <button disabled={!need.trim()}>Add</button>
        </form>
      </Section>

      <Section title="Needs first">
        {before.map((f) => (
          <div key={f.id} className={styles.item}>
            <button onClick={() => onSelect(f.id)}>{f.name}</button>
            <button
              className={styles.remove}
              aria-label={`No longer needs ${f.name}`}
              title="No longer needed"
              onClick={() => unlink(feature, f)}
            >
              ×
            </button>
          </div>
        ))}
        {all.length > before.length + 1 && (
          <select
            aria-label="Add a feature that comes first"
            value=""
            onChange={(e) =>
              e.target.value &&
              change((current) =>
                connectFeature(current, feature.id, e.target.value)
              )
            }
          >
            <option value="">Something that comes first…</option>
            {all
              .filter(
                (f) => f.id !== feature.id && !feature.after.includes(f.id)
              )
              .map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
          </select>
        )}
        {next.length > 0 && (
          <small>
            {plural(next.length, "feature")} waiting on this:{" "}
            {next.map((f) => f.name).join(", ")}
          </small>
        )}
      </Section>
      <div className={styles.section}>
        <button className={styles.danger} onClick={() => remove(feature)}>
          Delete feature
        </button>
      </div>
    </>
  )
}

// ---- Nothing yet -----------------------------------------------------------

function Empty({
  w,
  change,
  onCreate,
}: {
  w: Workspace
  change: Change
  onCreate: () => void
}) {
  const [name, setName] = useState("")
  const [kind, setKind] = useState<GameKind>("2d")
  return (
    <div className={styles.mapEmpty} onPointerDown={(e) => e.stopPropagation()}>
      <form
        className={styles.empty}
        onDoubleClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault()
          change(
            (current) => startGame(current, name, kind).workspace,
            "Your game is set up. Ctrl+Z takes it all back."
          )
        }}
      >
        <h1>What will the game have?</h1>
        <span>
          Put every feature on the map before you code it, say what each one
          needs, and see what can be built now. Start with the usual first six,
          plus asset folders, labels, a design document and a balance table.
        </span>
        <div className={styles.row}>
          <input
            aria-label="Name of the game"
            placeholder="Name of the game"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Choice
            label="Kind of game"
            value={kind}
            onChange={setKind}
            options={[
              { value: "2d", label: "2D" },
              { value: "3d", label: "3D" },
            ]}
          />
          <button
            type="submit"
            className={styles.primary}
            disabled={!name.trim()}
          >
            Set up my game
          </button>
        </div>
        <button type="button" className={styles.quiet} onClick={onCreate}>
          Or start with one empty feature
        </button>
        {w.tasks.length > 0 && (
          <small>Nothing you already have is changed.</small>
        )}
      </form>
    </div>
  )
}
