"use client"

// Reads linked folders (lib/linked-folder.ts) with the File System Access API,
// which Chrome and Edge have. Access is read only. The browser remembers the
// folder but may ask again after a restart, and only lets a page ask from a
// click, so a folder can be "ask" until someone reconnects it.
import {
  isLinkable,
  MAX_LINKED,
  parseDiskKey,
  skipFolder,
  type DiskFile,
} from "./linked-folder"

type Handle = FileSystemDirectoryHandle & {
  queryPermission?: (options: { mode: "read" }) => Promise<PermissionState>
  requestPermission?: (options: { mode: "read" }) => Promise<PermissionState>
  values: () => AsyncIterable<FileSystemDirectoryHandle | FileSystemFileHandle>
}
type Picker = (options: { id: string; mode: "read" }) => Promise<Handle>
/** ready: it can be read. ask: the browser wants a click first. gone: not linked on this device. */
export type LinkState = "ready" | "ask" | "gone"

const picker = () =>
  (window as unknown as { showDirectoryPicker?: Picker }).showDirectoryPicker
export const canLinkFolders = () =>
  typeof window !== "undefined" && typeof picker() === "function"

// ---- Remembering folders ---------------------------------------------------

const DATABASE = "iterations-linked-folders"
const STORE = "folders"

function run<T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>
) {
  return new Promise<T>((resolve, reject) => {
    const opening = indexedDB.open(DATABASE, 1)
    opening.onupgradeneeded = () => opening.result.createObjectStore(STORE)
    opening.onerror = () => reject(opening.error)
    opening.onsuccess = () => {
      const db = opening.result
      const transaction = db.transaction(STORE, mode)
      const request = action(transaction.objectStore(STORE))
      transaction.oncomplete = () => {
        db.close()
        resolve(request.result)
      }
      transaction.onerror = () => {
        db.close()
        reject(transaction.error)
      }
    }
  })
}

/** Folders that can be read right now, by the id of their explorer folder. */
const connected = new Map<string, Handle>()

// Previews that came up empty try again when a folder is connected.
let version = 0
const listeners = new Set<() => void>()
export const diskVersion = () => version
export function onDiskChange(listen: () => void) {
  listeners.add(listen)
  return () => {
    listeners.delete(listen)
  }
}
function connect(root: string, handle: Handle) {
  if (connected.get(root) === handle) return
  connected.set(root, handle)
  version++
  listeners.forEach((listen) => listen())
}

/** Asks for a folder. Null when the visitor changes their mind. */
export async function pickFolder(): Promise<Handle | null> {
  const show = picker()
  if (!show)
    throw new Error(
      "This browser cannot link folders. Use Chrome or Edge, or import the files instead."
    )
  try {
    return await show({ id: "iterations-project", mode: "read" })
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError")
      return null
    throw error
  }
}

export async function rememberFolder(root: string, handle: Handle) {
  connect(root, handle)
  await run("readwrite", (store) => store.put(handle, root))
}

/** Forgets folders that are no longer in the workspace. */
export async function forgetFolders(keep: Set<string>) {
  const keys = await run("readonly", (store) => store.getAllKeys())
  for (const key of keys)
    if (typeof key === "string" && !keep.has(key)) {
      await run("readwrite", (store) => store.delete(key))
      connected.delete(key)
    }
}

/** Gets a remembered folder ready to read. `ask` may show a prompt, so only from a click. */
export async function openFolder(
  root: string,
  ask = false
): Promise<LinkState> {
  if (connected.has(root)) return "ready"
  const handle = await run<Handle | undefined>("readonly", (store) =>
    store.get(root)
  ).catch(() => undefined)
  if (!handle) return "gone"
  let state = (await handle.queryPermission?.({ mode: "read" })) ?? "granted"
  if (state !== "granted" && ask)
    state = (await handle.requestPermission?.({ mode: "read" })) ?? "granted"
  if (state !== "granted") return "ask"
  connect(root, handle)
  return "ready"
}

// ---- Reading ---------------------------------------------------------------

/** Every file worth showing in a connected folder, up to `MAX_LINKED`. */
export async function scanFolder(
  root: string
): Promise<{ files: DiskFile[]; more: boolean }> {
  const top = connected.get(root)
  if (!top) throw new Error("That folder is not connected.")
  const files: DiskFile[] = []
  let more = false
  const walk = async (folder: Handle, prefix: string): Promise<void> => {
    const folders: FileSystemDirectoryHandle[] = []
    for await (const entry of folder.values()) {
      if (entry.kind === "directory") {
        if (!skipFolder(entry.name))
          folders.push(entry as FileSystemDirectoryHandle)
        continue
      }
      if (!isLinkable(entry.name)) continue
      if (files.length >= MAX_LINKED) {
        more = true
        return
      }
      try {
        const file = await (entry as FileSystemFileHandle).getFile()
        files.push({
          path: prefix + entry.name,
          size: file.size,
          mime: file.type,
          modified: file.lastModified,
        })
      } catch {
        // Being written right now, or just deleted. The next look finds out.
      }
    }
    for (const next of folders) {
      if (more) return
      await walk(next as Handle, `${prefix}${next.name}/`)
    }
  }
  await walk(top, "")
  return { files, more }
}

/** The current contents of the file a disk key names, if it can be read. */
export async function readDisk(key: string): Promise<File | undefined> {
  const place = parseDiskKey(key)
  if (!place) return
  if ((await openFolder(place.root).catch(() => "gone")) !== "ready") return
  try {
    const parts = place.path.split("/")
    const name = parts.pop()!
    let folder: FileSystemDirectoryHandle = connected.get(place.root)!
    for (const part of parts) folder = await folder.getDirectoryHandle(part)
    return await (await folder.getFileHandle(name)).getFile()
  } catch {
    return
  }
}
