"use client"

// Balance tables: the numbers a game is tuned with. Type them, fill a column
// along a curve or work it out with a formula, and see the curves underneath.
// The tables leave as JSON or CSV, the way a game reads them.
import { useRef, useState } from "react"
import type { Workspace } from "@/lib/alpha"
import {
  addRow,
  addTable,
  addTableColumn,
  computeTable,
  CURVES,
  curveValues,
  deleteTable,
  fillColumn,
  formulaName,
  parseCell,
  pasteCells,
  setCell,
  tableCsv,
  tableFromCsv,
  tableJson,
  updateColumn,
  updateTable,
  type BalanceColumn,
  type BalanceTable,
  type Computed,
  type CurveKind,
} from "@/lib/balance"
import { download } from "@/lib/file-store"
import {
  Choice,
  NumberField,
  plural,
  Section,
  TextField,
  useBox,
  type Change,
} from "./game-parts"
import Menu from "./Menu"
import styles from "./game.module.css"

type Props = {
  w: Workspace
  change: Change
  /** The table being edited; the first one when it is not there. */
  tableId: string | null
  onTable: (id: string | null) => void
  notify: (message: string) => void
}

const freeName = (w: Workspace, base: string) => {
  const taken = (w.tables ?? []).map((t) => t.name.toLowerCase())
  if (!taken.includes(base.toLowerCase())) return base
  for (let n = 2; ; n++)
    if (!taken.includes(`${base} ${n}`.toLowerCase())) return `${base} ${n}`
}

export default function BalanceView(props: Props) {
  const { w, change, tableId, onTable, notify } = props
  const tables = w.tables ?? []
  const table = tables.find((t) => t.id === tableId) ?? tables[0]
  const create = (name: string, contents?: ReturnType<typeof tableFromCsv>) => {
    let id = ""
    if (
      change((current) => {
        const made = addTable(current, freeName(current, name), contents)
        id = made.id
        return made.workspace
      })
    )
      onTable(id)
  }
  const take = async (file: File | undefined) => {
    if (!file) return
    try {
      create(
        file.name.replace(/\.[^.]+$/, "") || "Table",
        tableFromCsv(await file.text())
      )
    } catch (error) {
      notify(
        error instanceof Error ? error.message : "That file could not be read."
      )
    }
  }
  const importer = (plain?: boolean) => (
    <label className={styles.pick} data-plain={plain ? "" : undefined}>
      Import CSV…
      <input
        type="file"
        accept=".csv,.tsv,.txt,text/csv"
        onChange={(e) => {
          void take(e.target.files?.[0])
          e.target.value = ""
        }}
      />
    </label>
  )
  if (!table)
    return (
      <section className={styles.view}>
        <div className={styles.empty}>
          <h1>Balance the numbers</h1>
          <span>
            Damage, health, prices, experience per level: in a table, with
            formulas and curves, and a chart that shows where it stops being
            fair. Export it as JSON or CSV for the game to read.
          </span>
          <div className={styles.row}>
            <button className={styles.primary} onClick={() => create("Levels")}>
              New table
            </button>
            {importer(true)}
          </div>
        </div>
      </section>
    )
  return (
    <TableEditor
      key={table.id}
      {...props}
      table={table}
      onCreate={() => create("Table")}
      importer={importer(true)}
    />
  )
}

function TableEditor({
  w,
  change,
  table,
  onTable,
  onCreate,
  importer,
  notify,
}: Props & {
  table: BalanceTable
  onCreate: () => void
  importer: React.ReactNode
}) {
  const [chosen, setChosen] = useState<string | null>(null)
  const grid = useRef<HTMLTableElement>(null)
  const values = computeTable(table)
  const column = table.columns.find((c) => c.id === chosen)
  const fileName = table.name.replace(/[\\/:*?"<>|]+/g, "-")

  const addColumn = () => {
    const taken = table.columns.map((c) => formulaName(c.name))
    let n = table.columns.length + 1
    while (taken.includes(`column_${n}`)) n++
    let id = ""
    change((current) => {
      const next = addTableColumn(current, table.id, `Column ${n}`)
      id = next.tables!.find((t) => t.id === table.id)!.columns.at(-1)!.id
      return next
    })
    setChosen(id)
  }
  /** Puts the keyboard in a cell; formula cells are passed over. */
  const goTo = (row: number, columnId: string) =>
    grid.current
      ?.querySelector<HTMLInputElement>(`[data-cell="${row}:${columnId}"]`)
      ?.focus()

  return (
    <section className={styles.view}>
      <div className={styles.bar} role="toolbar" aria-label="Balance tables">
        <select
          aria-label="Table"
          value={table.id}
          onChange={(e) => onTable(e.target.value)}
        >
          {(w.tables ?? []).map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <button onClick={onCreate}>+ Table</button>
        {importer}
        <span className={styles.grow} />
        <Menu
          label="Export the table"
          items={[
            {
              label: "Download JSON",
              onSelect: () =>
                download(
                  `${fileName}.json`,
                  new Blob([tableJson(table)], { type: "application/json" })
                ),
            },
            {
              label: "Download CSV",
              onSelect: () =>
                download(
                  `${fileName}.csv`,
                  new Blob([tableCsv(table)], { type: "text/csv" })
                ),
            },
            {
              label: "Copy JSON",
              onSelect: () =>
                void navigator.clipboard.writeText(tableJson(table)).then(
                  () => notify("Copied the table as JSON."),
                  () => notify("The browser did not allow copying.")
                ),
            },
          ]}
        >
          Export ▾
        </Menu>
      </div>
      <div className={styles.body}>
        <div className={styles.main}>
          <div className={styles.tableWrap}>
            <table className={styles.table} ref={grid}>
              <thead>
                <tr>
                  <th aria-label="Row" />
                  {table.columns.map((c) => (
                    <th key={c.id} scope="col">
                      <button
                        aria-pressed={chosen === c.id}
                        title={
                          c.formula ? `= ${c.formula}` : "Edit this column"
                        }
                        onClick={() => setChosen(chosen === c.id ? null : c.id)}
                      >
                        {c.name}
                        {c.formula && <small>ƒ</small>}
                      </button>
                    </th>
                  ))}
                  <th>
                    <button onClick={addColumn}>+ Column</button>
                  </th>
                </tr>
              </thead>
              <tbody>
                {table.rows.map((row, i) => (
                  <tr key={row.id}>
                    <td>
                      <button
                        className={styles.rowButton}
                        aria-label={`Delete row ${i + 1}`}
                        title={`Delete row ${i + 1}`}
                        onClick={() =>
                          change(
                            (current) =>
                              updateTable(current, table.id, {
                                rows: table.rows.filter((r) => r.id !== row.id),
                              }),
                            `Deleted row ${i + 1}. Ctrl+Z brings it back.`
                          )
                        }
                      >
                        <span>{i + 1}</span>
                        <i>×</i>
                      </button>
                    </td>
                    {table.columns.map((c) => {
                      const cell = values[i][c.id]
                      return (
                        <td key={c.id}>
                          {c.formula ? (
                            <span
                              className={styles.computed}
                              data-error={cell.error ? "" : undefined}
                              title={cell.error ?? `= ${c.formula}`}
                            >
                              {cell.error ? "#ERR" : cell.value}
                            </span>
                          ) : (
                            <CellInput
                              cell={`${i}:${c.id}`}
                              label={`${c.name}, row ${i + 1}`}
                              value={cell.value}
                              onSave={(value) =>
                                change((current) =>
                                  setCell(
                                    current,
                                    table.id,
                                    row.id,
                                    c.id,
                                    value
                                  )
                                )
                              }
                              onMove={(by) => goTo(i + by, c.id)}
                              onPaste={(text) =>
                                change((current) =>
                                  pasteCells(
                                    current,
                                    table.id,
                                    row.id,
                                    c.id,
                                    text
                                  )
                                )
                              }
                            />
                          )}
                        </td>
                      )
                    })}
                  </tr>
                ))}
                <tr>
                  <td />
                  <td colSpan={table.columns.length + 1}>
                    <button
                      className={styles.rowButton}
                      data-add=""
                      onClick={() =>
                        change((current) => addRow(current, table.id))
                      }
                    >
                      + Row
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <Chart table={table} values={values} />
        </div>
        <aside className={styles.side}>
          {column ? (
            <ColumnPanel
              key={column.id}
              {...{ change, table, column }}
              onClose={() => setChosen(null)}
            />
          ) : (
            <>
              <Section title="Table">
                <TextField
                  label="Name of the table"
                  required
                  value={table.name}
                  onSave={(name) =>
                    change((current) =>
                      updateTable(current, table.id, { name })
                    )
                  }
                />
                <small>
                  {plural(table.rows.length, "row")},{" "}
                  {plural(table.columns.length, "column")}
                </small>
                <p>
                  Click a column&apos;s name to rename it, give it a formula or
                  fill it along a curve. Cells copied from a spreadsheet can be
                  pasted in.
                </p>
              </Section>
              <div className={styles.section}>
                <button
                  className={styles.danger}
                  onClick={() => {
                    if (
                      change(
                        (current) => deleteTable(current, table.id),
                        `Deleted "${table.name}". Ctrl+Z brings it back.`
                      )
                    )
                      onTable(null)
                  }}
                >
                  Delete table
                </button>
              </div>
            </>
          )}
        </aside>
      </div>
    </section>
  )
}

/** A cell that is saved when it is left; Enter and the arrows go up and down. */
function CellInput({
  cell,
  label,
  value,
  onSave,
  onMove,
  onPaste,
}: {
  cell: string
  label: string
  value: string | number
  onSave: (value: string | number) => void
  onMove: (by: number) => void
  onPaste: (text: string) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <input
      data-cell={cell}
      data-number={typeof value === "number" ? "" : undefined}
      aria-label={label}
      value={draft ?? String(value)}
      onFocus={(e) => e.target.select()}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft !== null && draft !== String(value)) onSave(parseCell(draft))
        setDraft(null)
      }}
      onPaste={(e) => {
        const text = e.clipboardData.getData("text/plain")
        // One value is pasted as text; a block of cells fills the table.
        if (!/[\t\n]/.test(text.trim())) return
        e.preventDefault()
        setDraft(null)
        onPaste(text)
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === "ArrowDown") onMove(1)
        else if (e.key === "ArrowUp") onMove(-1)
        else if (e.key === "Escape") setDraft(null)
        else return
        e.preventDefault()
        // Escape only drops what was typed.
        if (e.key === "Escape") e.stopPropagation()
      }}
    />
  )
}

// ---- One column ------------------------------------------------------------

function ColumnPanel({
  change,
  table,
  column,
  onClose,
}: {
  change: Change
  table: BalanceTable
  column: BalanceColumn
  onClose: () => void
}) {
  const numbers = table.rows
    .map((row) => row.cells[column.id])
    .filter((cell) => typeof cell === "number")
  const [curve, setCurve] = useState<CurveKind>("linear")
  const [from, setFrom] = useState(numbers[0] ?? 10)
  const [to, setTo] = useState(numbers.length > 1 ? numbers.at(-1)! : 100)
  const [digits, setDigits] = useState(0)
  const others = table.columns.filter((c) => c.id !== column.id)
  const index = table.columns.indexOf(column)
  const reorder = (by: number) => {
    const columns = [...table.columns]
    columns.splice(index, 1)
    columns.splice(index + by, 0, column)
    change((current) => updateTable(current, table.id, { columns }))
  }
  return (
    <>
      <Section title="Column">
        <div className={styles.item}>
          <TextField
            label="Name of the column"
            required
            value={column.name}
            onSave={(name) =>
              change((current) =>
                updateColumn(current, table.id, column.id, { name })
              )
            }
          />
          <button
            className={styles.remove}
            aria-label="Close"
            title="Close"
            onClick={onClose}
          >
            ×
          </button>
        </div>
        <div className={styles.row}>
          <button disabled={index === 0} onClick={() => reorder(-1)}>
            ← Move
          </button>
          <button
            disabled={index === table.columns.length - 1}
            onClick={() => reorder(1)}
          >
            Move →
          </button>
          <button
            className={styles.danger}
            disabled={table.columns.length < 2}
            onClick={() => {
              if (
                change(
                  (current) =>
                    updateTable(current, table.id, { columns: others }),
                  `Deleted "${column.name}". Ctrl+Z brings it back.`
                )
              )
                onClose()
            }}
          >
            Delete
          </button>
        </div>
      </Section>
      <Section title="Formula">
        <TextField
          label="Formula"
          placeholder={
            others.length
              ? `${formulaName(others[others.length - 1].name)} * 1.5`
              : "row * 10"
          }
          value={column.formula ?? ""}
          onSave={(formula) =>
            change((current) =>
              updateColumn(current, table.id, column.id, { formula })
            )
          }
        />
        <p>
          Use {[...others.map((c) => formulaName(c.name)), "row"].join(", ")},
          with + − * / % ^, and min, max, round, floor, ceil, abs, sqrt, pow,
          log.
        </p>
      </Section>
      <Section title="Fill along a curve">
        <select
          aria-label="Curve"
          value={curve}
          onChange={(e) => setCurve(e.target.value as CurveKind)}
        >
          {CURVES.map((c) => (
            <option key={c.kind} value={c.kind}>
              {c.name}
            </option>
          ))}
        </select>
        <div className={styles.fields}>
          <NumberField
            label="First row"
            step={1}
            value={from}
            onChange={setFrom}
          />
          <NumberField label="Last row" step={1} value={to} onChange={setTo} />
          <NumberField
            label="Decimals"
            min={0}
            max={4}
            value={digits}
            onChange={setDigits}
          />
        </div>
        <button
          disabled={!table.rows.length}
          onClick={() =>
            change((current) =>
              fillColumn(
                current,
                table.id,
                column.id,
                curveValues(curve, from, to, table.rows.length, digits)
              )
            )
          }
        >
          Fill {plural(table.rows.length, "row")}
        </button>
        {column.formula && <small>This replaces the formula.</small>}
      </Section>
    </>
  )
}

// ---- The chart -------------------------------------------------------------

const SLOTS = 4
const HEIGHT = 200
const EDGE = { left: 52, right: 92, top: 10, bottom: 22 }

const clip = (name: string, length: number) =>
  name.length > length ? `${name.slice(0, length - 1).trimEnd()}…` : name

/** Round steps from low to high, about `count` of them. */
function ticks(low: number, high: number, count = 4) {
  const raw = (high - low) / count
  const size = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].find((n) => n * size >= raw)! * size
  const found: number[] = []
  for (let n = Math.floor(low / step); n * step < high + step * 0.999; n++)
    found.push(Number((n * step).toPrecision(12)))
  return found
}
const short = (value: number) =>
  Math.abs(value) >= 10000
    ? value.toLocaleString("en", {
        notation: "compact",
        maximumFractionDigits: 1,
      })
    : value.toLocaleString("en", { maximumFractionDigits: 2 })

function Chart({
  table,
  values,
}: {
  table: BalanceTable
  values: Record<string, Computed>[]
}) {
  const [plot, box] = useBox<HTMLDivElement>()
  const [growth, setGrowth] = useState(false)
  const [at, setAt] = useState<number | null>(null)
  const numberIn = (row: number, id: string) => {
    const value = values[row]?.[id]?.value
    return typeof value === "number" ? value : null
  }
  // The first column names the rows, unless it is the only thing to draw.
  const [first, ...rest] = table.columns
  const numeric = (rest.length ? rest : table.columns).filter(
    (c) => values.filter((_, i) => numberIn(i, c.id) !== null).length > 1
  )
  // Which column has which color. A column keeps its color while others come
  // and go; a fifth has to wait for a free one.
  const [picked, setPicked] = useState<(string | null)[] | null>(null)
  const slots =
    picked ?? Array.from({ length: SLOTS }, (_, i) => numeric[i]?.id ?? null)
  const series = slots.flatMap((id, slot) => {
    const column = numeric.find((c) => c.id === id)
    if (!column) return []
    const raw = values.map((_, i) => numberIn(i, column.id))
    const base = raw.find((value) => value !== null && value !== 0)
    if (growth && base === undefined) return []
    return [
      {
        column,
        color: `var(--series-${slot + 1})`,
        points: growth ? raw.map((v) => (v === null ? null : v / base!)) : raw,
      },
    ]
  })
  if (!numeric.length) return null
  const toggle = (id: string) => {
    const next = [...slots]
    const slot = next.indexOf(id)
    if (slot >= 0) next[slot] = null
    else {
      // A slot whose column has since gone is free too.
      const free = next.findIndex((s) => !numeric.some((c) => c.id === s))
      if (free < 0) return
      next[free] = id
    }
    setPicked(next)
  }
  const full = series.length >= SLOTS

  const all = series.flatMap((s) => s.points.filter((v) => v !== null))
  const marks = all.length
    ? ticks(Math.min(0, ...all), Math.max(0, ...all) || 1)
    : [0, 1]
  const low = marks[0]
  const high = marks[marks.length - 1]
  const width = Math.max(220, box.width)
  const across = width - EDGE.left - EDGE.right
  const count = table.rows.length
  const x = (row: number) =>
    EDGE.left + (count > 1 ? (row / (count - 1)) * across : 0)
  const y = (value: number) =>
    EDGE.top +
    (1 - (value - low) / (high - low)) * (HEIGHT - EDGE.top - EDGE.bottom)
  const rowName = (row: number) =>
    String((rest.length ? values[row]?.[first.id]?.value : "") || row + 1)
  const every = Math.max(
    1,
    Math.ceil(count / Math.max(2, Math.floor(across / 64)))
  )
  const show = (value: number) => (growth ? `${short(value)}×` : short(value))

  // Names at the ends of the lines, where they have room.
  const ends = series
    .flatMap((s) => {
      const last = s.points.findLastIndex((v) => v !== null)
      return last < 0 ? [] : [{ ...s, last, top: y(s.points[last]!) }]
    })
    .toSorted((a, b) => a.top - b.top)
  const named = new Set<string>()
  let used = -Infinity
  for (const end of ends)
    if (end.top - used >= 13 && end.last === count - 1) {
      named.add(end.column.id)
      used = end.top
    }
  const row = at === null ? null : Math.min(at, count - 1)
  return (
    <div className={styles.chart}>
      <div className={styles.chartHead}>
        {numeric.map((c) => {
          const slot = slots.indexOf(c.id)
          return (
            <label
              key={c.id}
              className={styles.legend}
              title={
                slot < 0 && full
                  ? `${SLOTS} lines at most. Turn one off first.`
                  : undefined
              }
            >
              <input
                type="checkbox"
                checked={slot >= 0}
                disabled={slot < 0 && full}
                onChange={() => toggle(c.id)}
              />
              <i
                style={{
                  background:
                    slot >= 0 ? `var(--series-${slot + 1})` : "var(--line)",
                }}
              />
              {c.name}
            </label>
          )
        })}
        <span className={styles.grow} />
        <Choice
          label="What the chart shows"
          value={growth ? "growth" : "values"}
          onChange={(next) => setGrowth(next === "growth")}
          options={[
            { value: "values", label: "Values" },
            {
              value: "growth",
              label: "Growth",
              title:
                "Each line as a multiple of its first value, to compare how fast they grow",
            },
          ]}
        />
      </div>
      <div className={styles.plot} ref={plot}>
        <svg
          height={HEIGHT}
          viewBox={`0 0 ${width} ${HEIGHT}`}
          role="img"
          tabIndex={0}
          aria-label={`Line chart of ${series.map((s) => s.column.name).join(", ") || "nothing yet"} over ${plural(count, "row")}. The numbers are in the table above.`}
          onPointerMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect()
            const over = ((e.clientX - rect.left) / rect.width) * width
            setAt(
              Math.max(
                0,
                Math.min(
                  count - 1,
                  Math.round(((over - EDGE.left) / across) * (count - 1))
                )
              )
            )
          }}
          onPointerLeave={() => setAt(null)}
          onBlur={() => setAt(null)}
          onKeyDown={(e) => {
            const by =
              e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0
            if (!by) return
            e.preventDefault()
            setAt(
              Math.max(
                0,
                Math.min(count - 1, (row ?? (by > 0 ? -1 : count)) + by)
              )
            )
          }}
        >
          {marks.map((mark) => (
            <g key={mark}>
              <line
                className={styles.gridLine}
                x1={EDGE.left}
                x2={width - EDGE.right}
                y1={y(mark)}
                y2={y(mark)}
              />
              <text x={EDGE.left - 8} y={y(mark) + 3} textAnchor="end">
                {show(mark)}
              </text>
            </g>
          ))}
          {table.rows.map(
            (r, i) =>
              i % every === 0 && (
                <text key={r.id} x={x(i)} y={HEIGHT - 5} textAnchor="middle">
                  {clip(rowName(i), 10)}
                </text>
              )
          )}
          {row !== null && (
            <line
              className={styles.crosshair}
              x1={x(row)}
              x2={x(row)}
              y1={EDGE.top}
              y2={HEIGHT - EDGE.bottom}
            />
          )}
          {series.map((s) => (
            <path
              key={s.column.id}
              d={s.points
                .map((value, i) =>
                  value === null
                    ? ""
                    : `${i && s.points[i - 1] !== null ? "L" : "M"}${x(i)} ${y(value)}`
                )
                .join("")}
              fill="none"
              stroke={s.color}
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ))}
          {series.map((s) => {
            const i = row ?? s.points.findLastIndex((v) => v !== null)
            const value = s.points[i]
            return value === null || value === undefined ? null : (
              <circle
                key={s.column.id}
                cx={x(i)}
                cy={y(value)}
                r={4}
                fill={s.color}
                stroke="var(--background)"
                strokeWidth={2}
              />
            )
          })}
          {ends.map(
            (end) =>
              named.has(end.column.id) && (
                <text
                  key={end.column.id}
                  x={width - EDGE.right + 10}
                  y={end.top + 3}
                >
                  {clip(end.column.name, 12)}
                </text>
              )
          )}
        </svg>
        {row !== null && series.length > 0 && (
          <div
            className={styles.tip}
            style={
              x(row) > width / 2
                ? { right: width - x(row) + 12 }
                : { left: x(row) + 12 }
            }
          >
            <strong>
              {/* "Level 5", but just "Grunt". */}
              {!/^[\d.-]+$/.test(rowName(row))
                ? ""
                : first && rest.length
                  ? `${first.name} `
                  : "Row "}
              {rowName(row)}
            </strong>
            {series.map((s) => {
              const value = s.points[row]
              return (
                <span key={s.column.id}>
                  <i style={{ background: s.color }} />
                  {s.column.name}
                  <b>
                    {value === null || value === undefined ? "–" : show(value)}
                  </b>
                </span>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
