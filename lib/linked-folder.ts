// A linked folder mirrors a folder on this computer (a game's Assets folder)
// in the file explorer. Nothing is copied: each file's blob key names where it
// is on disk and when it last changed, so a re-export gives it a new key and
// every preview of it reloads. Pure, so it runs under `node --test`;
// lib/disk.ts does the reading.
import type { Workspace } from "./alpha.ts"
import { fileKind, folderTree, type FileEntry, type Folder } from "./files.ts"

export type DiskFile = {
  path: string
  size: number
  mime: string
  modified: number
}

/** The most files one linked folder brings in; the workspace lists each one. */
export const MAX_LINKED = 1500

/** Folders engines and tools fill with files nobody wants to look at. */
const SKIPPED =
  /^(\..*|node_modules|library|temp|obj|logs|builds?|binaries|intermediate|saved|deriveddatacache|usersettings|__pycache__)$/i
export const skipFolder = (name: string) => SKIPPED.test(name)
/** Pictures, models, sound and video, and the files models refer to. */
export const isLinkable = (name: string) =>
  !name.startsWith(".") &&
  (["image", "model", "audio", "video"].includes(fileKind("", name)) ||
    /\.(bin|mtl)$/i.test(name))

const PREFIX = "disk:"
export const isDiskKey = (key: string) => key.startsWith(PREFIX)
export const diskKey = (
  root: string,
  file: Pick<DiskFile, "path" | "modified">
) => `${PREFIX}${root}:${file.modified}:${file.path}`
/** The place a blob key names, or undefined for a file stored in the browser. */
export function parseDiskKey(key: string) {
  if (!isDiskKey(key)) return
  const [root, modified, ...path] = key.slice(PREFIX.length).split(":")
  return { root, modified: Number(modified), path: path.join(":") }
}

/** Makes a folder in the explorer for a folder on disk. */
export function addLinkedFolder(
  w: Workspace,
  name: string
): { workspace: Workspace; id: string } {
  const base = name.trim() || "Project"
  const taken = (candidate: string) =>
    (w.folders ?? []).some(
      (f) => !f.parent && f.name.toLowerCase() === candidate.toLowerCase()
    )
  let title = base
  for (let n = 2; taken(title); n++) title = `${base} ${n}`
  const folder: Folder = { id: crypto.randomUUID(), name: title, linked: {} }
  return {
    id: folder.id,
    workspace: { ...w, folders: [...(w.folders ?? []), folder] },
  }
}

export type SyncCounts = { added: number; changed: number; missing: number }

/**
 * Brings the explorer in line with what is on disk. Files are matched by path,
 * so a changed file keeps its tickets, notes and places. One that has gone is
 * marked missing, not removed: it may only be between two exports.
 */
export function syncLinkedFolder(
  w: Workspace,
  root: string,
  found: DiskFile[]
): { workspace: Workspace; counts: SyncCounts } {
  const counts: SyncCounts = { added: 0, changed: 0, missing: 0 }
  const top = (w.folders ?? []).find((f) => f.id === root)
  if (!top?.linked) return { workspace: w, counts }
  const ignored = new Set(top.linked.ignored ?? [])
  const onDisk = new Map(
    found
      .filter((file) => !ignored.has(file.path))
      .map((file) => [file.path, file])
  )
  const files = (w.files ?? []).map((file): FileEntry => {
    if (file.disk?.root !== root) return file
    const now = onDisk.get(file.disk.path)
    onDisk.delete(file.disk.path)
    if (!now) {
      if (file.disk.missing) return file
      counts.missing++
      return { ...file, disk: { ...file.disk, missing: true } }
    }
    const key = diskKey(root, now)
    if (file.blob === key && file.size === now.size && !file.disk.missing)
      return file
    counts.changed++
    const next: FileEntry = {
      ...file,
      size: now.size,
      blob: key,
      disk: { root, path: now.path },
    }
    // Measured again the next time it is opened.
    delete next.thumb
    delete next.width
    delete next.height
    delete next.duration
    if (next.asset?.model) {
      next.asset = { ...next.asset }
      delete next.asset.model
    }
    return next
  })
  const folders = [...(w.folders ?? [])]
  const index = new Map(
    folders.map((f) => [`${f.parent ?? ""}/${f.name.toLowerCase()}`, f.id])
  )
  for (const file of onDisk.values()) {
    const parts = file.path.split("/")
    const name = parts.pop()!
    let folder = root
    for (const part of parts) {
      const key = `${folder}/${part.toLowerCase()}`
      let id = index.get(key)
      if (!id) {
        id = crypto.randomUUID()
        folders.push({ id, name: part, parent: folder })
        index.set(key, id)
      }
      folder = id
    }
    counts.added++
    files.push({
      id: crypto.randomUUID(),
      name,
      mime: file.mime || "application/octet-stream",
      size: file.size,
      blob: diskKey(root, file),
      folder,
      created: new Date(file.modified).toISOString(),
      disk: { root, path: file.path },
    })
  }
  if (!counts.added && !counts.changed && !counts.missing)
    return { workspace: w, counts }
  return { workspace: { ...w, folders, files }, counts }
}

/**
 * Takes a linked folder and everything that came from it out of the explorer.
 * A folder someone put a file of their own in stays, with the ones around it.
 */
export function unlinkFolder(w: Workspace, root: string): Workspace {
  const inside = folderTree(w, root)
  const files = (w.files ?? []).filter((file) => file.disk?.root !== root)
  const kept = new Set<string>()
  for (const file of files) {
    let id = file.folder
    while (id && inside.has(id) && !kept.has(id)) {
      kept.add(id)
      id = (w.folders ?? []).find((f) => f.id === id)?.parent
    }
  }
  return {
    ...w,
    files,
    folders: (w.folders ?? [])
      .filter((f) => !inside.has(f.id) || kept.has(f.id))
      .map((f) => {
        if (f.id !== root) return f
        const rest = { ...f }
        delete rest.linked
        return rest
      }),
  }
}

/** "3 new, 1 updated", or nothing when nothing happened. */
export function describeSync({ added, changed, missing }: SyncCounts) {
  return [
    added && `${added} new`,
    changed && `${changed} updated`,
    missing && `${missing} no longer there`,
  ]
    .filter(Boolean)
    .join(", ")
}
