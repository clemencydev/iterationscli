"use client"

// The texture viewer: repeat a texture to find its seams, look at one channel
// of a packed map, wrap it around a shape, and check its size against what
// engines want.
import dynamic from "next/dynamic"
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { textureReport } from "@/lib/assets"
import { formatBytes, type FileEntry } from "@/lib/files"
import { Choice, Section, useBox } from "./game-parts"
import styles from "./game.module.css"

const TextureShape = dynamic(() => import("./TextureShape"), {
  ssr: false,
  loading: () => <p className={styles.message}>Opening 3D view…</p>,
})

type Channel = "rgb" | "r" | "g" | "b" | "a"
const CHANNELS: { value: Channel; label: string; title: string }[] = [
  { value: "rgb", label: "All", title: "The texture as it is" },
  { value: "r", label: "R", title: "Red only: often ambient occlusion" },
  { value: "g", label: "G", title: "Green only: often roughness" },
  { value: "b", label: "B", title: "Blue only: often metalness" },
  { value: "a", label: "A", title: "Alpha only: often a mask" },
]

/** One channel of a picture as shades of grey. */
function channelOf(image: HTMLImageElement, channel: Channel) {
  const canvas = document.createElement("canvas")
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  const c = canvas.getContext("2d", { willReadFrequently: channel !== "rgb" })
  if (!c) return canvas
  c.drawImage(image, 0, 0)
  if (channel === "rgb") return canvas
  const pixels = c.getImageData(0, 0, canvas.width, canvas.height)
  const { data } = pixels
  const at = { r: 0, g: 1, b: 2, a: 3 }[channel]
  for (let i = 0; i < data.length; i += 4) {
    data[i] = data[i + 1] = data[i + 2] = data[i + at]
    data[i + 3] = 255
  }
  c.putImageData(pixels, 0, 0)
  return canvas
}

export default function TextureStage({
  image,
  file,
  panel,
}: {
  image: HTMLImageElement
  file: FileEntry
  /** The rest of the side panel. */
  panel: ReactNode
}) {
  const width = image.naturalWidth
  const height = image.naturalHeight
  const [channel, setChannel] = useState<Channel>("rgb")
  const [tiles, setTiles] = useState(1)
  const [seams, setSeams] = useState(false)
  const [shape, setShape] = useState<"flat" | "sphere" | "cube" | "plane">(
    "flat"
  )
  const [space, box] = useBox<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const source = useMemo(() => channelOf(image, channel), [image, channel])
  const report = textureReport(width, height)

  const scale = Math.min(
    (box.width - 24) / (width * tiles),
    (box.height - 24) / (height * tiles)
  )
  // Small textures grow by whole steps, so their pixels stay even.
  const size =
    scale >= 1 ? Math.min(16, Math.floor(scale)) : Math.max(0.01, scale)
  useEffect(() => {
    const element = canvas.current
    const c = element?.getContext("2d")
    if (!element || !c || shape !== "flat") return
    const ratio = window.devicePixelRatio || 1
    element.width = Math.max(1, Math.round(width * tiles * size * ratio))
    element.height = Math.max(1, Math.round(height * tiles * size * ratio))
    c.imageSmoothingEnabled = size < 1
    c.imageSmoothingQuality = "high"
    c.scale(size * ratio, size * ratio)
    // Moving it by half puts the edges, where seams are, in the middle.
    const [dx, dy] = seams ? [width / 2, height / 2] : [0, 0]
    for (let y = seams ? -1 : 0; y < tiles; y++)
      for (let x = seams ? -1 : 0; x < tiles; x++)
        c.drawImage(source, x * width + dx, y * height + dy)
  }, [source, width, height, tiles, seams, size, shape])

  return (
    <>
      <div className={styles.main}>
        <div className={styles.bar} role="toolbar" aria-label="Texture viewer">
          <Choice
            label="Shown on"
            value={shape}
            onChange={setShape}
            options={[
              { value: "flat", label: "Flat" },
              { value: "sphere", label: "Sphere" },
              { value: "cube", label: "Cube" },
              { value: "plane", label: "Ground" },
            ]}
          />
          <Choice
            label="Channel"
            value={channel}
            onChange={setChannel}
            options={CHANNELS}
          />
          <select
            aria-label="Repeats"
            value={tiles}
            onChange={(e) => setTiles(Number(e.target.value))}
          >
            {[1, 2, 3, 4, 8].map((n) => (
              <option key={n} value={n}>
                {n === 1 ? "Once" : `${n} × ${n}`}
              </option>
            ))}
          </select>
          {shape === "flat" && (
            <button
              aria-pressed={seams}
              onClick={() => setSeams(!seams)}
              title="Moves the texture by half, so its edges meet in the middle"
            >
              Check seams
            </button>
          )}
        </div>
        <div className={styles.stage} ref={space} data-back="checks">
          {shape === "flat" ? (
            <canvas
              ref={canvas}
              role="img"
              aria-label={`${file.name}, repeated ${tiles} by ${tiles}`}
              style={{
                width: width * tiles * size,
                height: height * tiles * size,
              }}
            />
          ) : (
            <TextureShape source={source} shape={shape} tiles={tiles} />
          )}
        </div>
      </div>
      <aside className={styles.side}>
        <Section title="Texture">
          <dl>
            <dt>Size</dt>
            <dd>
              {width} × {height} px
            </dd>
            <dt>File</dt>
            <dd>{formatBytes(file.size)}</dd>
            <dt title="With mipmaps, 4 bytes a pixel">Video memory, raw</dt>
            <dd>{formatBytes(report.raw)}</dd>
            <dt title="With mipmaps, as BC7 or ASTC 4×4">Compressed</dt>
            <dd>{formatBytes(report.compressed)}</dd>
          </dl>
          {report.warnings.map((warning) => (
            <p key={warning} className={styles.warn}>
              {warning}
            </p>
          ))}
          {!report.warnings.length && (
            <p className={styles.ok}>
              A size engines like: it gets mipmaps and compresses.
            </p>
          )}
        </Section>
        {panel}
      </aside>
    </>
  )
}
