"use client"

// The browser's side of shared workspaces: requests to app/api/workspaces, and
// the copy kept on this device (IndexedDB) for working offline.
import {
  WireError,
  type Kept,
  type Pulled,
  type Role,
  type Shelf,
  type Wire,
} from "./shared-room"

export type SharedWorkspace = {
  id: string
  name: string
  role: Role
  members: number
}
export type Member = { id: number; username: string; role: Role; you: boolean }

export const sharedHref = (id: string) => `/alpha?w=${id}`

/** Calls the API; throws a WireError with a message to show when it refuses. */
export async function ask<T>(
  path: string,
  method = "GET",
  body?: unknown
): Promise<T> {
  const binary = body instanceof Uint8Array
  const res = await fetch(`/api/workspaces${path}`, {
    method,
    credentials: "include",
    cache: "no-store",
    ...(body === undefined
      ? {}
      : {
          headers: {
            "Content-Type": binary ? "application/octet-stream" : "application/json",
          },
          body: binary ? (body as Uint8Array<ArrayBuffer>) : JSON.stringify(body),
        }),
  })
  const answer = await res.json().catch(() => null)
  if (!res.ok)
    throw new WireError(
      res.status,
      typeof answer?.message === "string"
        ? answer.message
        : "Something went wrong. Please try again."
    )
  return answer as T
}

export const wire = (id: string): Wire => ({
  async pull(after) {
    const got = await ask<
      Omit<Pulled, "updates"> & { updates: { seq: number; data: string }[] }
    >(`/${id}?after=${after}`)
    return {
      ...got,
      updates: got.updates.map((u) => ({
        seq: u.seq,
        data: fromBase64(u.data),
      })),
    }
  },
  push: (update) => ask(`/${id}`, "POST", update),
})

// ---- The copy on this device -------------------------------------------------

const COPIES = "copies"
const UNSENT = "unsent"
type Copy = Kept & { blobs: string[] }

let opening: Promise<IDBDatabase> | null = null
function database() {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("iterations-shared", 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore(COPIES)
      request.result.createObjectStore(UNSENT)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  opening.catch(() => {
    opening = null
  })
  return opening
}
async function run<T>(
  store: string,
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>
) {
  const db = await database()
  return new Promise<T>((resolve, reject) => {
    const transaction = db.transaction(store, mode)
    const request = action(transaction.objectStore(store))
    transaction.oncomplete = () => resolve(request.result)
    transaction.onerror = () => reject(transaction.error)
    transaction.onabort = () => reject(transaction.error)
  })
}

// A page that is closing gets no time to write to IndexedDB. localStorage is
// written on the spot, so an unsent change goes there first, until IndexedDB
// has it.
const HASTY = "iterations:shared-unsent:"
const HASTY_MAX = 500_000
function hasty(prefix: string) {
  const found: { id: string; update: Uint8Array }[] = []
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const name = localStorage.key(i)!
      if (name.startsWith(HASTY + prefix))
        found.push({
          id: name.slice(HASTY.length + prefix.length),
          update: fromBase64(localStorage.getItem(name)!),
        })
    }
  } catch {
    // Blocked storage held nothing either.
  }
  return found
}
function dropHasty(name: string) {
  try {
    localStorage.removeItem(HASTY + name)
  } catch {
    // Sending it twice is harmless.
  }
}
export const fromBase64 = (text: string) =>
  Uint8Array.from(atob(text), (c) => c.charCodeAt(0))
export function toBase64(bytes: Uint8Array) {
  let text = ""
  for (let i = 0; i < bytes.length; i += 8192)
    text += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(text)
}

/**
 * This device's copy of a workspace, for one account: someone else signing in
 * on the same browser must not get to see it, or send its changes.
 */
export function shelf(account: number, id: string, blobs: () => Set<string>): Shelf {
  const key = `${account}:${id}`
  const mine = IDBKeyRange.bound(`${key}:`, `${key}:\uffff`)
  return {
    async load() {
      const [kept, keys, updates] = await Promise.all([
        run<Copy | undefined>(COPIES, "readonly", (s) => s.get(key)),
        run(UNSENT, "readonly", (s) => s.getAllKeys(mine)),
        run<Uint8Array[]>(UNSENT, "readonly", (s) => s.getAll(mine)),
      ])
      const unsent = keys.slice(0, updates.length).map((k, i) => ({
        id: String(k).slice(key.length + 1),
        update: updates[i],
      }))
      // The last ones, from a page that closed in the middle of it.
      const late = hasty(`${key}:`).filter((h) => !unsent.some((u) => u.id === h.id))
      return { kept, unsent: [...unsent, ...late] }
    },
    async save(kept) {
      await run(COPIES, "readwrite", (s) =>
        s.put({ ...kept, blobs: [...blobs()] } satisfies Copy, key)
      )
    },
    async hold(unsent, update) {
      const name = `${key}:${unsent}`
      if (update.length < HASTY_MAX)
        try {
          localStorage.setItem(HASTY + name, toBase64(update))
        } catch {
          // No room: IndexedDB will do in all but the last moment.
        }
      await run(UNSENT, "readwrite", (s) => s.put(update, name))
      dropHasty(name)
    },
    async release(unsent) {
      dropHasty(`${key}:${unsent}`)
      await run(UNSENT, "readwrite", (s) => s.delete(`${key}:${unsent}`))
    },
    async clear() {
      for (const { id: unsent } of hasty(`${key}:`)) dropHasty(`${key}:${unsent}`)
      await run(UNSENT, "readwrite", (s) => s.delete(mine))
      await run(COPIES, "readwrite", (s) => s.delete(key))
    },
  }
}

/** File contents on this device that a shared workspace still refers to. */
export async function sharedBlobs() {
  const copies = await run<Copy[]>(COPIES, "readonly", (s) => s.getAll())
  return copies.flatMap((copy) => copy.blobs)
}

// ---- Who this browser was last signed in as, to open a copy while offline ----

const ACCOUNT = "iterations:shared-account"
export function lastAccount() {
  try {
    const id = Number(localStorage.getItem(ACCOUNT))
    return Number.isSafeInteger(id) && id > 0 ? id : null
  } catch {
    return null
  }
}
export function rememberAccount(id: number | null) {
  try {
    if (id === null) localStorage.removeItem(ACCOUNT)
    else localStorage.setItem(ACCOUNT, String(id))
  } catch {
    // Then a workspace only opens with a connection.
  }
}

// ---- Joining -----------------------------------------------------------------

const NEXT = "iterations:after-sign-in"
/** Where to go once signed in: back to the invite, or the workspace. */
export function afterSignIn() {
  try {
    const next = sessionStorage.getItem(NEXT)
    sessionStorage.removeItem(NEXT)
    if (next && /^\/(join\/[\w-]+|alpha\?w=[\w-]+)$/.test(next)) return next
  } catch {
    // The workspace, then.
  }
  return "/alpha"
}
export function comeBackTo(path: string) {
  try {
    sessionStorage.setItem(NEXT, path)
  } catch {
    // They can open the link again.
  }
}
