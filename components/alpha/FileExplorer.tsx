"use client"

// The Files view: every file imported into the workspace, in folders. Folders
// can be colored, nested and made a ticket's folder; each ticket has a folder
// of its own. The filter looks through every folder at once.
import Icon from "./Icon"
import { useState, type DragEvent, type ReactNode } from "react"
import type { Workspace } from "@/lib/alpha"
import { assetType } from "@/lib/assets"
import { describeAnnotation } from "@/lib/annotations"
import {
  addFolder,
  deleteFile,
  deleteFolder,
  ensureTicketFolder,
  FILE_KINDS,
  fileKind,
  fileTasks,
  filterFiles,
  FOLDER_COLORS,
  folderFiles,
  folderName,
  folderPath,
  folderTree,
  formatBytes,
  ticketFiles,
  ticketFolder,
  tieFile,
  renameFile,
  updateFile,
  updateFolder,
  type FileEntry,
  type FileKind,
  type Folder,
} from "@/lib/files"
import { download, getBlob } from "@/lib/file-store"
import { canLinkFolders } from "@/lib/disk"
import type { LinkedFolders } from "@/hooks/use-linked-folders"
import Menu from "./Menu"
import { FileThumb } from "./Shapes"
import styles from "./files.module.css"

type Change = (
  fn: (current: Workspace) => Workspace,
  message?: string
) => boolean
/** What the explorer is showing: everything, a folder, or a ticket's folder. */
export type Place =
  | { type: "all" }
  | { type: "folder"; id: string }
  | { type: "task"; id: string }

const FILE_DRAG = "application/x-iterations-file"
/** Files listed at once; a linked project can hold many hundreds. */
const PAGE = 100
const KIND_LABELS: Record<FileKind, string> = {
  model: "3D models",
  image: "Images",
  video: "Video",
  audio: "Audio",
  text: "Text",
  pdf: "PDF",
  other: "Other",
}

export default function FileExplorer({
  w,
  change,
  place,
  onPlace,
  onImport,
  onAnnotate,
  onOpenAsset,
  onOpenTask,
  onWhiteboard,
  links,
  notify,
}: {
  w: Workspace
  change: Change
  place: Place
  onPlace: (place: Place) => void
  /** Imports files into a folder, or into a ticket's folder (made if needed). */
  onImport: (
    files: File[],
    where?: { folder?: string; taskId?: string }
  ) => Promise<string[]>
  onAnnotate: (fileId: string) => void
  /** Opens a model, picture or sound in the Assets view. */
  onOpenAsset: (fileId: string) => void
  onOpenTask: (id: string) => void
  /** Puts a file on the whiteboard. */
  onWhiteboard: (fileId: string) => void
  links: LinkedFolders
  notify: (message: string) => void
}) {
  const [query, setQuery] = useState("")
  const [kind, setKind] = useState<FileKind | "">("")
  const [busy, setBusy] = useState(false)
  const [over, setOver] = useState<string | null>(null)
  const [closed, setClosed] = useState<Set<string>>(new Set())
  const [renaming, setRenaming] = useState<string | null>(null)
  const [showTickets, setShowTickets] = useState(true)
  const [limit, setLimit] = useState(PAGE)
  const folders = w.folders ?? []
  const files = w.files ?? []

  // A place that no longer exists (deleted folder or ticket) shows everything.
  const folder =
    place.type === "folder"
      ? folders.find((f) => f.id === place.id)
      : place.type === "task"
        ? ticketFolder(w, place.id)
        : undefined
  const task =
    place.type === "task"
      ? w.tasks.find((t) => t.id === place.id)
      : folder?.taskId
        ? w.tasks.find((t) => t.id === folder.taskId)
        : undefined
  const everything = !folder && !task
  const filtering = !!query.trim() || !!kind
  const matches = filterFiles(w, { query, kind })
  // Without a filter: what is straight inside the place. With one: every
  // match in the workspace, so nothing has to be hunted through folders.
  const here = folder ? folderFiles(w, folder.id) : []
  const tied = task
    ? ticketFiles(w, task.id).filter((f) => f.folder !== folder?.id)
    : []
  const shown = filtering ? matches : everything ? files : [...here, ...tied]
  const subfolders = filtering
    ? []
    : folders.filter((f) =>
        everything ? !f.parent && !f.taskId : f.parent === folder?.id
      )
  /** The folder new things go into here, made if this ticket has none yet. */
  const target = (current: Workspace) => {
    if (place.type === "task" && !ticketFolder(current, place.id))
      return ensureTicketFolder(current, place.id)
    return { workspace: current, id: folder?.id }
  }

  async function take(list: FileList | File[] | null, into?: string) {
    const picked = [...(list ?? [])]
    if (!picked.length) return
    setBusy(true)
    const destination = into || folder?.id
    await onImport(
      picked,
      destination
        ? { folder: destination }
        : place.type === "task"
          ? { taskId: place.id }
          : undefined
    )
    setBusy(false)
  }
  const moveFile = (fileId: string, to: string | undefined) =>
    change((current) => updateFile(current, fileId, { folder: to }))
  const dropOn = (to: string | undefined) => ({
    onDragOver: (e: DragEvent) => {
      if (
        !e.dataTransfer.types.includes(FILE_DRAG) &&
        !e.dataTransfer.types.includes("Files")
      )
        return
      e.preventDefault()
      e.stopPropagation()
      setOver(to ?? "")
    },
    onDragLeave: () => setOver(null),
    onDrop: (e: DragEvent) => {
      e.preventDefault()
      e.stopPropagation()
      setOver(null)
      const id = e.dataTransfer.getData(FILE_DRAG)
      if (id) moveFile(id, to)
      else if (e.dataTransfer.files.length)
        void take(e.dataTransfer.files, to ?? "")
    },
  })
  const newFolder = (name: string) =>
    change((current) => {
      const base = target(current)
      return addFolder(base.workspace, name, { parent: base.id }).workspace
    })

  const swatches = (current: string | undefined, pick: (color?: string) => void) => (
    <span className={styles.colors} role="group" aria-label="Folder color">
      {FOLDER_COLORS.map((color) => (
        <button
          key={color}
          aria-label={`Color ${color}`}
          aria-pressed={current === color}
          title={color}
          style={{ background: color }}
          onClick={() => pick(color)}
        />
      ))}
      <input
        type="color"
        aria-label="Custom folder color"
        title="Custom color"
        value={current ?? FOLDER_COLORS[0]}
        onChange={(e) => pick(e.target.value)}
      />
      {current && (
        <button
          className={styles.reset}
          title="No color"
          onClick={() => pick(undefined)}
        >
          Reset
        </button>
      )}
    </span>
  )

  const treeRow = (f: Folder, depth: number): ReactNode => {
    const children = folders.filter((child) => child.parent === f.id)
    const open = !closed.has(f.id)
    const active = folder?.id === f.id
    return (
      <li key={f.id}>
        <div
          className={styles.treeRow}
          data-active={active ? "" : undefined}
          data-over={over === f.id ? "" : undefined}
          style={{ paddingLeft: 6 + depth * 14 }}
          {...dropOn(f.id)}
        >
          <button
            className={styles.twist}
            aria-label={open ? "Collapse" : "Expand"}
            aria-expanded={open}
            disabled={!children.length}
            onClick={() =>
              setClosed((prev) => {
                const next = new Set(prev)
                if (open) next.add(f.id)
                else next.delete(f.id)
                return next
              })
            }
          >
            {children.length > 0 && <Icon name={open ? "down" : "right"} size={12} />}
          </button>
          <button
            className={styles.treeName}
            aria-current={active ? "true" : undefined}
            onClick={() => onPlace({ type: "folder", id: f.id })}
          >
            <i
              className={styles.dot}
              style={f.color ? { background: f.color } : undefined}
            />
            <span>{folderName(w, f)}</span>
            {f.linked && (
              <Icon name="link" size={12} />
            )}
            <small>{folderFiles(w, f.id).length || ""}</small>
          </button>
        </div>
        {open && children.length > 0 && (
          <ul>{children.map((child) => treeRow(child, depth + 1))}</ul>
        )}
      </li>
    )
  }

  const fileRow = (file: FileEntry) => {
    const fileKindName = fileKind(file.mime, file.name)
    const taskIds = fileTasks(w, file)
    const notes = describeAnnotation(file.annotation)
    return (
      <li
        key={file.id}
        className={styles.file}
        data-missing={file.disk?.missing ? "" : undefined}
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData(FILE_DRAG, file.id)
          e.dataTransfer.effectAllowed = "move"
        }}
      >
        <button
          className={styles.open}
          onClick={() => onAnnotate(file.id)}
          title="Open"
        >
          <FileThumb file={file} className={styles.fileThumb} />
        </button>
        <div className={styles.fileText}>
          {renaming === file.id ? (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const name = String(
                  new FormData(e.currentTarget).get("name") ?? ""
                )
                if (change((current) => renameFile(current, file.id, name)))
                  setRenaming(null)
              }}
            >
              <input
                name="name"
                required
                autoFocus
                defaultValue={file.name}
                aria-label={`Rename ${file.name}`}
                onBlur={() => setRenaming(null)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setRenaming(null)
                }}
              />
            </form>
          ) : (
            <button
              className={styles.fileName}
              onClick={() => onAnnotate(file.id)}
              onKeyDown={(e) => {
                if (e.key !== "F2") return
                e.preventDefault()
                setRenaming(file.id)
              }}
              title={file.name}
            >
              {file.name}
            </button>
          )}
          <small>
            {fileKindName} · {formatBytes(file.size)}
            {file.disk?.missing ? " · not in your project folder any more" : ""}
            {file.copyOf ? " · annotated copy" : ""}
            {notes ? ` · ${notes}` : ""}
          </small>
          {taskIds.length > 0 && (
            <span className={styles.tags}>
              {taskIds.map((id) => (
                <button
                  key={id}
                  onClick={() => onOpenTask(id)}
                  title="Open this ticket"
                >
                  {w.tasks.find((t) => t.id === id)?.title}
                </button>
              ))}
            </span>
          )}
        </div>
        <select
          className={styles.move}
          aria-label={`Move ${file.name}`}
          title="Move to a folder"
          value={file.folder ?? ""}
          onChange={(e) => moveFile(file.id, e.target.value || undefined)}
        >
          <option value="">Top level</option>
          {folders.map((f) => (
            <option key={f.id} value={f.id}>
              {folderPath(w, f.id)}
            </option>
          ))}
        </select>
        <Menu
          label={`${file.name} options`}
          className={styles.more}
          items={[
            ...(assetType(w, file)
              ? [
                  {
                    label: "Open in Assets",
                    onSelect: () => onOpenAsset(file.id),
                  },
                ]
              : []),
            ...(fileKindName === "model"
              ? []
              : [{ label: "Annotate", onSelect: () => onAnnotate(file.id) }]),
            { label: "Rename", onSelect: () => setRenaming(file.id) },
            { label: "Place on whiteboard", onSelect: () => onWhiteboard(file.id) },
            ...w.tasks
              .filter((t) => !taskIds.includes(t.id))
              .slice(0, 12)
              .map((t) => ({
                label: `Tie to: ${t.title}`,
                onSelect: () =>
                  void change((current) => tieFile(current, file.id, t.id)),
              })),
            ...(file.taskIds ?? []).flatMap((id) => {
              const tiedTo = w.tasks.find((t) => t.id === id)
              return tiedTo
                ? [
                    {
                      label: `Untie from: ${tiedTo.title}`,
                      onSelect: () =>
                        void change((current) =>
                          tieFile(current, file.id, id, false)
                        ),
                    },
                  ]
                : []
            }),
            {
              label: "Download",
              onSelect: () =>
                void getBlob(file.blob).then((blob) =>
                  blob
                    ? download(file.name, blob)
                    : notify("This file has not arrived yet.")
                ),
            },
            {
              label: "Delete",
              danger: true,
              onSelect: () =>
                void change(
                  (current) => deleteFile(current, file.id),
                  `"${file.name}" deleted. Ctrl+Z brings it back.`
                ),
            },
          ]}
        >
          <Icon name="more" size={16} />
        </Menu>
      </li>
    )
  }

  const title = filtering
    ? "Search results"
    : folder
      ? folderName(w, folder)
      : task
        ? task.title
        : "All files"
  const ticketFolders = folders.filter((f) => f.taskId && !f.parent)
  return (
    <section
      className={styles.explorer}
      data-over={over === "" ? "" : undefined}
      {...dropOn(folder?.id)}
    >
      <aside className={styles.tree} aria-label="Folders">
        <button
          className={styles.all}
          aria-current={everything ? "true" : undefined}
          data-over={over === "" ? "" : undefined}
          onClick={() => onPlace({ type: "all" })}
        >
          <span>All files</span>
          <small>{files.length}</small>
        </button>
        <p className={styles.caption}>Folders</p>
        <ul>
          {folders
            .filter((f) => !f.parent && !f.taskId)
            .map((f) => treeRow(f, 0))}
        </ul>
        <button
          className={styles.caption}
          aria-expanded={showTickets}
          onClick={() => setShowTickets(!showTickets)}
        >
          <Icon name={showTickets ? "down" : "right"} size={12} /> Tickets
        </button>
        {showTickets && (
          <ul>
            {ticketFolders.map((f) => treeRow(f, 0))}
            {w.tasks
              .filter((t) => !ticketFolder(w, t.id))
              .map((t) => (
                <li key={t.id}>
                  <div
                    className={styles.treeRow}
                    data-active={
                      place.type === "task" && place.id === t.id ? "" : undefined
                    }
                    data-ghost=""
                    style={{ paddingLeft: 6 }}
                  >
                    <span className={styles.twist} />
                    <button
                      className={styles.treeName}
                      onClick={() => onPlace({ type: "task", id: t.id })}
                    >
                      <i className={styles.dot} />
                      <span>{t.title}</span>
                      <small>{ticketFiles(w, t.id).length || ""}</small>
                    </button>
                  </div>
                </li>
              ))}
          </ul>
        )}
      </aside>
      <div className={styles.main}>
        <div className={styles.head}>
          <div>
            {folder?.parent && (
              <p className={styles.eyebrow}>{folderPath(w, folder.parent)}</p>
            )}
            <h1>
              {folder && !filtering && (
                <i
                  className={styles.dot}
                  style={folder.color ? { background: folder.color } : undefined}
                />
              )}
              {title} <small>{shown.length}</small>
            </h1>
          </div>
          {task && !filtering && (
            <button onClick={() => onOpenTask(task.id)}>Open ticket <Icon name="open" size={13} /></button>
          )}
        </div>
        <div className={styles.toolbar}>
          <input
            aria-label="Filter all files"
            placeholder="Search files"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <select
            aria-label="Filter by kind"
            value={kind}
            onChange={(e) => setKind(e.target.value as FileKind | "")}
          >
            <option value="">All kinds</option>
            {FILE_KINDS.map((k) => (
              <option key={k} value={k}>
                {KIND_LABELS[k]}
              </option>
            ))}
          </select>
          {filtering && (
            <button
              onClick={() => {
                setQuery("")
                setKind("")
              }}
            >
              Clear filter
            </button>
          )}
          <label className={styles.import}>
            {busy ? "Importing…" : "Import files…"}
            <input
              type="file"
              multiple
              disabled={busy}
              onChange={(e) => {
                void take(e.target.files)
                e.target.value = ""
              }}
            />
          </label>
          <button
            title={
              canLinkFolders()
                ? "Shows your game's own asset files here, and follows them as you save"
                : "Needs Chrome or Edge"
            }
            onClick={() =>
              void links.link().then((id) => {
                if (id) onPlace({ type: "folder", id })
              })
            }
          >
            Link project folder…
          </button>
        </div>
        {folder?.linked && (
          <div className={styles.linked} role="status">
            <span>
              {links.states[folder.id] === "ready"
                ? "Linked to a folder on this computer"
                : links.states[folder.id] === "ask"
                  ? "This folder needs permission"
                  : links.states[folder.id] === "gone"
                    ? "Folder not found on this computer"
                    : "Looking for the folder…"}
            </span>
            {links.states[folder.id] === "ask" && (
              <button onClick={() => void links.reconnect(folder.id)}>
                Reconnect
              </button>
            )}
          </div>
        )}
        {!filtering && (
          <form
            className={styles.toolbar}
            onSubmit={(e) => {
              e.preventDefault()
              const form = e.currentTarget
              const name = String(new FormData(form).get("folder") ?? "")
              if (newFolder(name)) form.reset()
            }}
          >
            <input
              name="folder"
              required
              aria-label="New folder name"
              placeholder={
                folder || task ? "New folder in here…" : "New folder…"
              }
            />
            <button>+ Folder</button>
          </form>
        )}
        {folder && !filtering && (
          <div className={styles.folderBar}>
            {swatches(folder.color, (color) =>
              change((current) => updateFolder(current, folder.id, { color }))
            )}
            {renaming === folder.id ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  const name = String(
                    new FormData(e.currentTarget).get("name") ?? ""
                  )
                  if (
                    change((current) =>
                      updateFolder(current, folder.id, { name })
                    )
                  )
                    setRenaming(null)
                }}
              >
                <input
                  name="name"
                  required
                  autoFocus
                  defaultValue={folder.name}
                  aria-label="Folder name"
                  onBlur={() => setRenaming(null)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") setRenaming(null)
                  }}
                />
              </form>
            ) : (
              !folder.taskId && (
                <button onClick={() => setRenaming(folder.id)}>Rename</button>
              )
            )}
            <select
              aria-label="Ticket this folder belongs to"
              title="Make this the folder of a ticket"
              value={folder.taskId ?? ""}
              onChange={(e) =>
                change((current) =>
                  updateFolder(current, folder.id, {
                    taskId: e.target.value || undefined,
                  })
                )
              }
            >
              <option value="">Not a ticket&apos;s folder</option>
              {w.tasks.map((t) => (
                <option key={t.id} value={t.id}>
                  Ticket: {t.title}
                </option>
              ))}
            </select>
            <select
              aria-label="Move this folder"
              title="Move this folder into another"
              value={folder.parent ?? ""}
              onChange={(e) =>
                change((current) =>
                  updateFolder(current, folder.id, {
                    parent: e.target.value || undefined,
                  })
                )
              }
            >
              <option value="">Top level</option>
              {folders
                .filter((f) => !folderTree(w, folder.id).has(f.id))
                .map((f) => (
                  <option key={f.id} value={f.id}>
                    In: {folderPath(w, f.id)}
                  </option>
                ))}
            </select>
            <button
              className={styles.danger}
              title={
                folder.linked
                  ? "Takes it out of this workspace. The files on disk stay."
                  : "Its files and folders move up a level"
              }
              onClick={() => {
                if (
                  change(
                    (current) => deleteFolder(current, folder.id),
                    folder.linked
                      ? "Folder unlinked. Nothing on disk was changed."
                      : "Folder deleted. What was in it moved up a level."
                  )
                )
                  onPlace(
                    folder.parent
                      ? { type: "folder", id: folder.parent }
                      : { type: "all" }
                  )
              }}
            >
              {folder.linked ? "Unlink folder" : "Delete folder"}
            </button>
          </div>
        )}
        {subfolders.length > 0 && (
          <ul className={styles.folders}>
            {subfolders.map((f) => (
              <li key={f.id}>
                <button
                  data-over={over === f.id ? "" : undefined}
                  onClick={() => onPlace({ type: "folder", id: f.id })}
                  {...dropOn(f.id)}
                >
                  <i
                    className={styles.dot}
                    style={f.color ? { background: f.color } : undefined}
                  />
                  <span>{folderName(w, f)}</span>
                  <small>
                    {folderFiles(w, f.id).length} file
                    {folderFiles(w, f.id).length === 1 ? "" : "s"}
                  </small>
                </button>
              </li>
            ))}
          </ul>
        )}
        {shown.length > 0 ? (
          <>
            <ul className={styles.files}>{shown.slice(0, limit).map(fileRow)}</ul>
            {shown.length > limit && (
              <button
                className={styles.showMore}
                onClick={() => setLimit(limit + PAGE)}
              >
                Show more ({shown.length - limit} left)
              </button>
            )}
          </>
        ) : (
          <div className={styles.empty}>
            {filtering
              ? "No matches"
              : files.length
                ? "Empty folder"
                : "Drop files here"}
          </div>
        )}
      </div>
    </section>
  )
}
