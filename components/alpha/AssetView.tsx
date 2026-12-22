"use client"

// The Assets view: every model, picture and sound in Files as what it is to a
// game. The gallery sorts them by type; opening one shows the right viewer
// with where it is used beside it.
import dynamic from "next/dynamic"
import { useEffect, useEffectEvent, useRef, useState } from "react"
import type { Workspace } from "@/lib/alpha"
import {
  assetFiles,
  assetType,
  sheetFrames,
  updateAsset,
  type AssetType,
  type ModelFacts,
  type ModelPoint,
} from "@/lib/assets"
import { clock } from "@/lib/annotations"
import { decodeSound, playSound, type Playing } from "@/lib/audio"
import { needFile } from "@/lib/features"
import {
  fileKind,
  filePlaces,
  fileTasks,
  folderPath,
  formatBytes,
  tieFile,
  updateFile,
  type FileEntry,
} from "@/lib/files"
import {
  download,
  getBlob,
  keepStorage,
  putBlob,
  useBlobUrl,
} from "@/lib/file-store"
import type { LinkedFolders } from "@/hooks/use-linked-folders"
import { canLinkFolders } from "@/lib/disk"
import {
  Choice,
  PLAY,
  plural,
  Section,
  useImage,
  type Change,
} from "./game-parts"
import Menu from "./Menu"
import { FileThumb } from "./Shapes"
import SoundStage, { SoundGroups } from "./SoundStage"
import SpriteStage from "./SpriteStage"
import TextureStage from "./TextureStage"
import styles from "./game.module.css"

const ModelStage = dynamic(() => import("./ModelStage"), {
  ssr: false,
  loading: () => (
    <p className={styles.message} style={{ margin: "auto" }}>
      Opening 3D view…
    </p>
  ),
})

const TYPE_NAMES: Record<AssetType, string> = {
  model: "Models",
  sprite: "Sprites",
  texture: "Textures",
  sound: "Sounds",
}
const ONE: Record<AssetType | "image", string> = {
  model: "Model",
  sprite: "Sprite",
  texture: "Texture",
  sound: "Sound",
  image: "Picture",
}
/** Cards drawn at once; a linked project can hold many hundreds. */
const PAGE = 120
/** Models above this size are only opened when asked for. */
const MAX_THUMB = 40e6

type Props = {
  w: Workspace
  change: Change
  /** Saves what opening a file found out; not an undo step. */
  amend: (fn: (current: Workspace) => Workspace) => void
  fileId: string | null
  onOpen: (id: string | null) => void
  onImport: (files: File[]) => Promise<string[]>
  onAnnotate: (id: string) => void
  onOpenTask: (id: string) => void
  onOpenFeature: (id: string) => void
  /** Puts a file on the whiteboard. */
  onPlace: (id: string) => void
  /** Puts a model or picture into the scene being built. */
  onAddToScene: (id: string) => void
  links: LinkedFolders
  notify: (message: string) => void
}

/** Keeps what loading a model found out, and a picture of it for the lists. */
async function rememberModel(
  amend: Props["amend"],
  file: FileEntry,
  model: ModelFacts,
  thumb: Blob | null
) {
  const key = thumb ? await putBlob(thumb).catch(() => undefined) : undefined
  if (key) keepStorage()
  amend((current) => {
    const now = (current.files ?? []).find((f) => f.id === file.id)
    // Changed on disk meanwhile: the next load reports again.
    if (!now || now.blob !== file.blob) return current
    const next = updateAsset(current, file.id, { model })
    return key ? updateFile(next, file.id, { thumb: key }) : next
  })
}

export default function AssetView(props: Props) {
  const file = assetFiles(props.w).find((f) => f.id === props.fileId)
  if (!file) return <Gallery {...props} />
  return <Inspector key={file.id} {...props} file={file} />
}

// ---- The gallery -----------------------------------------------------------

function details(type: AssetType | undefined, file: FileEntry) {
  if (type === "model" && file.asset?.model)
    return plural(file.asset.model.triangles, "triangle")
  if (type === "sprite" && file.asset?.sprite) {
    const { sprite } = file.asset
    const frames =
      file.width && file.height
        ? sheetFrames(sprite, file.width, file.height).length
        : 0
    return [
      frames && plural(frames, "frame"),
      sprite.clips?.length && plural(sprite.clips.length, "clip"),
    ]
      .filter(Boolean)
      .join(" · ")
  }
  if (type === "sound")
    return file.duration ? clock(file.duration) : formatBytes(file.size)
  return file.width && file.height
    ? `${file.width}×${file.height}`
    : formatBytes(file.size)
}

function Gallery({ w, change, amend, onOpen, onImport, links }: Props) {
  const [type, setType] = useState<AssetType | "all">("all")
  const [query, setQuery] = useState("")
  const [shown, setShown] = useState(PAGE)
  const [busy, setBusy] = useState(false)
  const [over, setOver] = useState(false)
  const [playing, setPlaying] = useState<string | null>(null)
  const player = useRef<Playing | null>(null)
  useEffect(() => () => player.current?.stop(), [])

  const all = assetFiles(w).map((file) => ({ file, type: assetType(w, file) }))
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const found = all.filter(
    (a) =>
      (type === "all" || a.type === type) &&
      words.every((word) =>
        `${a.file.name} ${folderPath(w, a.file.folder)}`
          .toLowerCase()
          .includes(word)
      )
  )
  // Models get their picture one at a time, the ones in view first.
  const [tried, setTried] = useState<string[]>([])
  const undrawn = found
    .slice(0, shown)
    .find(
      ({ file, type }) =>
        type === "model" &&
        !file.thumb &&
        !file.disk?.missing &&
        file.size < MAX_THUMB &&
        (!file.disk || links.states[file.disk.root] === "ready") &&
        !tried.includes(file.blob)
    )?.file
  const draw = useEffectEvent(async (file: FileEntry) => {
    const { disposeObject, loadModel, renderThumb } =
      await import("@/lib/three/load")
    const model = await loadModel(w, file)
    const thumb = await renderThumb(model)
    disposeObject(model.object)
    await rememberModel(amend, file, model.facts, thumb)
  })
  useEffect(() => {
    if (!undrawn) return
    let current = true
    draw(undrawn)
      // Opening it says what is wrong.
      .catch(() => {})
      .finally(() => {
        if (current) setTried((prev) => [...prev, undrawn.blob])
      })
    return () => {
      current = false
    }
    // The same file comes back as a new object whenever anything changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [undrawn?.blob])

  const asking = (w.folders ?? []).filter(
    (f) => f.linked && links.states[f.id] === "ask"
  )
  const take = async (list: FileList | null) => {
    if (!list?.length) return
    setBusy(true)
    const ids = await onImport([...list])
    setBusy(false)
    if (ids.length === 1) onOpen(ids[0])
  }
  const listen = async (file: FileEntry) => {
    player.current?.stop()
    player.current = null
    if (playing === file.id) return setPlaying(null)
    setPlaying(file.id)
    const buffer = await decodeSound(file.blob)
    const done = () => setPlaying((now) => (now === file.id ? null : now))
    if (!buffer) return done()
    player.current = playSound(buffer, { onEnd: done })
  }
  return (
    <section
      className={`${styles.view} ${styles.gallery}`}
      data-over={over ? "" : undefined}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return
        e.preventDefault()
        setOver(false)
        void take(e.dataTransfer.files)
      }}
    >
      <p className={styles.eyebrow}>SEE IT BEFORE THE ENGINE DOES</p>
      <h1>
        Assets <small>{all.length}</small>
      </h1>
      <p className={styles.muted}>
        Turn models around, play sprite sheets, look for seams in textures and
        test loops. Everything here is a file in Files.
      </p>
      <div className={styles.galleryBar}>
        <Choice
          label="Type of asset"
          value={type}
          onChange={(next) => {
            setType(next)
            setShown(PAGE)
          }}
          options={[
            { value: "all", label: "All" },
            ...(Object.keys(TYPE_NAMES) as AssetType[]).map((value) => ({
              value,
              label: `${TYPE_NAMES[value]} ${all.filter((a) => a.type === value).length || ""}`,
            })),
          ]}
        />
        <input
          aria-label="Filter assets"
          placeholder="Filter by name or folder…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <label className={styles.pick}>
          {busy ? "Importing…" : "Import assets…"}
          <input
            type="file"
            multiple
            disabled={busy}
            accept=".glb,.gltf,.fbx,.obj,.mtl,.stl,.ply,.bin,image/*,audio/*"
            onChange={(e) => {
              void take(e.target.files)
              e.target.value = ""
            }}
          />
        </label>
        <button
          onClick={() => void links.link()}
          title={
            canLinkFolders()
              ? "Shows your project's own files, and follows them as you save"
              : "Needs Chrome or Edge"
          }
        >
          Link project folder…
        </button>
      </div>
      {asking.map((f) => (
        <div key={f.id} className={styles.linked} role="status">
          <span className={styles.grow}>
            The browser needs your permission to read “{f.name}” again.
          </span>
          <button onClick={() => void links.reconnect(f.id)}>Reconnect</button>
        </div>
      ))}
      {type === "sound" && (
        <SoundGroups w={w} change={change} onOpen={onOpen} />
      )}
      {found.length ? (
        <div className={styles.grid}>
          {found.slice(0, shown).map(({ file, type: kind }) => (
            <div
              key={file.id}
              className={styles.card}
              data-missing={file.disk?.missing ? "" : undefined}
            >
              <button onClick={() => onOpen(file.id)} title={file.name}>
                <FileThumb file={file} className={styles.cardThumb} />
                <strong>{file.name}</strong>
                <small>
                  {ONE[kind ?? "image"]} ·{" "}
                  {file.disk?.missing
                    ? "not in the folder"
                    : details(kind, file)}
                </small>
              </button>
              {kind === "sound" && (
                <button
                  className={styles.cardPlay}
                  aria-label={`${playing === file.id ? "Stop" : "Play"} ${file.name}`}
                  onClick={() => void listen(file)}
                >
                  {playing === file.id ? "■" : PLAY}
                </button>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className={styles.empty}>
          {all.length ? "No asset matches." : "No assets yet."}
          <span>
            Import models (GLB, glTF, FBX, OBJ, STL, PLY), images and sounds, or
            drop them here. Or link your game&apos;s asset folder to see what is
            in it without copying anything.
          </span>
        </div>
      )}
      {found.length > shown && (
        <button className={styles.more} onClick={() => setShown(shown + PAGE)}>
          Show more ({found.length - shown} left)
        </button>
      )}
    </section>
  )
}

// ---- One asset -------------------------------------------------------------

function Inspector({
  w,
  change,
  amend,
  file,
  onOpen,
  onAnnotate,
  onOpenTask,
  onOpenFeature,
  onPlace,
  onAddToScene,
  links,
  notify,
}: Props & { file: FileEntry }) {
  const type = assetType(w, file)
  const isImage = fileKind(file.mime, file.name) === "image"
  const url = useBlobUrl(isImage ? file.blob : undefined)
  const image = useImage(url)
  const [activePoint, setActivePoint] = useState<string | null>(null)
  const points = file.asset?.points ?? []
  const tasks = fileTasks(w, file)
  const features = (w.features ?? []).filter((f) =>
    f.assets.some((need) => needFile(w, need)?.id === file.id)
  )
  const scenes = (w.scenes ?? []).filter((s) =>
    s.objects.some((o) => o.fileId === file.id)
  )
  const boards = filePlaces(w, file).objects.length

  // A linked file is not measured until it is looked at.
  const measured = useEffectEvent((width: number, height: number) => {
    if (file.width === width && file.height === height) return
    amend((current) =>
      (current.files ?? []).some((f) => f.id === file.id)
        ? updateFile(current, file.id, { width, height })
        : current
    )
  })
  useEffect(() => {
    if (image) measured(image.naturalWidth, image.naturalHeight)
  }, [image])

  const setPoints = (next: ModelPoint[]) =>
    change((current) =>
      updateAsset(current, file.id, { points: next.length ? next : undefined })
    )
  const place = file.disk && links.states[file.disk.root]
  const unread = (
    <div className={styles.empty}>
      {file.disk?.missing
        ? "This file is not in your project folder any more."
        : file.disk
          ? "This file is in your project folder, which is not connected."
          : "This file was imported on another device."}
      <span>
        {file.disk?.missing
          ? `It was at ${file.disk.path}. If it comes back there, it shows up here again.`
          : file.disk
            ? "The browser asks again after a restart before it lets a page read a folder."
            : "Its contents are stored in that browser only."}
      </span>
      {file.disk && place === "ask" && (
        <button
          className={styles.primary}
          onClick={() => void links.reconnect(file.disk!.root)}
        >
          Reconnect folder
        </button>
      )}
    </div>
  )

  const panel = (
    <>
      <Section
        title="Used in"
        count={tasks.length + features.length + scenes.length + boards}
      >
        {features.map((f) => (
          <div key={f.id} className={styles.item}>
            <button onClick={() => onOpenFeature(f.id)}>◆ {f.name}</button>
          </div>
        ))}
        {tasks.map((id) => (
          <div key={id} className={styles.item}>
            <button onClick={() => onOpenTask(id)}>
              ▤ {w.tasks.find((t) => t.id === id)?.title}
            </button>
            {file.taskIds?.includes(id) && (
              <button
                className={styles.remove}
                aria-label="Untie from this ticket"
                title="Untie"
                onClick={() =>
                  change((current) => tieFile(current, file.id, id, false))
                }
              >
                ×
              </button>
            )}
          </div>
        ))}
        {scenes.length > 0 && (
          <small>Scenes: {scenes.map((s) => s.name).join(", ")}</small>
        )}
        {boards > 0 && <small>On the whiteboard: {boards}</small>}
        <select
          aria-label="Tie to a ticket"
          value=""
          disabled={!w.tasks.length}
          onChange={(e) =>
            e.target.value &&
            change((current) => tieFile(current, file.id, e.target.value))
          }
        >
          <option value="">
            {w.tasks.length ? "Tie to a ticket…" : "No tickets yet"}
          </option>
          {w.tasks
            .filter((t) => !tasks.includes(t.id))
            .map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
        </select>
      </Section>
    </>
  )

  const body = () => {
    if (type === "model") {
      const facts = file.asset?.model
      return (
        <>
          <div className={styles.main}>
            <ModelStage
              w={w}
              file={file}
              points={points}
              activePoint={activePoint}
              onActivePoint={setActivePoint}
              onPoints={setPoints}
              onLoaded={(model, thumb) =>
                void rememberModel(amend, file, model, thumb)
              }
            />
          </div>
          <aside className={styles.side}>
            {facts && (
              <Section title="Model">
                <dl>
                  <dt>Triangles</dt>
                  <dd>{facts.triangles.toLocaleString()}</dd>
                  <dt>Vertices</dt>
                  <dd>{facts.vertices.toLocaleString()}</dd>
                  <dt title="Each one is at least one draw call">Materials</dt>
                  <dd>{facts.materials}</dd>
                  <dt title="Width × height × depth, in the model's units (metres in glTF)">
                    Size
                  </dt>
                  <dd>
                    {facts.size.map((n) => Number(n.toFixed(2))).join(" × ")}
                  </dd>
                  <dt>Animations</dt>
                  <dd>{facts.animations.length || "none"}</dd>
                </dl>
                {Math.max(...facts.size) > 100 && (
                  <p className={styles.warn}>
                    It is {Math.round(Math.max(...facts.size))} units across. It
                    may have been exported in centimetres.
                  </p>
                )}
              </Section>
            )}
            <Section title="Comments" count={points.length}>
              {points.map((point, i) => (
                <div key={point.id} className={styles.item}>
                  <span className={styles.pinNumber}>{i + 1}</span>
                  <input
                    aria-label={`Comment ${i + 1}`}
                    placeholder="What about this spot?"
                    autoFocus={!point.text && activePoint === point.id}
                    value={point.text}
                    onFocus={() => setActivePoint(point.id)}
                    onChange={(e) =>
                      setPoints(
                        points.map((p) =>
                          p.id === point.id ? { ...p, text: e.target.value } : p
                        )
                      )
                    }
                  />
                  <button
                    className={styles.remove}
                    aria-label={`Delete comment ${i + 1}`}
                    title="Delete"
                    onClick={() =>
                      setPoints(points.filter((p) => p.id !== point.id))
                    }
                  >
                    ×
                  </button>
                </div>
              ))}
              {!points.length && (
                <small>Choose Comment and click the model to pin one.</small>
              )}
            </Section>
            {panel}
          </aside>
        </>
      )
    }
    if (type === "sound")
      return (
        <SoundStage
          file={file}
          onLength={(duration) => {
            if (file.duration !== duration)
              amend((current) =>
                (current.files ?? []).some((f) => f.id === file.id)
                  ? updateFile(current, file.id, { duration })
                  : current
              )
          }}
          onLoop={(loop) =>
            change((current) => updateAsset(current, file.id, { loop }))
          }
          panel={panel}
        />
      )
    if (url === null) return unread
    if (!image)
      return (
        <div className={styles.empty} role="status">
          {image === null ? "This picture could not be read." : "Opening…"}
        </div>
      )
    return type === "sprite" ? (
      <SpriteStage
        image={image}
        file={file}
        onSheet={(sprite) =>
          change((current) => updateAsset(current, file.id, { sprite }))
        }
        panel={panel}
      />
    ) : (
      <TextureStage image={image} file={file} panel={panel} />
    )
  }

  return (
    <section className={styles.view}>
      <header className={styles.bar}>
        <button onClick={() => onOpen(null)} title="Back to all assets">
          ← Assets
        </button>
        <div className={styles.name}>
          <strong title={file.name}>{file.name}</strong>
          <small>
            {ONE[type ?? "image"]} · {formatBytes(file.size)}
            {folderPath(w, file.folder)
              ? ` · ${folderPath(w, file.folder)}`
              : ""}
            {file.disk ? " · in your project folder" : ""}
          </small>
        </div>
        {isImage && (
          <Choice
            label="What this picture is"
            value={type === "sprite" ? "sprite" : "texture"}
            onChange={(role) =>
              change((current) => updateAsset(current, file.id, { role }))
            }
            options={[
              { value: "sprite", label: "Sprite" },
              { value: "texture", label: "Texture" },
            ]}
          />
        )}
        {type !== "model" && (
          <button onClick={() => onAnnotate(file.id)}>Annotate</button>
        )}
        <Menu
          label={`${file.name} options`}
          items={[
            { label: "Place on whiteboard", onSelect: () => onPlace(file.id) },
            ...(type === "sound"
              ? []
              : [
                  {
                    label: "Add to scene",
                    onSelect: () => onAddToScene(file.id),
                  },
                ]),
            {
              label: "Download",
              onSelect: () =>
                void getBlob(file.blob).then((blob) =>
                  blob
                    ? download(file.name, blob)
                    : notify("This file's contents cannot be read right now.")
                ),
            },
          ]}
        >
          ⋯
        </Menu>
      </header>
      <div className={styles.body}>{body()}</div>
    </section>
  )
}
