"use client"

// The sprite sheet viewer: cut a picture into frames, name runs of them as
// clips, and watch a clip play at its own speed with every pixel sharp.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import {
  clipFrameAt,
  clipFrames,
  guessSheet,
  sheetFrames,
  spriteJson,
  type ClipLoop,
  type SpriteClip,
  type SpriteSheet,
} from "@/lib/assets"
import type { FileEntry } from "@/lib/files"
import { download } from "@/lib/file-store"
import { NumberField, plural, Section, TextField, useBox } from "./game-parts"
import styles from "./game.module.css"

const LOOPS: [ClipLoop, string][] = [
  ["loop", "Loops"],
  ["pingpong", "There and back"],
  ["once", "Plays once"],
]

/** The frames a sheet seems to have, going by its name and its pixels. */
function guess(image: HTMLImageElement, name: string) {
  const width = image.naturalWidth
  const height = image.naturalHeight
  let pixels: Uint8ClampedArray | undefined
  if (width * height <= 4096 * 2048) {
    const canvas = document.createElement("canvas")
    canvas.width = width
    canvas.height = height
    const c = canvas.getContext("2d", { willReadFrequently: true })
    c?.drawImage(image, 0, 0)
    pixels = c?.getImageData(0, 0, width, height).data
  }
  return guessSheet(name, width, height, pixels)
}

export default function SpriteStage({
  image,
  file,
  onSheet,
  panel,
}: {
  image: HTMLImageElement
  file: FileEntry
  onSheet: (sheet: SpriteSheet) => void
  /** The rest of the side panel. */
  panel: ReactNode
}) {
  const width = image.naturalWidth
  const height = image.naturalHeight
  const guessed = useMemo(() => guess(image, file.name), [image, file.name])
  const sheet = file.asset?.sprite ?? guessed
  const frames = sheetFrames(sheet, width, height)
  const clips = sheet.clips ?? []
  const [chosen, setChosen] = useState<string | null>(null)
  const [playing, setPlaying] = useState(true)
  const [still, setStill] = useState(0)
  const [zoom, setZoom] = useState(0)
  const [onion, setOnion] = useState(false)
  const [back, setBack] = useState<"checks" | "light" | "dark">("checks")
  /** Frames being picked on the sheet, before they are a clip. */
  const [picked, setPicked] = useState<{ from: number; to: number } | null>(
    null
  )
  const picking = useRef(false)
  const selected = clips.find((c) => c.id === chosen)
  const last = Math.max(0, frames.length - 1)
  const clip: Omit<SpriteClip, "id" | "name"> = selected ?? {
    fps: 12,
    loop: "loop",
    ...(picked ?? { from: 0, to: last }),
  }
  const [space, box] = useBox<HTMLDivElement>()
  const [tray, trayBox] = useBox<HTMLDivElement>()
  const preview = useRef<HTMLCanvasElement>(null)
  const map = useRef<HTMLCanvasElement>(null)
  const frame = Math.min(last, playing ? still : clamp(still, clip))

  const { from, to, fps, loop } = clip
  useEffect(() => {
    if (!playing) return
    const started = performance.now()
    let request = 0
    const tick = (now: number) => {
      const next = clipFrameAt({ from, to, fps, loop }, (now - started) / 1000)
      setStill(next)
      request = requestAnimationFrame(tick)
    }
    request = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(request)
  }, [playing, from, to, fps, loop])

  // Whole multiples only, so every pixel is the same size.
  const fitting = Math.min(
    (box.width - 24) / Math.max(1, sheet.frameWidth),
    (box.height - 24) / Math.max(1, sheet.frameHeight)
  )
  const fit = fitting >= 1 ? Math.floor(fitting) : Math.max(0.05, fitting)
  const scale = zoom || fit

  const order = clipFrames({ from, to, loop })
  const before = frames[order[Math.max(0, order.indexOf(frame) - 1)]]
  const current = frames[frame]
  useEffect(() => {
    const canvas = preview.current
    const c = canvas?.getContext("2d")
    if (!canvas || !c || !current) return
    canvas.width = current.width
    canvas.height = current.height
    const draw = (f: typeof current, alpha: number) => {
      c.globalAlpha = alpha
      c.drawImage(image, f.x, f.y, f.width, f.height, 0, 0, f.width, f.height)
    }
    if (onion && before && before !== current) draw(before, 0.35)
    draw(current, 1)
  }, [image, current, before, onion])

  // The sheet itself, as large as the tray allows.
  const room = Math.min(
    (trayBox.width - 24) / width,
    Math.max(
      (trayBox.height - 24) / height,
      64 / Math.max(1, sheet.frameHeight)
    )
  )
  const mapScale = Math.max(
    0.05,
    room >= 1 ? Math.min(6, Math.floor(room)) : room
  )
  const low = Math.min(from, to)
  const high = Math.max(from, to)
  useEffect(() => {
    const canvas = map.current
    const c = canvas?.getContext("2d")
    if (!canvas || !c) return
    const ratio = window.devicePixelRatio || 1
    canvas.width = Math.max(1, Math.round(width * mapScale * ratio))
    canvas.height = Math.max(1, Math.round(height * mapScale * ratio))
    c.imageSmoothingEnabled = false
    c.scale(mapScale * ratio, mapScale * ratio)
    c.drawImage(image, 0, 0)
    const accent = getComputedStyle(canvas).getPropertyValue("--alpha-accent")
    const list = sheetFrames(
      {
        frameWidth: sheet.frameWidth,
        frameHeight: sheet.frameHeight,
        margin: sheet.margin,
        spacing: sheet.spacing,
      },
      width,
      height
    )
    c.lineWidth = 1 / mapScale
    list.forEach((f, i) => {
      const inside = i >= low && i <= high
      c.strokeStyle = inside ? accent : "#8a8f9880"
      c.strokeRect(
        f.x + c.lineWidth / 2,
        f.y + c.lineWidth / 2,
        f.width - c.lineWidth,
        f.height - c.lineWidth
      )
      if (!inside) return
      c.fillStyle = accent
      c.globalAlpha = i === frame ? 0.4 : 0.12
      c.fillRect(f.x, f.y, f.width, f.height)
      c.globalAlpha = 1
    })
  }, [
    image,
    width,
    height,
    mapScale,
    low,
    high,
    frame,
    sheet.frameWidth,
    sheet.frameHeight,
    sheet.margin,
    sheet.spacing,
  ])

  const save = (patch: Partial<SpriteSheet>) => onSheet({ ...sheet, ...patch })
  const patchClip = (id: string, patch: Partial<SpriteClip>) =>
    save({ clips: clips.map((c) => (c.id === id ? { ...c, ...patch } : c)) })
  const addClip = () => {
    const names = new Set(clips.map((c) => c.name))
    let name = "clip"
    for (let n = 2; names.has(name); n++) name = `clip ${n}`
    const made: SpriteClip = {
      id: crypto.randomUUID(),
      name,
      fps: 12,
      loop: "loop",
      ...(picked ?? { from: 0, to: last }),
    }
    save({ clips: [...clips, made] })
    setChosen(made.id)
    setPicked(null)
  }
  /** The frame under the pointer on the sheet. */
  const frameUnder = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const x = ((e.clientX - rect.left) / rect.width) * width
    const y = ((e.clientY - rect.top) / rect.height) * height
    const found = frames.findIndex(
      (f) => x >= f.x && x < f.x + f.width && y >= f.y && y < f.y + f.height
    )
    return found < 0 ? null : found
  }
  const choose = (range: { from: number; to: number }) => {
    if (selected) patchClip(selected.id, range)
    else setPicked(range)
  }
  const columns = new Set(frames.map((f) => f.x)).size
  const rows = new Set(frames.map((f) => f.y)).size
  const base = file.name.replace(/\.[^.]+$/, "")

  return (
    <>
      <div className={styles.main}>
        <div className={styles.bar} role="toolbar" aria-label="Sprite preview">
          <button
            onClick={() => setPlaying(!playing)}
            aria-label={playing ? "Pause" : "Play"}
          >
            {playing ? "❚❚" : "▶"}
          </button>
          <button
            aria-label="Previous frame"
            title="Previous frame"
            onClick={() => {
              setPlaying(false)
              setStill(order.at(order.indexOf(frame) - 1) ?? from)
            }}
          >
            ‹
          </button>
          <button
            aria-label="Next frame"
            title="Next frame"
            onClick={() => {
              setPlaying(false)
              setStill(order[(order.indexOf(frame) + 1) % order.length])
            }}
          >
            ›
          </button>
          <select
            aria-label="Clip shown"
            value={selected?.id ?? ""}
            onChange={(e) => {
              setChosen(e.target.value || null)
              setPicked(null)
            }}
          >
            <option value="">{picked ? "Picked frames" : "Every frame"}</option>
            {clips.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Zoom"
            value={zoom}
            onChange={(e) => setZoom(Number(e.target.value))}
          >
            <option value={0}>Fit</option>
            {[1, 2, 3, 4, 6, 8, 12, 16].map((n) => (
              <option key={n} value={n}>
                {n}×
              </option>
            ))}
          </select>
          <select
            aria-label="Background"
            value={back}
            onChange={(e) => setBack(e.target.value as typeof back)}
          >
            <option value="checks">Checks</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={onion}
              onChange={(e) => setOnion(e.target.checked)}
            />
            Show the frame before
          </label>
        </div>
        <div className={styles.stage} ref={space} data-back={back}>
          {current ? (
            <canvas
              ref={preview}
              role="img"
              aria-label={`Frame ${frame} of ${file.name}`}
              style={{
                width: current.width * scale,
                height: current.height * scale,
                imageRendering: scale >= 1 ? "pixelated" : "auto",
              }}
            />
          ) : (
            <p className={styles.message}>
              No whole frame fits. Make the frame size smaller than the picture
              ({width}×{height}).
            </p>
          )}
          <span className={styles.float}>
            Frame {frame} · {Number(scale.toFixed(2))}×
          </span>
        </div>
        <div className={styles.sheet} ref={tray}>
          <canvas
            ref={map}
            role="img"
            aria-label={`Sprite sheet with ${plural(frames.length, "frame")}. Drag across frames to pick a run.`}
            title="Drag across frames to pick a run"
            style={{ width: width * mapScale, height: height * mapScale }}
            onPointerDown={(e) => {
              const at = frameUnder(e)
              if (at === null || e.button !== 0) return
              e.currentTarget.setPointerCapture(e.pointerId)
              picking.current = true
              choose({ from: at, to: at })
            }}
            onPointerMove={(e) => {
              if (!picking.current) return
              const at = frameUnder(e)
              if (at !== null && at !== to) choose({ from, to: at })
            }}
            onPointerUp={() => {
              picking.current = false
            }}
            onPointerCancel={() => {
              picking.current = false
            }}
          />
        </div>
      </div>
      <aside className={styles.side}>
        <Section title="Frames" count={frames.length}>
          <div className={styles.fields}>
            <NumberField
              label="Frame width"
              min={1}
              max={width}
              value={sheet.frameWidth}
              onChange={(frameWidth) => save({ frameWidth })}
            />
            <NumberField
              label="Frame height"
              min={1}
              max={height}
              value={sheet.frameHeight}
              onChange={(frameHeight) => save({ frameHeight })}
            />
            <NumberField
              label="Outer margin"
              min={0}
              max={Math.min(width, height)}
              value={sheet.margin ?? 0}
              onChange={(margin) => save({ margin })}
            />
            <NumberField
              label="Gap between"
              min={0}
              max={Math.min(width, height)}
              value={sheet.spacing ?? 0}
              onChange={(spacing) => save({ spacing })}
            />
          </div>
          <small>
            {columns} across × {rows} down on a {width}×{height} px sheet
          </small>
        </Section>
        <Section title="Clips" count={clips.length}>
          {clips.map((c) => (
            <div
              key={c.id}
              className={styles.clip}
              data-active={c.id === chosen ? "" : undefined}
              onFocus={() => setChosen(c.id)}
            >
              <div className={styles.item}>
                <TextField
                  label="Clip name"
                  required
                  value={c.name}
                  onSave={(name) => patchClip(c.id, { name: name.trim() })}
                />
                <button
                  onClick={() => {
                    setChosen(c.id)
                    setPlaying(true)
                  }}
                  aria-label={`Play ${c.name}`}
                >
                  ▶
                </button>
                <button
                  className={styles.remove}
                  aria-label={`Delete clip ${c.name}`}
                  title="Delete"
                  onClick={() =>
                    save({ clips: clips.filter((x) => x.id !== c.id) })
                  }
                >
                  ×
                </button>
              </div>
              <div className={styles.clipFields}>
                <NumberField
                  label="From"
                  min={0}
                  max={last}
                  value={c.from}
                  onChange={(value) => patchClip(c.id, { from: value })}
                />
                <NumberField
                  label="To"
                  min={0}
                  max={last}
                  value={c.to}
                  onChange={(value) => patchClip(c.id, { to: value })}
                />
                <NumberField
                  label="FPS"
                  min={1}
                  max={60}
                  value={c.fps}
                  onChange={(value) => patchClip(c.id, { fps: value })}
                />
              </div>
              <select
                aria-label="How the clip repeats"
                value={c.loop}
                onChange={(e) =>
                  patchClip(c.id, { loop: e.target.value as ClipLoop })
                }
              >
                {LOOPS.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          ))}
          <button onClick={addClip} disabled={!frames.length}>
            {picked
              ? `+ Clip from frames ${picked.from}–${picked.to}`
              : "+ Clip"}
          </button>
          <small>
            Drag across frames on the sheet to pick a run. With a clip chosen,
            that changes its frames.
          </small>
        </Section>
        <Section title="Export">
          <button
            disabled={!frames.length}
            onClick={() =>
              download(
                `${base}.json`,
                spriteJson(file.name, sheet, width, height),
                "application/json"
              )
            }
          >
            Frames and clips as JSON ↓
          </button>
          <small>
            In the format Aseprite exports, which Unity, Godot and Phaser can
            import.
          </small>
        </Section>
        {panel}
      </aside>
    </>
  )
}

/** Keeps a frame that is standing still inside the clip being shown. */
function clamp(frame: number, clip: Pick<SpriteClip, "from" | "to">) {
  return Math.min(
    Math.max(clip.from, clip.to),
    Math.max(Math.min(clip.from, clip.to), frame)
  )
}
