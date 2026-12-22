// A workspace several people edit at once, as a Yjs document. The rest of the
// app keeps working on plain Workspace objects: `apply` writes only what
// differs between two of them, item by item and field by field, and `read`
// gives back the merged result. Two people changing different things both keep
// their change; on the same field the last one to arrive wins.
// Pure, so it runs under `node --test`.
import * as Y from "yjs"
import type { Commit, Workspace } from "./alpha.ts"

/** How a field is stored. Anything not listed is a single value. */
type Kind =
  /** Things with an `id`, merged one by one. */
  | { type: "items"; fields: Fields; optional?: boolean }
  /** Texts in order; `unique` drops repeats two people added at once. */
  | { type: "list"; unique?: boolean; optional?: boolean; columns?: boolean }
  /** Values by key. */
  | { type: "record"; optional?: boolean; columns?: boolean }
  /** An object whose fields have kinds of their own. */
  | { type: "object"; fields: Fields; optional?: boolean }
  /** The name of a column, stored as the column's id so renames carry over. */
  | { type: "column" }
type Fields = Record<string, Kind>
type Item = Record<string, unknown> & { id: string }
type Values = Record<string, unknown>

const items = (fields: Fields = {}, optional = false): Kind => ({
  type: "items",
  fields,
  optional,
})
const texts: Kind = { type: "list" }
const maybeTexts: Kind = { type: "list", optional: true }
const ids: Kind = { type: "list", unique: true }
const maybeIds: Kind = { type: "list", unique: true, optional: true }
const column: Kind = { type: "column" }

/** What is shared. Everything else in a workspace is personal (PERSONAL). */
const ROOT: Fields = {
  labels: items(),
  tasks: items({
    column,
    labels: ids,
    comments: texts,
    commentInfo: { type: "record", optional: true },
    checklist: items({}, true),
  }),
  strokes: items({ column, comments: maybeTexts }),
  groups: items(),
  objects: items({ column, comments: maybeTexts }),
  features: items({ after: ids, assets: items(), taskIds: ids }),
  scenes: items({ objects: items() }),
  tables: items({
    columns: items(),
    rows: items({ cells: { type: "record" } }),
  }),
  nodes: items({ columns: { type: "list", unique: true, columns: true } }),
  columnColors: { type: "record", columns: true },
  doneColumns: { type: "record", columns: true },
  commits: items(),
  proposals: items(),
  merged: ids,
  folders: items(),
  files: items({
    taskIds: maybeIds,
    annotation: {
      type: "object",
      optional: true,
      fields: {
        shapes: items({}, true),
        pins: items({}, true),
        marks: items({}, true),
        edits: items({}, true),
        notes: maybeTexts,
      },
    },
  }),
  sounds: items({ fileIds: ids }),
}
/** Settings that stay each person's own in a shared workspace. */
export const PERSONAL = [
  "accent",
  "theme",
  "scanlines",
  "confetti",
  "palette",
  "penWidth",
  "penColor",
] as const
export type Personal = Pick<Workspace, (typeof PERSONAL)[number]>
export const personal = (w: Personal): Personal =>
  Object.fromEntries(PERSONAL.map((key) => [key, w[key]])) as Personal

/** Origins of changes. Only LOCAL ones can be undone here. */
export const LOCAL = "local"
export const QUIET = "quiet"
export const REMOTE = "remote"

const ORDER = "$order"
/** Collections whose items name a column. */
const NAMES_COLUMNS = [
  "tasks",
  "strokes",
  "objects",
  "nodes",
  "columnColors",
  "doneColumns",
]
const FALLBACK_COLUMN = "Backlog"
const UNDO_STEPS = 100

const same = (a: unknown, b: unknown) =>
  a === b || JSON.stringify(a) === JSON.stringify(b)
const plain = (value: unknown) => JSON.parse(JSON.stringify(value)) as unknown
const isItem = (value: unknown): value is Item =>
  typeof (value as Item | null)?.id === "string"
const byId = (list: unknown) =>
  new Map((Array.isArray(list) ? list : []).filter(isItem).map((i) => [i.id, i]))
const orderOf = (item: Y.Map<unknown>) => Number(item.get(ORDER) ?? 0)

export class SharedDoc {
  readonly doc = new Y.Doc()
  /**
   * Text files several people type in at once, by the key of their contents
   * (`FileEntry.blob`). They have an undo history of their own, in the editor.
   */
  readonly sources = this.doc.getMap<Y.Text>("sources")
  /** Keys of the other files' contents that are in cloud storage, with their size. */
  readonly stored = this.doc.getMap<number>("stored")
  private readonly undoer: Y.UndoManager
  private readonly columns: Y.Map<unknown>
  private readonly texts: Y.Map<unknown>
  /** Items as last read, and the ids in each collection that changed since. */
  private readonly cache = new Map<string, Map<string, Item>>()
  private readonly lists = new Map<string, unknown>()
  private readonly changed = new Map<string, Set<string> | "all">()

  constructor() {
    this.columns = this.doc.getMap("columns")
    this.texts = this.doc.getMap("texts")
    const roots: (Y.Map<unknown> | Y.Array<unknown>)[] = [
      this.columns,
      this.texts,
    ]
    for (const [name, kind] of Object.entries(ROOT)) {
      this.changed.set(name, "all")
      const root =
        kind.type === "list"
          ? this.doc.getArray<unknown>(name)
          : this.doc.getMap<unknown>(name)
      roots.push(root)
      root.observeDeep((events) => {
        for (const event of events as Y.YMapEvent<unknown>[])
          if (event.path.length) this.mark(name, String(event.path[0]))
          else if (kind.type === "items")
            for (const id of event.keysChanged) this.mark(name, id)
          else this.changed.set(name, "all")
      })
    }
    this.columns.observeDeep(() => {
      for (const name of NAMES_COLUMNS) this.changed.set(name, "all")
    })
    this.undoer = new Y.UndoManager(roots, {
      trackedOrigins: new Set([LOCAL]),
      captureTimeout: 600,
    })
  }

  private mark(name: string, id: string) {
    const set = this.changed.get(name)
    if (set === "all") return
    if (set) set.add(id)
    else this.changed.set(name, new Set([id]))
  }

  // ---- Columns: known by name in the app, by id in the document ------------

  /** Columns in order. Two with one name (added at once) are the same column. */
  private columnList() {
    const seen = new Set<string>()
    return [...this.columns]
      .map(([id, value]) => {
        const item = value as Y.Map<unknown>
        return { id, name: String(item.get("name") ?? ""), order: orderOf(item) }
      })
      .sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1))
      .filter((c) => c.name && !seen.has(c.name) && !!seen.add(c.name))
  }
  private columnId(name: string) {
    const found = this.columnList().find((c) => c.name === name)
    if (found) return found.id
    const id = crypto.randomUUID()
    const last = Math.max(0, ...this.columnList().map((c) => c.order))
    this.columns.set(id, new Y.Map<unknown>([["name", name], [ORDER, last + 1]]))
    return id
  }
  private columnName(id: unknown) {
    const item = this.columns.get(String(id)) as Y.Map<unknown> | undefined
    return item && String(item.get("name") ?? "")
  }
  private writeColumns(before: string[], after: string[]) {
    const gone = before.filter((name) => !after.includes(name))
    const added = after.filter((name) => !before.includes(name))
    const named = (name: string) =>
      [...this.columns].filter(([id]) => this.columnName(id) === name)
    // One name replaced in its place is a rename: tickets stay in the column,
    // also those someone else is adding to it right now.
    if (
      gone.length === 1 &&
      added.length === 1 &&
      before.indexOf(gone[0]) === after.indexOf(added[0]) &&
      named(gone[0]).length
    ) {
      for (const [, item] of named(gone[0]))
        (item as Y.Map<unknown>).set("name", added[0])
    } else {
      for (const name of gone)
        for (const [id] of named(name)) this.columns.delete(id)
      for (const name of added) this.columnId(name)
    }
    this.arrange(this.columns, after.map((name) => this.columnId(name)))
  }

  // ---- Writing --------------------------------------------------------------

  /** Writes what changed from one workspace to the next. */
  apply(before: Workspace, after: Workspace, origin: string = LOCAL) {
    this.doc.transact(() => {
      if (!same(before.columns, after.columns))
        this.writeColumns(before.columns, after.columns)
      if (before.notes !== after.notes) this.texts.set("notes", after.notes)
      for (const [name, kind] of Object.entries(ROOT)) {
        const a = before[name as keyof Workspace]
        const b = after[name as keyof Workspace]
        if (a !== b) this.writeInto(this.root(name), kind, a, b)
      }
    }, origin)
    const extra = this.undoer.undoStack.length - UNDO_STEPS
    if (extra > 0) this.undoer.undoStack.splice(0, extra)
  }

  /** Starts sharing a text file's contents. Does nothing when they already are. */
  shareSource(key: string, text: string) {
    if (this.sources.has(key)) return
    this.doc.transact(
      () => this.sources.set(key, new Y.Text(text.replace(/\r\n?/g, "\n"))),
      QUIET
    )
  }
  /** Replaces the part of a shared text that differs from `text`. */
  writeSource(key: string, text: string) {
    const shared = this.sources.get(key)
    if (!shared) return this.shareSource(key, text)
    const now = shared.toString()
    const next = text.replace(/\r\n?/g, "\n")
    if (now === next) return
    const most = Math.min(now.length, next.length)
    let start = 0
    while (start < most && now[start] === next[start]) start++
    let end = 0
    while (
      end < most - start &&
      now[now.length - 1 - end] === next[next.length - 1 - end]
    )
      end++
    this.doc.transact(() => {
      if (now.length - end > start) shared.delete(start, now.length - end - start)
      if (next.length - end > start)
        shared.insert(start, next.slice(start, next.length - end))
    }, QUIET)
  }

  private root(name: string) {
    return ROOT[name].type === "list"
      ? this.doc.getArray<unknown>(name)
      : this.doc.getMap<unknown>(name)
  }

  private writeInto(
    target: Y.Map<unknown> | Y.Array<unknown>,
    kind: Kind,
    before: unknown,
    after: unknown
  ) {
    if (kind.type === "list")
      return this.writeList(
        target as Y.Array<unknown>,
        this.listIn(kind, before, false),
        this.listIn(kind, after)
      )
    const map = target as Y.Map<unknown>
    if (kind.type === "object")
      return this.writeFields(
        map,
        kind.fields,
        (before ?? {}) as Values,
        (after ?? {}) as Values
      )
    if (kind.type === "record") {
      const a = (before ?? {}) as Values
      const b = (after ?? {}) as Values
      for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
        if (same(a[key], b[key])) continue
        // A column that is gone took its color with it.
        if (
          kind.columns &&
          b[key] === undefined &&
          !this.columnList().some((c) => c.name === key)
        )
          continue
        this.writeValue(map, kind.columns ? this.columnId(key) : key, b[key])
      }
      return
    }
    if (kind.type !== "items") return
    const old = byId(before)
    const next = byId(after)
    for (const id of old.keys()) if (!next.has(id)) map.delete(id)
    let arranged = old.size === next.size
    let place = 0
    const was = [...old.keys()]
    for (const [id, item] of next) {
      if (was[place++] !== id) arranged = false
      const had = old.get(id)
      if (had === item) continue
      const stored = map.get(id) as Y.Map<unknown> | undefined
      // Someone else deleted it a moment ago: an edit does not bring it back.
      if (had && !stored) continue
      if (stored) this.writeFields(stored, kind.fields, had ?? this.values(stored, kind.fields), item)
      else map.set(id, this.build(kind.fields, item))
    }
    if (!arranged) this.arrange(map, [...next.keys()])
  }

  private writeFields(
    map: Y.Map<unknown>,
    fields: Fields,
    before: Values,
    after: Values
  ) {
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
      if (key === "id" || before[key] === after[key]) continue
      const kind = fields[key]
      if (!kind) this.writeValue(map, key, after[key])
      else if (kind.type === "column")
        this.writeValue(
          map,
          key,
          after[key] === undefined ? undefined : this.columnId(String(after[key]))
        )
      else {
        const stored = map.get(key)
        if (stored instanceof Y.AbstractType)
          this.writeInto(
            stored as Y.Map<unknown> | Y.Array<unknown>,
            kind,
            before[key],
            after[key]
          )
        else map.set(key, this.fill(kind, after[key]))
      }
    }
  }
  private writeValue(map: Y.Map<unknown>, key: string, value: unknown) {
    if (same(map.get(key), value)) return
    if (value === undefined) map.delete(key)
    else map.set(key, plain(value))
  }

  /** A list as it is stored. `make` adds columns that are not there yet. */
  private listIn(kind: Kind, value: unknown, make = true): unknown[] {
    const list = Array.isArray(value) ? value : []
    if (kind.type !== "list" || !kind.columns) return list
    if (make) return list.map((name) => this.columnId(String(name)))
    const columns = this.columnList()
    return list.flatMap((name) => columns.find((c) => c.name === name)?.id ?? [])
  }
  private writeList(list: Y.Array<unknown>, before: unknown[], after: unknown[]) {
    const now = list.toArray()
    if (same(now, after)) return
    if (same(now, before)) {
      let start = 0
      while (start < now.length && start < after.length && same(now[start], after[start]))
        start++
      let end = 0
      while (
        end < now.length - start &&
        end < after.length - start &&
        same(now[now.length - 1 - end], after[after.length - 1 - end])
      )
        end++
      if (now.length - end > start) list.delete(start, now.length - end - start)
      if (after.length - end > start)
        list.insert(start, after.slice(start, after.length - end).map(plain))
      return
    }
    // Not quite what the edit started from: take out and add only its own.
    const gone = before.filter((v) => !after.some((other) => same(v, other)))
    const added = after.filter((v) => !before.some((other) => same(v, other)))
    for (let i = now.length - 1; i >= 0; i--)
      if (gone.some((v) => same(v, now[i]))) list.delete(i, 1)
    if (added.length) list.push(added.map(plain))
  }

  /** A new item. Its lists exist from the start, so nobody has to create them. */
  private build(fields: Fields, value: Values) {
    const map = new Y.Map<unknown>()
    for (const [key, field] of Object.entries(value)) {
      const kind = fields[key]
      if (key === "id" || field === undefined) continue
      if (!kind) map.set(key, plain(field))
      else if (kind.type === "column") map.set(key, this.columnId(String(field)))
    }
    for (const [key, kind] of Object.entries(fields))
      if (kind.type !== "column") map.set(key, this.fill(kind, value[key]))
    return map
  }
  private fill(kind: Kind, value: unknown): Y.Map<unknown> | Y.Array<unknown> {
    if (kind.type === "list") {
      const list = new Y.Array<unknown>()
      list.insert(0, this.listIn(kind, value).map(plain))
      return list
    }
    if (kind.type === "object")
      return this.build(kind.fields, (value ?? {}) as Values)
    const map = new Y.Map<unknown>()
    if (kind.type === "record")
      for (const [key, v] of Object.entries((value ?? {}) as Values))
        map.set(kind.columns ? this.columnId(key) : key, plain(v))
    if (kind.type === "items") {
      let order = 0
      for (const [id, item] of byId(value)) {
        const made = this.build(kind.fields, item)
        made.set(ORDER, ++order)
        map.set(id, made)
      }
    }
    return map
  }

  /**
   * Gives the items the order they are listed in, moving as few as possible:
   * each item knows its own place, so two people adding or moving different
   * items do not get in each other's way.
   */
  private arrange(map: Y.Map<unknown>, order: string[]) {
    const list = order.flatMap((id) => {
      const item = map.get(id) as Y.Map<unknown> | undefined
      return item ? [{ item, at: item.has(ORDER) ? orderOf(item) : null }] : []
    })
    const keep = inOrder(list.map((entry) => entry.at))
    for (let i = 0; i < list.length; ) {
      if (keep.has(i)) {
        i++
        continue
      }
      let end = i
      while (end < list.length && !keep.has(end)) end++
      const low = i ? list[i - 1].at! : end < list.length ? list[end].at! - (end - i) - 1 : 0
      const high = end < list.length ? list[end].at! : low + (end - i) + 1
      const step = (high - low) / (end - i + 1)
      // No numbers left between the two neighbours: number them all again.
      if (!(low + step > low && low + step * (end - i) < high)) {
        list.forEach(({ item }, n) => item.set(ORDER, n + 1))
        return
      }
      for (let n = i; n < end; n++) {
        list[n].at = low + step * (n - i + 1)
        list[n].item.set(ORDER, list[n].at)
      }
      i = end
    }
  }

  // ---- Reading --------------------------------------------------------------

  /** The shared part of the workspace. Unchanged things keep their identity. */
  read(): Omit<Workspace, keyof Personal | "schema"> {
    for (const [name, which] of this.changed) {
      const kind = ROOT[name]
      if (kind.type !== "items") {
        this.lists.set(name, this.value(this.root(name), kind))
        continue
      }
      const root = this.root(name) as Y.Map<unknown>
      const known = which === "all" ? new Map<string, Item>() : this.cache.get(name)!
      this.cache.set(name, known)
      for (const id of which === "all" ? root.keys() : which) {
        const item = root.get(id)
        if (item instanceof Y.Map)
          known.set(id, { id, ...this.values(item, kind.fields) })
        else known.delete(id)
      }
      this.lists.set(name, sorted(root).flatMap((id) => known.get(id) ?? []))
    }
    this.changed.clear()
    const columns = this.columnList().map((c) => c.name)
    return {
      ...(Object.fromEntries(this.lists) as unknown as Workspace),
      columns: columns.length ? columns : [FALLBACK_COLUMN],
      notes: String(this.texts.get("notes") ?? ""),
    }
  }

  private values(map: Y.Map<unknown>, fields: Fields): Values {
    const value: Values = {}
    for (const [key, field] of map) {
      const kind = fields[key]
      if (key === ORDER) continue
      if (!kind) value[key] = field
      else if (kind.type === "column") {
        // In a column someone just deleted: the first one takes it in.
        const name = this.columnName(field) ?? this.columnList()[0]?.name
        value[key] = name ?? FALLBACK_COLUMN
      } else {
        const inner = this.value(field as Y.Map<unknown>, kind)
        const empty = Array.isArray(inner)
          ? !inner.length
          : !Object.keys(inner as object).length
        if (!(empty && kind.optional)) value[key] = inner
      }
    }
    return value
  }
  private value(stored: Y.Map<unknown> | Y.Array<unknown>, kind: Kind): unknown {
    if (kind.type === "list") {
      const list = (stored as Y.Array<unknown>)
        .toArray()
        .flatMap((v) => (kind.columns ? (this.columnName(v) ?? []) : [v]))
      return kind.unique ? [...new Set(list)] : list
    }
    const map = stored as Y.Map<unknown>
    if (kind.type === "object") return this.values(map, kind.fields)
    if (kind.type === "record")
      return Object.fromEntries(
        [...map].flatMap(([key, v]) => {
          const name = kind.columns ? this.columnName(key) : key
          return name === undefined ? [] : [[name, v]]
        })
      )
    if (kind.type === "items")
      return sorted(map).map((id) => ({
        id,
        ...this.values(map.get(id) as Y.Map<unknown>, kind.fields),
      }))
  }

  // ---- Undo: only what was done here ----------------------------------------

  /** Takes back (or redoes) this person's last change; false when there is none. */
  travel(direction: "undo" | "redo") {
    this.undoer.stopCapturing()
    const done =
      direction === "undo" ? this.undoer.undo() : this.undoer.redo()
    this.undoer.stopCapturing()
    return done !== null
  }
}

/** Ids of a collection's items, in order. */
function sorted(map: Y.Map<unknown>) {
  return [...map]
    .flatMap(([id, item]) =>
      item instanceof Y.Map ? [{ id, order: orderOf(item) }] : []
    )
    .sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1))
    .map((item) => item.id)
}
/** Places of the longest run of numbers that already goes up. */
function inOrder(numbers: (number | null)[]) {
  const ends: number[] = []
  const previous: number[] = []
  numbers.forEach((n, i) => {
    if (n === null) return
    let low = 0
    let high = ends.length
    while (low < high) {
      const middle = (low + high) >> 1
      if (numbers[ends[middle]]! < n) low = middle + 1
      else high = middle
    }
    previous[i] = low ? ends[low - 1] : -1
    ends[low] = i
  })
  const keep = new Set<number>()
  for (let i = ends.at(-1) ?? -1; i >= 0; i = previous[i]) keep.add(i)
  return keep
}

/**
 * A new shared workspace made from an existing one, as updates to send. Restore
 * points can be large, so each travels alone.
 */
export function seedUpdates(empty: Workspace, from: Workspace): Uint8Array[] {
  const shared = new SharedDoc()
  const updates: Uint8Array[] = []
  shared.doc.on("update", (update: Uint8Array) => updates.push(update))
  // Folders on this computer cannot be read by anyone else.
  const folders = (from.folders ?? []).map((folder) => {
    const rest = { ...folder }
    delete rest.linked
    return rest
  })
  let made: Workspace = { ...from, folders, commits: [] }
  shared.apply({ ...empty, columns: [] }, made)
  for (const commit of from.commits) {
    const next: Workspace = { ...made, commits: [...made.commits, commit as Commit] }
    shared.apply(made, next)
    made = next
  }
  return updates
}
