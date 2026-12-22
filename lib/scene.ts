// The scene builder's data: a level blocked out from simple shapes, the
// workspace's own models and pictures, and named markers. One unit is a metre.
// Everything stands on its base, so y = 0 is the floor. Pure, so it runs under
// `node --test`; components/alpha/SceneView.tsx draws it.
import type { Workspace } from "./alpha.ts"
import type { Vec3 } from "./assets.ts"
import { fileKind, type FileEntry } from "./files.ts"

export type SceneShape =
  | "box"
  | "ramp"
  | "cylinder"
  | "sphere"
  | "floor"
  | "marker"
  | "model"
  | "picture"
/** The shapes that need no file. */
export const BASIC_SHAPES: SceneShape[] = [
  "box",
  "ramp",
  "cylinder",
  "sphere",
  "floor",
  "marker",
]
export const SHAPE_NAMES: Record<SceneShape, string> = {
  box: "Box",
  ramp: "Ramp",
  cylinder: "Cylinder",
  sphere: "Sphere",
  floor: "Floor",
  marker: "Marker",
  model: "Model",
  picture: "Picture",
}
const START_SCALE: Record<SceneShape, Vec3> = {
  box: [2, 2, 2],
  ramp: [2, 1, 3],
  cylinder: [1, 3, 1],
  sphere: [1, 1, 1],
  floor: [12, 1, 12],
  marker: [1, 1, 1],
  model: [1, 1, 1],
  picture: [2, 2, 1],
}
const START_COLOR: Partial<Record<SceneShape, string>> = {
  box: "#8d99ae",
  ramp: "#a3b18a",
  cylinder: "#b08968",
  sphere: "#9a8c98",
  floor: "#4a4e69",
  marker: "#f59e0b",
}

export type SceneObject = {
  id: string
  name: string
  shape: SceneShape
  /** The model or picture shown. */
  fileId?: string
  position: Vec3
  /** Degrees around x, y and z. */
  rotation: Vec3
  scale: Vec3
  color?: string
}
export type Scene = {
  id: string
  name: string
  objects: SceneObject[]
  /** Distance positions snap to, in metres; 0 is off. */
  snap: number
  /** The figure that shows how big things are next to the player. */
  player: { height: number; position: Vec3; shown: boolean }
}

const newId = () => crypto.randomUUID()
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
const all = (w: Pick<Workspace, "scenes">) => w.scenes ?? []
const round = (value: number) => Math.round(value * 1000) / 1000 || 0

/** Rounds a position to the grid. */
export const snapTo = (value: number, step: number) =>
  round(step > 0 ? Math.round(value / step) * step : value)

export function findScene(
  w: Pick<Workspace, "scenes">,
  ref: string | undefined
) {
  const key = (ref ?? "").trim()
  const named = all(w).filter((s) => same(s.name, key))
  if (named.length === 1) return named[0]
  const matches = all(w).filter((s) => key && s.id.startsWith(key))
  if (matches.length !== 1)
    throw new Error("Name a scene by its name or ID. `scene list` shows them.")
  return matches[0]
}

export function addScene(
  w: Workspace,
  name: string
): { workspace: Workspace; id: string } {
  const value = name.trim()
  if (!value) throw new Error("A scene needs a name.")
  if (all(w).some((s) => same(s.name, value)))
    throw new Error("A scene with that name already exists.")
  const scene: Scene = {
    id: newId(),
    name: value,
    objects: [],
    snap: 0.5,
    player: { height: 1.8, position: [0, 0, 0], shown: true },
  }
  return { id: scene.id, workspace: { ...w, scenes: [...all(w), scene] } }
}

export function updateScene(
  w: Workspace,
  id: string,
  patch: Partial<Omit<Scene, "id">>
): Workspace {
  const scene = all(w).find((s) => s.id === id)
  if (!scene) throw new Error("Scene not found.")
  const next = { ...scene, ...patch }
  if (patch.name !== undefined) {
    next.name = patch.name.trim()
    if (!next.name) throw new Error("A scene needs a name.")
    if (all(w).some((s) => s.id !== id && same(s.name, next.name)))
      throw new Error("A scene with that name already exists.")
  }
  return { ...w, scenes: all(w).map((s) => (s.id === id ? next : s)) }
}

export const deleteScene = (w: Workspace, id: string): Workspace => ({
  ...w,
  scenes: all(w).filter((s) => s.id !== id),
})

/** "Box", "Box 2", "Box 3": a name nothing else in the scene has. */
function freeName(scene: Scene, base: string) {
  const taken = (name: string) => scene.objects.some((o) => same(o.name, name))
  if (!taken(base)) return base
  const stem = base.replace(/ \d+$/, "")
  for (let n = 2; ; n++) if (!taken(`${stem} ${n}`)) return `${stem} ${n}`
}

/** Puts a shape, or a file's model or picture, into a scene. */
export function addSceneObject(
  w: Workspace,
  sceneId: string,
  what: SceneShape | FileEntry,
  options: Partial<Omit<SceneObject, "id" | "shape" | "fileId">> = {}
): { workspace: Workspace; id: string } {
  const scene = all(w).find((s) => s.id === sceneId)
  if (!scene) throw new Error("Scene not found.")
  const file = typeof what === "string" ? undefined : what
  let shape: SceneShape
  if (typeof what === "string") shape = what
  else {
    const kind = fileKind(what.mime, what.name)
    if (kind !== "model" && kind !== "image")
      throw new Error("Only models and pictures can go in a scene.")
    shape = kind === "model" ? "model" : "picture"
  }
  const scale: Vec3 = [...START_SCALE[shape]]
  // A picture keeps its proportions.
  if (shape === "picture" && file?.width && file.height)
    scale[0] = round((scale[1] * file.width) / file.height)
  const object: SceneObject = {
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    scale,
    ...(START_COLOR[shape] ? { color: START_COLOR[shape] } : {}),
    ...options,
    id: newId(),
    shape,
    name: freeName(
      scene,
      options.name?.trim() ||
        (file ? file.name.replace(/\.[^.]+$/, "") : SHAPE_NAMES[shape])
    ),
    ...(file ? { fileId: file.id } : {}),
  }
  return {
    id: object.id,
    workspace: updateScene(w, sceneId, { objects: [...scene.objects, object] }),
  }
}

export function updateSceneObject(
  w: Workspace,
  sceneId: string,
  objectId: string,
  patch: Partial<Omit<SceneObject, "id" | "shape">>
): Workspace {
  const scene = all(w).find((s) => s.id === sceneId)
  if (!scene?.objects.some((o) => o.id === objectId))
    throw new Error("That object is not in the scene.")
  const tidy = (v: Vec3) =>
    v.map((n) => round(Number.isFinite(n) ? n : 0)) as Vec3
  return updateScene(w, sceneId, {
    objects: scene.objects.map((o) => {
      if (o.id !== objectId) return o
      const next = { ...o, ...patch }
      next.position = tidy(next.position)
      next.rotation = tidy(next.rotation)
      // A side of nothing can never be picked or scaled back up.
      next.scale = tidy(next.scale).map((n) => n || 0.01) as Vec3
      return next
    }),
  })
}

export function duplicateSceneObject(
  w: Workspace,
  sceneId: string,
  objectId: string
): { workspace: Workspace; id: string } {
  const scene = all(w).find((s) => s.id === sceneId)
  const object = scene?.objects.find((o) => o.id === objectId)
  if (!scene || !object) throw new Error("That object is not in the scene.")
  const copy: SceneObject = {
    ...structuredClone(object),
    id: newId(),
    name: freeName(scene, object.name),
  }
  // Beside the original, far enough to see it is a second one.
  const width = object.shape === "model" ? 1 : Math.abs(object.scale[0])
  copy.position[0] = round(copy.position[0] + Math.max(scene.snap, width))
  return {
    id: copy.id,
    workspace: updateScene(w, sceneId, { objects: [...scene.objects, copy] }),
  }
}

export function deleteSceneObject(
  w: Workspace,
  sceneId: string,
  objectId: string
) {
  const scene = all(w).find((s) => s.id === sceneId)
  if (!scene) throw new Error("Scene not found.")
  return updateScene(w, sceneId, {
    objects: scene.objects.filter((o) => o.id !== objectId),
  })
}

/** The scene as data a game script can read: names, files and transforms. */
export function sceneJson(w: Pick<Workspace, "files">, scene: Scene) {
  return JSON.stringify(
    {
      name: scene.name,
      units: "metres",
      up: "y",
      rotation: "degrees",
      objects: scene.objects.map((o) => ({
        name: o.name,
        shape: o.shape,
        ...(o.fileId
          ? {
              file:
                (w.files ?? []).find((f) => f.id === o.fileId)?.name ?? null,
            }
          : {}),
        position: o.position,
        rotation: o.rotation,
        scale: o.scale,
        ...(o.color ? { color: o.color } : {}),
      })),
    },
    null,
    2
  )
}

export function scenesText(w: Pick<Workspace, "scenes">) {
  return (
    all(w)
      .map(
        (s) =>
          `${s.id.slice(0, 8)}  ${s.name}  ${s.objects.length} object${s.objects.length === 1 ? "" : "s"}`
      )
      .join("\n") || 'No scenes yet. Try scene new "Level 1".'
  )
}

const isVec = (value: unknown): value is Vec3 =>
  Array.isArray(value) && value.length === 3 && value.every(Number.isFinite)

/** Saved scenes with anything malformed left out. */
export function normalizeScenes(saved: unknown): Scene[] {
  if (!Array.isArray(saved)) return []
  return saved
    .filter((s) => typeof s?.id === "string" && typeof s?.name === "string")
    .map((s) => ({
      id: s.id,
      name: s.name,
      snap: Number.isFinite(s.snap) ? s.snap : 0.5,
      player: {
        height: Number(s.player?.height) || 1.8,
        position: isVec(s.player?.position) ? s.player.position : [0, 0, 0],
        shown: s.player?.shown !== false,
      },
      objects: Array.isArray(s.objects)
        ? s.objects.filter(
            (o: SceneObject) =>
              typeof o?.id === "string" &&
              typeof o?.name === "string" &&
              Object.hasOwn(SHAPE_NAMES, o?.shape) &&
              isVec(o.position) &&
              isVec(o.rotation) &&
              isVec(o.scale)
          )
        : [],
    }))
}
