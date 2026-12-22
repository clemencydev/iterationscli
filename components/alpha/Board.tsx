"use client"

// The ticket board: columns of cards. A card is its title; anything else on it
// (labels, steps, comments, files) shows only when there is some.
import {
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent,
} from "react"
import {
  addColumn,
  addTask,
  boardNeighbour,
  deleteColumn,
  isHexColor,
  renameColumn,
  updateTask,
  type Workspace,
} from "@/lib/alpha"
import { ticketFiles } from "@/lib/files"
import type { Person } from "@/lib/presence"
import {
  addNode,
  columnProgress,
  connectNode,
  deleteNode,
  isDoneColumn,
  nodeColumns,
  nodeProgress,
  setColumnColor,
  setDoneColumn,
  updateNode,
} from "@/lib/progress"
import Icon from "./Icon"
import { Avatar } from "./LiveCursors"
import Menu, { type MenuItem } from "./Menu"
import styles from "./board.module.css"

type Change = (fn: (w: Workspace) => Workspace, message?: string) => boolean

const typedIn = (event: FormEvent<HTMLFormElement>, key: string) =>
  String(new FormData(event.currentTarget).get(key) ?? "").trim()

/** A name edited in place: Enter or leaving it keeps it, Escape does not. */
function NameField({
  value,
  label,
  onDone,
}: {
  value: string
  label: string
  /** Null when it was given up. */
  onDone: (name: string | null) => void
}) {
  const given = useRef(false)
  return (
    <input
      className={styles.name}
      autoFocus
      defaultValue={value}
      aria-label={label}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={(e) => {
        const name = e.currentTarget.value.trim()
        onDone(given.current || !name || name === value ? null : name)
      }}
      onKeyDown={(e) => {
        if (e.key !== "Enter" && e.key !== "Escape") return
        e.preventDefault()
        given.current = e.key === "Escape"
        e.currentTarget.blur()
      }}
    />
  )
}

export default function Board({
  w,
  change,
  people,
  onOpen,
}: {
  w: Workspace
  change: Change
  people: Person[]
  onOpen: (id: string) => void
}) {
  const [query, setQuery] = useState("")
  const [label, setLabel] = useState("")
  const [unsent, setUnsent] = useState(false)
  const [cursor, setCursor] = useState<string | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [dropping, setDropping] = useState<string | null>(null)
  const [naming, setNaming] = useState(false)
  /** The hidden color field, and what it is choosing for. */
  const color = useRef<HTMLInputElement>(null)
  const coloring = useRef<(value: string) => void>(() => {})
  const pickColor = (now: string | undefined, use: (value: string) => void) => {
    if (!color.current) return
    coloring.current = use
    color.current.value =
      now ?? (isHexColor(w.accent) ? w.accent : "#777777")
    color.current.click()
  }

  const nodes = w.nodes ?? []
  const waiting = w.tasks.filter((t) => t.done && t.submission === "pending")
  // A filter that has nothing left to do must not keep hiding tickets.
  const byLabel = w.labels.some((l) => l.id === label) ? label : ""
  const onlyUnsent = unsent && waiting.length > 0
  const visible = w.tasks.filter(
    (t) =>
      t.title.toLowerCase().includes(query.toLowerCase()) &&
      (!byLabel || t.labels.includes(byLabel)) &&
      (!onlyUnsent || (t.done && t.submission === "pending"))
  )
  const at = visible.find((t) => t.id === cursor)

  // The arrow keys walk from ticket to ticket instead of scrolling: Enter
  // opens one, Space completes it, Shift with left or right moves it a column.
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    const target = e.target as HTMLElement
    if (
      e.ctrlKey ||
      e.metaKey ||
      e.altKey ||
      target.closest("input,textarea,select,[contenteditable=true],[role=menu]")
    )
      return
    const step = {
      ArrowLeft: "left",
      ArrowRight: "right",
      ArrowUp: "up",
      ArrowDown: "down",
    }[e.key] as "left" | "right" | "up" | "down" | undefined
    if (step) {
      e.preventDefault()
      if (e.shiftKey && at && (step === "left" || step === "right")) {
        const to =
          w.columns[w.columns.indexOf(at.column) + (step === "left" ? -1 : 1)]
        if (to) change((w) => updateTask(w, at.id, { column: to }))
        return
      }
      const next = boardNeighbour(w.columns, visible, at?.id, step)
      if (!next) return
      setCursor(next)
      document
        .querySelector(`[data-ticket="${next}"]`)
        ?.scrollIntoView({ block: "nearest", inline: "nearest" })
      return
    }
    if (!at || target.closest("button,a")) return
    if (e.key === "Enter") {
      e.preventDefault()
      onOpen(at.id)
    } else if (e.key === " ") {
      e.preventDefault()
      change((w) => updateTask(w, at.id, { done: !at.done }))
    }
  }

  const columnMenu = (column: string): MenuItem[] => {
    const fallback = w.columns.find((c) => c !== column)
    const completes = isDoneColumn(w, column)
    return [
      { label: "Rename", icon: "rename", onSelect: () => setRenaming(column) },
      {
        label: "Color",
        icon: "circle",
        onSelect: () =>
          pickColor(w.columnColors?.[column], (value) =>
            change((w) => setColumnColor(w, column, value))
          ),
      },
      {
        label: "Completes tickets",
        icon: "done",
        checked: completes,
        title: "Tickets moved here are completed",
        onSelect: () =>
          void change((w) => setDoneColumn(w, column, !completes)),
      },
      ...nodes.map((node, i) => {
        const on = node.columns.includes(column)
        return {
          label: node.name,
          icon: "feature" as const,
          checked: on,
          apart: i === 0,
          onSelect: () => void change((w) => connectNode(w, node.id, column, !on)),
        }
      }),
      {
        label: "Delete",
        icon: "delete",
        danger: true,
        apart: true,
        disabled: !fallback,
        title: fallback ? `Its tickets move to ${fallback}` : undefined,
        onSelect: () =>
          void change(
            (w) => deleteColumn(w, column),
            `Column deleted. Its tickets are in ${fallback}.`
          ),
      },
    ]
  }

  return (
    <section
      className={styles.view}
      tabIndex={-1}
      data-keys
      aria-label="Tickets"
      onKeyDown={onKeyDown}
    >
      <div className={styles.toolbar}>
        <label className={styles.search}>
          <Icon name="search" size={15} />
          <input
            type="search"
            aria-label="Search tickets"
            placeholder="Search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        {w.labels.length > 0 && (
          <select
            aria-label="Filter by label"
            value={byLabel}
            onChange={(e) => setLabel(e.target.value)}
          >
            <option value="">All labels</option>
            {w.labels.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        )}
        {waiting.length > 0 && (
          <button aria-pressed={onlyUnsent} onClick={() => setUnsent(!onlyUnsent)}>
            Not submitted <small>{waiting.length}</small>
          </button>
        )}
        <Menu
          label="Board options"
          className={styles.more}
          items={[
            {
              label: "New progress node",
              icon: "feature",
              title: "Combines the progress of several columns",
              onSelect: () => setNaming(true),
            },
          ]}
        >
          <Icon name="more" />
        </Menu>
      </div>

      {(nodes.length > 0 || naming) && (
        <div className={styles.nodes}>
          {nodes.map((node) => {
            const all = nodeProgress(w, node)
            const connected = nodeColumns(w, node)
            return (
              <div
                key={node.id}
                className={styles.node}
                style={
                  { "--bar": node.color ?? "var(--alpha-accent)" } as CSSProperties
                }
              >
                {renaming === node.id ? (
                  <NameField
                    value={node.name}
                    label={`Rename ${node.name}`}
                    onDone={(name) => {
                      setRenaming(null)
                      if (name) change((w) => updateNode(w, node.id, { name }))
                    }}
                  />
                ) : (
                  <h3 onDoubleClick={() => setRenaming(node.id)}>{node.name}</h3>
                )}
                <strong>{all.percent}%</strong>
                <Menu
                  label={`${node.name} options`}
                  className={styles.more}
                  items={[
                    {
                      label: "Rename",
                      icon: "rename",
                      onSelect: () => setRenaming(node.id),
                    },
                    {
                      label: "Color",
                      icon: "circle",
                      onSelect: () =>
                        pickColor(node.color, (value) =>
                          change((w) => updateNode(w, node.id, { color: value }))
                        ),
                    },
                    ...w.columns.map((column, i) => ({
                      label: column,
                      icon: "columns" as const,
                      apart: i === 0,
                      checked: node.columns.includes(column),
                      onSelect: () =>
                        void change((w) =>
                          connectNode(
                            w,
                            node.id,
                            column,
                            !node.columns.includes(column)
                          )
                        ),
                    })),
                    {
                      label: "Delete",
                      icon: "delete",
                      danger: true,
                      apart: true,
                      onSelect: () =>
                        void change((w) => deleteNode(w, node.id), "Node deleted."),
                    },
                  ]}
                >
                  <Icon name="more" size={16} />
                </Menu>
                <div
                  className={styles.segments}
                  role="img"
                  aria-label={`${node.name}: ${all.percent}% of ${connected.join(", ") || "no columns"}`}
                >
                  {connected.map((column) => {
                    const part = columnProgress(w, column)
                    if (!part.total) return null
                    return (
                      <i
                        key={column}
                        title={`${column}: ${part.percent}%`}
                        style={
                          {
                            flexGrow: part.total,
                            ...(w.columnColors?.[column]
                              ? { "--bar": w.columnColors[column] }
                              : {}),
                          } as CSSProperties
                        }
                      >
                        <b style={{ width: `${part.percent}%` }} />
                      </i>
                    )
                  })}
                </div>
              </div>
            )
          })}
          {naming && (
            <form
              className={styles.node}
              onSubmit={(e) => {
                e.preventDefault()
                const name = typedIn(e, "node")
                if (name && change((w) => addNode(w, name))) setNaming(false)
              }}
            >
              <input
                name="node"
                autoFocus
                className={styles.name}
                aria-label="Node name"
                placeholder="Node name"
                onBlur={() => setNaming(false)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setNaming(false)
                }}
              />
            </form>
          )}
        </div>
      )}

      <div className={styles.board}>
        {w.columns.map((column) => {
          const progress = columnProgress(w, column)
          const tickets = visible.filter((t) => t.column === column)
          const completes = isDoneColumn(w, column)
          return (
            <div
              key={column}
              className={styles.column}
              data-live={`column:${column}`}
              data-drop={dropping === column || undefined}
              style={
                {
                  "--bar": w.columnColors?.[column] ?? "var(--alpha-accent)",
                } as CSSProperties
              }
              onDragOver={(e) => {
                e.preventDefault()
                if (dropping !== column) setDropping(column)
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null))
                  setDropping(null)
              }}
              onDrop={(e) => {
                e.preventDefault()
                setDropping(null)
                const id = e.dataTransfer.getData("text/plain")
                if (w.tasks.some((t) => t.id === id && t.column !== column))
                  change((w) => updateTask(w, id, { column }))
              }}
            >
              <div className={styles.head}>
                {completes && (
                  <span title="Completes tickets">
                    <Icon name="done" size={15} />
                  </span>
                )}
                {renaming === column ? (
                  <NameField
                    value={column}
                    label={`Rename ${column}`}
                    onDone={(name) => {
                      setRenaming(null)
                      if (name) change((w) => renameColumn(w, column, name))
                    }}
                  />
                ) : (
                  <h2 onDoubleClick={() => setRenaming(column)}>{column}</h2>
                )}
                {tickets.length > 0 && <small>{tickets.length}</small>}
                <Menu
                  label={`${column} options`}
                  className={styles.more}
                  items={columnMenu(column)}
                >
                  <Icon name="more" size={16} />
                </Menu>
              </div>
              {progress.total > 0 && !completes && (
                // One part for each ticket, filled as far as it has come.
                <div
                  className={styles.segments}
                  role="img"
                  title={`${progress.percent}%`}
                  aria-label={`${column}: ${progress.percent}% complete`}
                >
                  {progress.tasks.map((t) => (
                    <i key={t.id}>
                      <b style={{ width: `${t.progress * 100}%` }} />
                    </i>
                  ))}
                </div>
              )}
              <div
                className={styles.tickets}
                role="region"
                aria-label={`Tickets in ${column}`}
                tabIndex={0}
              >
                {tickets.map((t) => {
                  const steps = t.checklist ?? []
                  const files = ticketFiles(w, t.id).length
                  const labels = w.labels.filter((l) => t.labels.includes(l.id))
                  const here = people.filter((p) => p.ticket === t.id)
                  const more =
                    steps.length > 0 ||
                    t.comments.length > 0 ||
                    files > 0 ||
                    t.submission !== "none" ||
                    here.length > 0
                  return (
                    <article
                      key={t.id}
                      className={styles.card}
                      data-ticket={t.id}
                      data-done={t.done || undefined}
                      data-cursor={t.id === cursor ? "" : undefined}
                      onPointerDown={() => setCursor(t.id)}
                      onClick={(e) => {
                        if (!(e.target as HTMLElement).closest("button"))
                          onOpen(t.id)
                      }}
                      draggable
                      onDragStart={(e) =>
                        e.dataTransfer.setData("text/plain", t.id)
                      }
                    >
                      <button
                        className={styles.complete}
                        role="checkbox"
                        aria-checked={t.done}
                        aria-label={`Complete ${t.title}`}
                        title={t.done ? "Reopen" : "Complete"}
                        onClick={() =>
                          change((w) => updateTask(w, t.id, { done: !t.done }))
                        }
                      >
                        <Icon name="check" size={11} />
                      </button>
                      <button
                        className={styles.title}
                        onClick={() => onOpen(t.id)}
                      >
                        {t.title}
                      </button>
                      {labels.length > 0 && (
                        <div className={styles.labels}>
                          {labels.map((l) => (
                            <span
                              key={l.id}
                              style={{ "--label": l.color } as CSSProperties}
                            >
                              {l.name}
                            </span>
                          ))}
                        </div>
                      )}
                      {more && (
                        <div className={styles.counts}>
                          {steps.length > 0 && (
                            <span title="Steps">
                              <Icon name="checklist" size={13} />
                              {steps.filter((item) => item.done).length}/
                              {steps.length}
                            </span>
                          )}
                          {t.comments.length > 0 && (
                            <span title="Comments">
                              <Icon name="comment" size={13} />
                              {t.comments.length}
                            </span>
                          )}
                          {files > 0 && (
                            <span title="Files">
                              <Icon name="clip" size={13} />
                              {files}
                            </span>
                          )}
                          {t.submission !== "none" && (
                            <span>
                              <Icon
                                name={t.submission === "submitted" ? "check" : "send"}
                                size={13}
                              />
                              {t.submission === "submitted"
                                ? "Submitted"
                                : "Not submitted"}
                            </span>
                          )}
                          {here.length > 0 && (
                            <span
                              className={styles.here}
                              title={`${here.map((p) => p.name).join(", ")} here`}
                            >
                              {here.map((p) => (
                                <Avatar
                                  key={p.id}
                                  name={p.name}
                                  color={p.color}
                                  size="small"
                                />
                              ))}
                            </span>
                          )}
                        </div>
                      )}
                    </article>
                  )
                })}
              </div>
              <form
                className={styles.new}
                onSubmit={(e) => {
                  e.preventDefault()
                  const form = e.currentTarget
                  const title = typedIn(e, "title")
                  if (title && change((w) => addTask(w, title, column)))
                    form.reset()
                }}
              >
                <Icon name="plus" size={14} />
                <input
                  name="title"
                  data-primary=""
                  autoComplete="off"
                  aria-label={`New ticket in ${column}`}
                  placeholder="New ticket"
                />
              </form>
            </div>
          )
        })}
        <form
          className={styles.newColumn}
          onSubmit={(e) => {
            e.preventDefault()
            const form = e.currentTarget
            const name = typedIn(e, "column")
            if (name && change((w) => addColumn(w, name))) form.reset()
          }}
        >
          <Icon name="plus" size={14} />
          <input
            name="column"
            autoComplete="off"
            aria-label="New column"
            placeholder="New column"
          />
        </form>
      </div>
      <input
        ref={color}
        type="color"
        className={styles.color}
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => coloring.current(e.target.value)}
      />
    </section>
  )
}
