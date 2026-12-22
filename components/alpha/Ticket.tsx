"use client"

// One ticket, opened. What it says comes first: the title, then the
// description, both edited where they stand. Everything a ticket may have but
// need not (labels, a checklist, a feature, a submission) only shows once it
// is there. Comments and files are beside it, behind the icons on the right.
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react"
import {
  addComment,
  deleteTask,
  drawingGroups,
  removeComment,
  STICKY_COLORS,
  ticketWhiteboardItems,
  uid,
  updateTask,
  type Task,
  type Workspace,
} from "@/lib/alpha"
import { clock } from "@/lib/annotations"
import { linkFeatureTask, taskFeatures } from "@/lib/features"
import { renameFile, ticketFiles } from "@/lib/files"
import {
  addChecklistItem,
  removeChecklistItem,
  updateChecklistItem,
} from "@/lib/progress"
import { personColor } from "@/lib/presence"
import GrowingText from "./GrowingText"
import Icon from "./Icon"
import { Avatar } from "./LiveCursors"
import Menu, { type MenuItem } from "./Menu"
import Picker from "./Picker"
import { FileThumb } from "./Shapes"
import styles from "./ticket.module.css"

type Change = (fn: (w: Workspace) => Workspace, message?: string) => boolean
type Side = "comments" | "files" | null
const SIDE = "iterations:ticket-side"

/** "now", "5m", "3h", "2d", then the date. */
export function ago(date: string, now = Date.now()) {
  const minutes = Math.floor((now - Date.parse(date)) / 60_000)
  if (!Number.isFinite(minutes)) return ""
  if (minutes < 1) return "now"
  if (minutes < 60) return `${minutes}m`
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h`
  if (minutes < 10_080) return `${Math.floor(minutes / 1440)}d`
  return new Date(date).toLocaleDateString()
}

export default function Ticket({
  w,
  task,
  change,
  me,
  onClose,
  onOpenFile,
  onMoment,
  onFeature,
  onLocate,
  onAttach,
  onFolder,
}: {
  w: Workspace
  task: Task
  change: Change
  /** What this person's comments are signed with, in a shared workspace. */
  me?: string
  onClose: () => void
  onOpenFile: (id: string) => void
  onMoment: (moment: NonNullable<Task["moment"]>) => void
  onFeature: (id: string) => void
  onLocate: (id: string) => void
  onAttach: (files: File[]) => void
  onFolder: () => void
}) {
  const [side, setSide] = useState<Side>("comments")
  const [title, setTitle] = useState<string | null>(null)
  const [listing, setListing] = useState(false)
  const [featuring, setFeaturing] = useState(false)
  const [said, setSaid] = useState("")
  const [renaming, setRenaming] = useState<string | null>(null)
  const [over, setOver] = useState(false)
  const upload = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        const kept = localStorage.getItem(SIDE)
        if (kept !== null)
          setSide(kept === "files" ? "files" : kept ? "comments" : null)
      } catch {
        // Comments it is.
      }
    }, 0)
    return () => clearTimeout(timer)
  }, [])
  const showSide = (next: Side) => {
    setSide(next)
    try {
      localStorage.setItem(SIDE, next ?? "")
    } catch {
      // Holds for now.
    }
  }
  const count = task.comments.length
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight
  }, [count, side])

  const update = (patch: Partial<Task>) =>
    change((w) => updateTask(w, task.id, patch))
  const steps = task.checklist ?? []
  const files = ticketFiles(w, task.id)
  const features = taskFeatures(w, task.id)
  const drawings = ticketWhiteboardItems(w, task.id).filter(
    (item) => item.kind !== "link"
  )
  const labels = w.labels.filter((l) => task.labels.includes(l.id))
  const send = () => {
    if (!said.trim()) return
    if (change((w) => addComment(w, task.id, said, me))) setSaid("")
  }
  const attach = (picked: File[]) => {
    onAttach(picked)
    showSide("files")
  }
  const additions: MenuItem[] = [
    {
      label: "Checklist",
      icon: "checklist",
      disabled: steps.length > 0,
      onSelect: () => setListing(true),
    },
    { label: "Files", icon: "clip", onSelect: () => upload.current?.click() },
    {
      label: "Feature",
      icon: "feature",
      disabled: !w.features?.length,
      onSelect: () => setFeaturing(true),
    },
    {
      label: "Submission",
      icon: "send",
      checked: task.submission !== "none",
      onSelect: () =>
        update({ submission: task.submission === "none" ? "pending" : "none" }),
    },
  ]

  return (
    <div
      data-scope="ticket"
      className={styles.panel}
      data-live={`ticket:${task.id}`}
      data-over={over || undefined}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null))
          setOver(false)
      }}
      onDrop={(e) => {
        setOver(false)
        if (!e.dataTransfer.files.length) return
        e.preventDefault()
        attach([...e.dataTransfer.files])
      }}
      onPaste={(e) => {
        const pasted = [...e.clipboardData.files]
        if (!pasted.length) return
        e.preventDefault()
        attach(pasted)
      }}
    >
      <div className={styles.layout}>
        <div className={styles.body}>
          <div className={styles.titleRow}>
            <button
              className={styles.complete}
              role="checkbox"
              aria-checked={task.done}
              aria-label="Completed"
              title={task.done ? "Reopen" : "Complete"}
              onClick={() => update({ done: !task.done })}
            >
              <Icon name="check" size={14} />
            </button>
            <GrowingText
              className={styles.title}
              data-primary=""
              data-done={task.done || undefined}
              aria-label="Title"
              value={title ?? task.title}
              onText={(text) => {
                const next = text.replace(/\n/g, " ")
                setTitle(next)
                if (next.trim()) update({ title: next })
              }}
              onBlur={() => setTitle(null)}
              onEnter={(box) => box.blur()}
            />
          </div>

          <div className={styles.meta}>
            <label className={styles.column}>
              <select
                aria-label="Column"
                value={task.column}
                onChange={(e) => update({ column: e.target.value })}
              >
                {w.columns.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
              <Icon name="down" size={12} />
            </label>
            {task.submission !== "none" && (
              <button
                className={styles.chip}
                data-on={task.submission === "submitted" || undefined}
                onClick={() =>
                  update({
                    submission:
                      task.submission === "pending" ? "submitted" : "pending",
                  })
                }
              >
                <Icon
                  name={task.submission === "submitted" ? "check" : "send"}
                  size={12}
                />
                {task.submission === "submitted"
                  ? "Submitted"
                  : "Not submitted"}
              </button>
            )}
            {features.map((f) => (
              <span key={f.id} className={styles.chip}>
                <button onClick={() => onFeature(f.id)}>
                  <Icon name="feature" size={12} />
                  {f.name}
                </button>
                <button
                  aria-label={`Take off ${f.name}`}
                  title="Remove"
                  onClick={() =>
                    change((w) => linkFeatureTask(w, f.id, task.id, false))
                  }
                >
                  <Icon name="close" size={10} />
                </button>
              </span>
            ))}
            {featuring && (
              <Picker
                label="Feature"
                className={styles.chip}
                placeholder="Feature"
                choices={(w.features ?? []).map((f) => ({
                  id: f.id,
                  name: f.name,
                  on: f.taskIds.includes(task.id),
                }))}
                onToggle={(id, on) => {
                  change((w) => linkFeatureTask(w, id, task.id, on))
                  if (on) setFeaturing(false)
                }}
              >
                <Icon name="feature" size={12} />
                Choose feature
              </Picker>
            )}
            {labels.map((l) => (
              <button
                key={l.id}
                className={styles.label}
                style={{ "--label": l.color } as CSSProperties}
                aria-label={`Take off label ${l.name}`}
                title="Remove"
                onClick={() =>
                  update({ labels: task.labels.filter((id) => id !== l.id) })
                }
              >
                {l.name}
              </button>
            ))}
            <Picker
              label="Add label"
              className={styles.add}
              placeholder="Label"
              choices={w.labels.map((l) => ({
                id: l.id,
                name: l.name,
                color: l.color,
                on: task.labels.includes(l.id),
              }))}
              onToggle={(id, on) =>
                update({
                  labels: on
                    ? [...task.labels, id]
                    : task.labels.filter((other) => other !== id),
                })
              }
              onCreate={(name) =>
                change((w) => {
                  const id = uid()
                  const color =
                    STICKY_COLORS[w.labels.length % STICKY_COLORS.length]
                  return updateTask(
                    {
                      ...w,
                      labels: [
                        ...w.labels,
                        { id, name, color, scope: "global" },
                      ],
                    },
                    task.id,
                    { labels: [...task.labels, id] }
                  )
                })
              }
            >
              <Icon name={labels.length ? "plus" : "tag"} size={13} />
              {!labels.length && "Label"}
            </Picker>
            {task.moment && (
              <button
                className={styles.chip}
                title="Play the recording from here"
                onClick={() => onMoment(task.moment!)}
              >
                <Icon name="play" size={11} />
                {clock(task.moment.at)}
              </button>
            )}
          </div>

          <GrowingText
            className={styles.description}
            aria-label="Description"
            placeholder="Description"
            value={task.description ?? ""}
            onText={(text) => update({ description: text || undefined })}
          />

          {(steps.length > 0 || listing) && (
            <div className={styles.steps}>
              {steps.map((item) => (
                <div key={item.id} data-done={item.done || undefined}>
                  <button
                    className={styles.complete}
                    role="checkbox"
                    aria-checked={item.done}
                    aria-label={`Done: ${item.text}`}
                    onClick={() =>
                      change((w) =>
                        updateChecklistItem(w, task.id, item.id, {
                          done: !item.done,
                        })
                      )
                    }
                  >
                    <Icon name="check" size={11} />
                  </button>
                  <GrowingText
                    aria-label="Step"
                    value={item.text}
                    onText={(text) =>
                      change((w) =>
                        updateChecklistItem(w, task.id, item.id, {
                          text: text.replace(/\n/g, " "),
                        })
                      )
                    }
                    onEnter={(box) =>
                      box
                        .closest(`.${styles.steps}`)
                        ?.querySelector<HTMLElement>("form input")
                        ?.focus()
                    }
                    onKeyDown={(e) => {
                      if (e.key === "Backspace" && !item.text)
                        change((w) => removeChecklistItem(w, task.id, item.id))
                    }}
                  />
                  <button
                    className={styles.quiet}
                    aria-label={`Remove step: ${item.text}`}
                    title="Remove"
                    onClick={() =>
                      change((w) => removeChecklistItem(w, task.id, item.id))
                    }
                  >
                    <Icon name="close" size={12} />
                  </button>
                </div>
              ))}
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  const box = e.currentTarget.elements.namedItem(
                    "step"
                  ) as HTMLInputElement
                  const text = box.value.trim()
                  if (!text) return
                  change((w) => addChecklistItem(w, task.id, text))
                  box.value = ""
                }}
              >
                <Icon name="plus" size={13} />
                <input
                  name="step"
                  autoFocus={listing && !steps.length}
                  autoComplete="off"
                  aria-label="New step"
                  placeholder="Add a step"
                  onBlur={() => setListing(false)}
                />
              </form>
            </div>
          )}

          {drawings.length > 0 && (
            <div className={styles.drawings}>
              {drawings.map((item) => (
                <button
                  key={item.id}
                  title={item.title}
                  aria-label={`Show on the whiteboard: ${item.title}`}
                  onClick={() => onLocate(item.id)}
                >
                  <Drawing w={w} id={item.id} />
                </button>
              ))}
            </div>
          )}
        </div>

        {side && (
          <section
            className={styles.side}
            aria-label={side === "comments" ? "Comments" : "Files"}
          >
            {side === "comments" ? (
              <>
                <div className={styles.comments} ref={list}>
                  {task.comments.map((text, i) => {
                    const info = task.commentInfo?.[text]
                    return (
                      <article key={i}>
                        {info?.by && (
                          <Avatar name={info.by} color={personColor(info.by)} />
                        )}
                        <div>
                          {info && (
                            <header>
                              {info.by && <b>{info.by}</b>}
                              <time
                                dateTime={info.at}
                                title={new Date(info.at).toLocaleString()}
                              >
                                {ago(info.at)}
                              </time>
                            </header>
                          )}
                          <p>{text}</p>
                        </div>
                        <button
                          className={styles.quiet}
                          aria-label="Delete comment"
                          title="Delete"
                          onClick={() =>
                            change((w) => removeComment(w, task.id, i))
                          }
                        >
                          <Icon name="close" size={12} />
                        </button>
                      </article>
                    )
                  })}
                </div>
                <form
                  className={styles.say}
                  onSubmit={(e) => {
                    e.preventDefault()
                    send()
                  }}
                >
                  <GrowingText
                    aria-label="Comment"
                    placeholder="Comment"
                    value={said}
                    onText={setSaid}
                    onEnter={send}
                  />
                  <button
                    aria-label="Send"
                    title="Send"
                    disabled={!said.trim()}
                  >
                    <Icon name="send" size={14} />
                  </button>
                </form>
              </>
            ) : (
              <>
                <div className={styles.files}>
                  {files.map((file) => (
                    <div key={file.id}>
                      <button
                        title={file.name}
                        aria-label={`Open ${file.name}`}
                        onClick={() => onOpenFile(file.id)}
                      >
                        <FileThumb file={file} className={styles.thumb} />
                      </button>
                      {renaming === file.id ? (
                        <input
                          autoFocus
                          defaultValue={file.name}
                          aria-label="File name"
                          onFocus={(e) =>
                            e.currentTarget.setSelectionRange(
                              0,
                              file.name.replace(/\.[^.]+$/, "").length
                            )
                          }
                          onBlur={(e) => {
                            const name = e.currentTarget.value.trim()
                            setRenaming(null)
                            if (name && name !== file.name)
                              change((w) => renameFile(w, file.id, name))
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") e.currentTarget.blur()
                            if (e.key !== "Escape") return
                            e.preventDefault()
                            e.stopPropagation()
                            e.currentTarget.value = file.name
                            e.currentTarget.blur()
                          }}
                        />
                      ) : (
                        <button
                          className={styles.fileName}
                          title="Rename"
                          onClick={() => setRenaming(file.id)}
                        >
                          {file.name}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                <div className={styles.sideFoot}>
                  <button onClick={() => upload.current?.click()}>
                    <Icon name="plus" size={14} /> Add files
                  </button>
                  {files.length > 0 && (
                    <button
                      aria-label="Open in Files"
                      title="Open in Files"
                      onClick={onFolder}
                    >
                      <Icon name="open" size={14} />
                    </button>
                  )}
                </div>
              </>
            )}
          </section>
        )}

        <div className={styles.rail}>
          <button aria-label="Close ticket" title="Close" onClick={onClose}>
            <Icon name="close" size={17} />
          </button>
          <button
            aria-label="Comments"
            title="Comments"
            aria-pressed={side === "comments"}
            onClick={() => showSide(side === "comments" ? null : "comments")}
          >
            <Icon name="comment" size={17} />
            {count > 0 && <small>{count}</small>}
          </button>
          <button
            aria-label="Files"
            title="Files"
            aria-pressed={side === "files"}
            onClick={() => showSide(side === "files" ? null : "files")}
          >
            <Icon name="clip" size={17} />
            {files.length > 0 && <small>{files.length}</small>}
          </button>
          <Menu label="Add to ticket" items={additions}>
            <Icon name="plus" size={17} />
          </Menu>
          <Menu
            label="More"
            items={[
              {
                label: `Copy ID ${task.id.slice(0, 8)}`,
                icon: "copy",
                onSelect: () =>
                  void navigator.clipboard
                    ?.writeText(task.id.slice(0, 8))
                    .catch(() => {}),
              },
              {
                label: "Delete",
                icon: "delete",
                danger: true,
                onSelect: () => {
                  onClose()
                  change((w) => deleteTask(w, task.id), "Ticket deleted.")
                },
              },
            ]}
          >
            <Icon name="more" size={17} />
          </Menu>
        </div>
      </div>
      <input
        ref={upload}
        type="file"
        multiple
        hidden
        aria-label="Add files"
        onChange={(e) => {
          const picked = [...(e.target.files ?? [])]
          if (picked.length) attach(picked)
          e.target.value = ""
        }}
      />
    </div>
  )
}

/** A small picture of something on the whiteboard. */
function Drawing({ w, id }: { w: Workspace; id: string }) {
  const object = w.objects.find((o) => o.id === id)
  const strokes = useMemo(
    () =>
      drawingGroups(w).find((g) => g.id === id)?.strokes ??
      w.strokes.filter((s) => s.id === id),
    [w, id]
  )
  if (object) {
    const file = object.fileId && w.files?.find((f) => f.id === object.fileId)
    if (file) return <FileThumb file={file} className={styles.thumb} />
    return (
      <span
        className={styles.note}
        data-kind={object.kind}
        style={{ "--tint": object.color ?? STICKY_COLORS[0] } as CSSProperties}
      >
        {object.text.trim() || <Icon name="document" />}
      </span>
    )
  }
  if (!strokes.length) return <Icon name="pen" />
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const stroke of strokes)
    for (const [x, y] of stroke.points) {
      left = Math.min(left, x)
      top = Math.min(top, y)
      right = Math.max(right, x)
      bottom = Math.max(bottom, y)
    }
  const pad = 10
  const width = Math.max(40, right - left + pad * 2)
  const height = Math.max(40, bottom - top + pad * 2)
  return (
    <svg
      className={styles.strokes}
      viewBox={`${left - pad} ${top - pad} ${width} ${height}`}
      aria-hidden="true"
    >
      {strokes.map((s) => (
        <polyline
          key={s.id}
          points={s.points.map((p) => p.join(",")).join(" ")}
          fill="none"
          stroke={s.color}
          strokeWidth={Math.max(s.width ?? 3, Math.max(width, height) / 110)}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
    </svg>
  )
}
