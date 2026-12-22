// The feature map: the parts of a project as nodes, each knowing the tickets it
// takes, the files it needs and the features that have to come first. From
// those it works out what is blocked, what is ready and what to build next.
// Pure, so it runs under `node --test`.
import type { Task, Workspace } from "./alpha.ts"
import { bar, taskProgress } from "./progress.ts"

export type NeedKind =
  | "image"
  | "video"
  | "document"
  | "model"
  | "animation"
  | "sprite"
  | "texture"
  | "sound"
  | "other"
export const NEED_KINDS: NeedKind[] = [
  "image",
  "video",
  "document",
  "model",
  "animation",
  "sprite",
  "texture",
  "sound",
  "other",
]
/** A file a feature cannot be finished without. It is in place once a file fills it. */
export type AssetNeed = {
  id: string
  kind: NeedKind
  name: string
  fileId?: string
}
export type Feature = {
  id: string
  name: string
  /** What it is, in a sentence or two. */
  summary?: string
  x: number
  y: number
  /** Features that have to be done before this one. */
  after: string[]
  assets: AssetNeed[]
  taskIds: string[]
  /** Called finished by hand, whatever its tickets and assets say. */
  done?: boolean
}
export type FeatureState = "idea" | "blocked" | "ready" | "building" | "done"
export const STATE_NAMES: Record<FeatureState, string> = {
  idea: "Idea",
  blocked: "Blocked",
  ready: "Ready to start",
  building: "In progress",
  done: "Done",
}
/** Size of a node on the map, and the room auto-arrange leaves around it. */
export const FEATURE_SIZE = { width: 230, height: 128 }
const GAP = { x: 110, y: 44 }

const newId = () => crypto.randomUUID()
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
const all = (w: Pick<Workspace, "features">) => w.features ?? []

// ---- Reading the map -------------------------------------------------------

type MapData = Pick<Workspace, "features" | "tasks" | "files">

export const featureTasks = (
  w: Pick<Workspace, "tasks">,
  feature: Feature
): Task[] =>
  feature.taskIds
    .map((id) => w.tasks.find((t) => t.id === id))
    .filter((t): t is Task => !!t)

/** The file that fills a need, if it is still in the explorer. */
export const needFile = (w: Pick<Workspace, "files">, need: AssetNeed) =>
  need.fileId ? (w.files ?? []).find((f) => f.id === need.fileId) : undefined

export const missingAssets = (w: Pick<Workspace, "files">, feature: Feature) =>
  feature.assets.filter((need) => !needFile(w, need))

/** The features a ticket is part of. */
export const taskFeatures = (w: Pick<Workspace, "features">, taskId: string) =>
  all(w).filter((f) => f.taskIds.includes(taskId))

/**
 * Finished: said to be, or every ticket is done and every asset is in place.
 * A feature with no tickets is only finished when someone says so.
 */
export function featureDone(w: MapData, feature: Feature) {
  if (feature.done) return true
  const tasks = featureTasks(w, feature)
  return (
    tasks.length > 0 &&
    tasks.every((t) => t.done) &&
    !missingAssets(w, feature).length
  )
}

export type FeatureStatus = {
  state: FeatureState
  /** 0 to 1: the average of its tickets' progress and its assets being there. */
  progress: number
  /** The features in the way, each a phrase: `needs "Movement"`. */
  blockers: string[]
  /**
   * Assets it still lacks: `no sound yet: Whoosh`. They keep it from being
   * done but not from being started, since a placeholder will do until then.
   */
  missing: string[]
}

export function featureStatus(w: MapData, feature: Feature): FeatureStatus {
  const tasks = featureTasks(w, feature)
  const missing = missingAssets(w, feature)
  const parts = [
    ...tasks.map(taskProgress),
    ...feature.assets.map((need) => (missing.includes(need) ? 0 : 1)),
  ]
  const progress = parts.length
    ? parts.reduce((sum, part) => sum + part, 0) / parts.length
    : 0
  if (featureDone(w, feature))
    return { state: "done", progress: 1, blockers: [], missing: [] }
  const blockers = all(w)
    .filter((f) => feature.after.includes(f.id) && !featureDone(w, f))
    .map((f) => `needs "${f.name}"`)
  const state: FeatureState = blockers.length
    ? "blocked"
    : !parts.length
      ? "idea"
      : tasks.some((t) => taskProgress(t) > 0)
        ? "building"
        : "ready"
  return {
    state,
    progress,
    blockers,
    missing: missing.map((need) =>
      need.kind === "other"
        ? `missing: ${need.name}`
        : `no ${need.kind} yet: ${need.name}`
    ),
  }
}

/** How many features have to be finished, one after another, before each one. */
function depths(features: Feature[]) {
  const byId = new Map(features.map((f) => [f.id, f]))
  const known = new Map<string, number>()
  const depth = (id: string, trail: Set<string>): number => {
    const cached = known.get(id)
    if (cached !== undefined) return cached
    const feature = byId.get(id)
    if (!feature || trail.has(id)) return -1
    const next = new Set(trail).add(id)
    const value =
      1 + Math.max(-1, ...feature.after.map((other) => depth(other, next)))
    known.set(id, value)
    return value
  }
  for (const feature of features) depth(feature.id, new Set())
  return known
}

/** The features in an order that never puts one before something it needs. */
export function buildOrder(w: Pick<Workspace, "features">) {
  const depth = depths(all(w))
  return all(w)
    .map((feature, index) => ({ feature, index }))
    .sort(
      (a, b) =>
        depth.get(a.feature.id)! - depth.get(b.feature.id)! || a.index - b.index
    )
    .map(({ feature }) => feature)
}

// ---- Changing the map ------------------------------------------------------

/** Finds a feature by name, full ID or unique ID prefix. */
export function findFeature(
  w: Pick<Workspace, "features">,
  ref: string | undefined
) {
  const key = (ref ?? "").trim()
  const named = all(w).filter((f) => same(f.name, key))
  if (named.length === 1) return named[0]
  const matches = all(w).filter((f) => key && f.id.startsWith(key))
  if (matches.length !== 1)
    throw new Error(
      "Name a feature by its name or ID. `feature list` shows them."
    )
  return matches[0]
}

const checkedName = (w: Workspace, name: string, except?: string) => {
  const value = name.trim()
  if (!value) throw new Error("A feature needs a name.")
  if (all(w).some((f) => f.id !== except && same(f.name, value)))
    throw new Error("A feature with that name already exists.")
  return value
}

export function addFeature(
  w: Workspace,
  name: string,
  options: Partial<Omit<Feature, "id" | "name">> = {}
): { workspace: Workspace; id: string } {
  // Without a place of its own it goes below everything already there.
  const bottom = all(w).length
    ? Math.max(...all(w).map((f) => f.y)) + FEATURE_SIZE.height + GAP.y
    : 60
  const feature: Feature = {
    x: 60,
    y: bottom,
    after: [],
    assets: [],
    taskIds: [],
    ...options,
    id: newId(),
    name: checkedName(w, name),
  }
  return {
    id: feature.id,
    workspace: { ...w, features: [...all(w), feature] },
  }
}

/** Changes a feature. `undefined` clears a field. */
export function updateFeature(
  w: Workspace,
  id: string,
  patch: Partial<Omit<Feature, "id">>
): Workspace {
  const feature = all(w).find((f) => f.id === id)
  if (!feature) throw new Error("Feature not found.")
  const next: Feature = { ...feature, ...patch }
  if (patch.name !== undefined) next.name = checkedName(w, patch.name, id)
  if ("done" in patch && !patch.done) delete next.done
  if ("summary" in patch && !patch.summary) delete next.summary
  return { ...w, features: all(w).map((f) => (f.id === id ? next : f)) }
}

export function deleteFeature(w: Workspace, id: string): Workspace {
  if (!all(w).some((f) => f.id === id)) throw new Error("Feature not found.")
  return {
    ...w,
    features: all(w)
      .filter((f) => f.id !== id)
      .map((f) =>
        f.after.includes(id)
          ? { ...f, after: f.after.filter((x) => x !== id) }
          : f
      ),
  }
}

/** Says a feature comes after another, or no longer does. Refuses a loop. */
export function connectFeature(
  w: Workspace,
  id: string,
  afterId: string,
  connected = true
): Workspace {
  const feature = all(w).find((f) => f.id === id)
  const before = all(w).find((f) => f.id === afterId)
  if (!feature || !before) throw new Error("Feature not found.")
  if (feature.after.includes(afterId) === connected) return w
  if (!connected)
    return updateFeature(w, id, {
      after: feature.after.filter((x) => x !== afterId),
    })
  if (id === afterId) throw new Error("A feature cannot need itself.")
  // Walk back from `before`; reaching `feature` means it already needs it.
  const queue = [afterId]
  const seen = new Set<string>()
  while (queue.length) {
    const current = queue.pop()!
    if (current === id)
      throw new Error(
        `"${before.name}" already needs "${feature.name}", so that would go in a circle.`
      )
    if (seen.has(current)) continue
    seen.add(current)
    queue.push(...(all(w).find((f) => f.id === current)?.after ?? []))
  }
  return updateFeature(w, id, { after: [...feature.after, afterId] })
}

export function addNeed(
  w: Workspace,
  id: string,
  kind: NeedKind,
  name: string,
  fileId?: string
): Workspace {
  const feature = all(w).find((f) => f.id === id)
  if (!feature) throw new Error("Feature not found.")
  const value = name.trim()
  if (!value) throw new Error("Say which asset it needs.")
  return updateFeature(w, id, {
    assets: [
      ...feature.assets,
      { id: newId(), kind, name: value, ...(fileId ? { fileId } : {}) },
    ],
  })
}

/** Fills a need with a file, empties it, renames it or (with null) removes it. */
export function updateNeed(
  w: Workspace,
  id: string,
  needId: string,
  patch: Partial<Omit<AssetNeed, "id">> | null
): Workspace {
  const feature = all(w).find((f) => f.id === id)
  if (!feature?.assets.some((need) => need.id === needId))
    throw new Error("That file is not on the feature's list.")
  return updateFeature(w, id, {
    assets: feature.assets.flatMap((need) => {
      if (need.id !== needId) return [need]
      if (!patch) return []
      const next = { ...need, ...patch }
      if (!next.fileId) delete next.fileId
      return [next]
    }),
  })
}

/** Ties a ticket to a feature, or unties it. */
export function linkFeatureTask(
  w: Workspace,
  id: string,
  taskId: string,
  linked = true
): Workspace {
  const feature = all(w).find((f) => f.id === id)
  if (!feature) throw new Error("Feature not found.")
  if (linked && !w.tasks.some((t) => t.id === taskId))
    throw new Error("Task not found.")
  if (feature.taskIds.includes(taskId) === linked) return w
  return updateFeature(w, id, {
    taskIds: linked
      ? [...feature.taskIds, taskId]
      : feature.taskIds.filter((x) => x !== taskId),
  })
}

/**
 * Lays the map out left to right: what comes first on the left, and each
 * feature near the ones it needs so fewer lines cross.
 */
export function arrangeFeatures(w: Workspace): Workspace {
  const depth = depths(all(w))
  const columns: Feature[][] = []
  for (const feature of all(w))
    (columns[depth.get(feature.id)!] ??= []).push(feature)
  const row = new Map<string, number>()
  columns.forEach((column, i) => {
    const wanted = (f: Feature) => {
      const rows = f.after
        .map((id) => row.get(id))
        .filter((r) => r !== undefined)
      return rows.length
        ? rows.reduce((a, b) => a + b, 0) / rows.length
        : Infinity
    }
    if (i)
      columns[i] = column
        .map((f, index) => ({ f, index, at: wanted(f) }))
        .sort((a, b) => a.at - b.at || a.index - b.index)
        .map(({ f }) => f)
    columns[i].forEach((f, index) => row.set(f.id, index))
  })
  return {
    ...w,
    features: all(w).map((f) => ({
      ...f,
      x: 60 + depth.get(f.id)! * (FEATURE_SIZE.width + GAP.x),
      y: 60 + row.get(f.id)! * (FEATURE_SIZE.height + GAP.y),
    })),
  }
}

/** The map as text, in build order, with what is in each feature's way. */
export function featuresText(w: MapData) {
  return (
    buildOrder(w)
      .map((feature) => {
        const { state, progress, blockers, missing } = featureStatus(w, feature)
        const percent = Math.round(progress * 100)
        return [
          `${feature.id.slice(0, 8)}  ${bar(percent, 10)} ${String(percent).padStart(3)}%  ${feature.name}  (${STATE_NAMES[state].toLowerCase()})`,
          ...[...blockers, ...missing].map((reason) => `          ${reason}`),
        ].join("\n")
      })
      .join("\n") ||
    'No features yet. Try feature new "Home page", or project new "My project".'
  )
}

/** Saved features with anything malformed left out. */
export function normalizeFeatures(saved: unknown): Feature[] {
  if (!Array.isArray(saved)) return []
  const strings = (value: unknown) =>
    Array.isArray(value) ? value.filter((x) => typeof x === "string") : []
  const features = saved
    .filter((f) => typeof f?.id === "string" && typeof f?.name === "string")
    .map(
      (f): Feature => ({
        ...f,
        x: Number.isFinite(f.x) ? f.x : 60,
        y: Number.isFinite(f.y) ? f.y : 60,
        after: strings(f.after),
        taskIds: strings(f.taskIds),
        assets: Array.isArray(f.assets)
          ? f.assets.filter(
              (need: AssetNeed) =>
                typeof need?.id === "string" &&
                typeof need?.name === "string" &&
                NEED_KINDS.includes(need?.kind)
            )
          : [],
      })
    )
  const ids = new Set(features.map((f) => f.id))
  return features.map((f) => ({
    ...f,
    after: f.after.filter((id) => ids.has(id)),
  }))
}
