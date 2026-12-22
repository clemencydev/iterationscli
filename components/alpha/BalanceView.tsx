"use client"

// Tables: small spreadsheets for anything that is numbers. A column is typed
// in, calculated from the others, or filled in steps; a click on its name says
// which. A chart can be shown underneath, and tables leave as JSON or CSV.
import { useEffect, useRef, useState } from "react"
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
  TABLE_STARTERS,
  tableCsv,
  tableFromCsv,
  tableJson,
  updateColumn,
  updateTable,
  type BalanceColumn,
  type BalanceTable,
  type Computed,
  type CurveKind,
  type TableContents,
} from "@/lib/balance"
import { download } from "@/lib/file-store"
import {
  Choice,
  NumberField,
  plural,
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
  const picker = useRef<HTMLInputElement>(null)
  const create = (name: string, contents: TableContents) => {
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
  const [blank, ...examples] = TABLE_STARTERS
  return (
    <section className={styles.view}>
      <input
        ref={picker}
        type="file"
        hidden
        accept=".csv,.tsv,.txt,text/csv"
        onChange={(e) => {
          void take(e.target.files?.[0])
          e.target.value = ""
        }}
      />
      {table ? (
        <>
          <div className={styles.tableTabs}>
            <div role="group" aria-label="Your tables">
              {tables.map((t) => (
                <button
                  key={t.id}
                  aria-pressed={t.id === table.id}
                  onClick={() => onTable(t.id)}
                >
                  {t.name}
                </button>
              ))}
            </div>
            <Menu
              label="New table"
              align="start"
              items={[
                {
                  label: "Empty table",
                  onSelect: () => create(blank.name, blank),
                },
                ...examples.map((starter) => ({
                  label: `Example: ${starter.name}`,
                  title: starter.about,
                  onSelect: () => create(starter.name, starter),
                })),
                {
                  label: "From a CSV file…",
                  onSelect: () => picker.current?.click(),
                },
              ]}
            >
              + New table
            </Menu>
          </div>
          <TableEditor key={table.id} {...props} table={table} />
        </>
      ) : (
        <div className={styles.empty}>
          <h1>No tables yet</h1>
          <span>
            A table is a small spreadsheet for prices, a budget, or the stats in
            a game. Columns can do the maths for you.
          </span>
          <button
            className={styles.primary}
            onClick={() => create(blank.name, blank)}
          >
            + New table
          </button>
          <span>Or open an example and change it:</span>
          <div className={styles.starters}>
            {examples.map((starter) => (
              <button
                key={starter.id}
                onClick={() => create(starter.name, starter)}
              >
                <strong>{starter.name}</strong>
                <small>{starter.about}</small>
              </button>
            ))}
          </div>
          <button
            className={styles.quiet}
            onClick={() => picker.current?.click()}
          >
            Import a CSV file…
          </button>
        </div>
      )}
    </section>
  )
}

/** A column being set up, and where its panel hangs. */
type Chosen = { id: string; left: number; top: number }

function TableEditor({
  change,
  table,
  onTable,
  notify,
}: Props & { table: BalanceTable }) {
  const [chosen, setChosen] = useState<Chosen | null>(null)
  const [charted, setCharted] = useState(false)
  const frame = useRef<HTMLDivElement>(null)
  const grid = useRef<HTMLTableElement>(null)
  const values = computeTable(table)
  const column = table.columns.find((c) => c.id === chosen?.id)
  const fileName = table.name.replace(/[\\/:*?"<>|]+/g, "-")
  const heading = (id: string) =>
    grid.current?.querySelector<HTMLElement>(`[data-column="${id}"]`)

  /** Opens a column's panel beside it, so its cells stay in sight. */
  const choose = (id: string) => {
    const button = heading(id)
    const box = frame.current
    if (!button || !box) return
    button.scrollIntoView({ block: "nearest", inline: "nearest" })
    const at = button.getBoundingClientRect()
    const from = box.getBoundingClientRect()
    const right = at.right - from.left + 6
    const left = at.left - from.left - 346
    const beside = right + 348 <= box.clientWidth ? right : left
    setChosen({
      id,
      // No room on either side: under the name instead.
      left: beside >= 8 ? beside : Math.max(8, box.clientWidth - 348),
      top: (beside >= 8 ? at.top : at.bottom + 4) - from.top,
    })
  }
  const addColumn = () => {
    const taken = table.columns.map((c) => formulaName(c.name))
    let n = table.columns.length + 1
    while (taken.includes(`column_${n}`)) n++
    let id = ""
    if (
      change((current) => {
        const next = addTableColumn(current, table.id, `Column ${n}`)
        id = next.tables!.find((t) => t.id === table.id)!.columns.at(-1)!.id
        return next
      })
    )
      requestAnimationFrame(() => choose(id))
  }
  /** Puts the keyboard in a cell. */
  const goTo = (row: number, columnId: string) =>
    grid.current
      ?.querySelector<HTMLInputElement>(`[data-cell="${row}:${columnId}"]`)
      ?.focus()

  return (
    <div className={styles.tableFrame} ref={frame}>
      <div className={styles.tableHead}>
        <TextField
          label="Name of the table"
          className={styles.tableName}
          required
          value={table.name}
          onSave={(name) =>
            change((current) => updateTable(current, table.id, { name }))
          }
        />
        <span className={styles.grow} />
        <button aria-pressed={charted} onClick={() => setCharted(!charted)}>
          {charted ? "Hide chart" : "Show chart"}
        </button>
        <Menu
          label="Download the table"
          items={[
            {
              label: "CSV, for a spreadsheet",
              onSelect: () =>
                download(
                  `${fileName}.csv`,
                  new Blob([tableCsv(table)], { type: "text/csv" })
                ),
            },
            {
              label: "JSON, for code",
              onSelect: () =>
                download(
                  `${fileName}.json`,
                  new Blob([tableJson(table)], { type: "application/json" })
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
          Download ▾
        </Menu>
        <button
          className={styles.quiet}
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
        <p>
          Click a cell to type in it. Click a column&apos;s name to rename it or
          have it calculated.
        </p>
      </div>
      <div className={styles.tableWrap}>
        <table className={styles.table} ref={grid}>
          <thead>
            <tr>
              <th aria-label="Row" />
              {table.columns.map((c) => (
                <th
                  key={c.id}
                  scope="col"
                  data-calculated={c.formula ? "" : undefined}
                >
                  <button
                    data-column={c.id}
                    aria-expanded={chosen?.id === c.id}
                    title="Rename or set up this column"
                    onClick={() =>
                      chosen?.id === c.id ? setChosen(null) : choose(c.id)
                    }
                  >
                    <span>{c.name}</span>
                    <i aria-hidden="true">▾</i>
                    {c.formula && <small>= {c.formula}</small>}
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
                <td>{i + 1}</td>
                {table.columns.map((c) => {
                  const cell = values[i][c.id]
                  return (
                    <td key={c.id} data-calculated={c.formula ? "" : undefined}>
                      {c.formula ? (
                        <button
                          className={styles.computed}
                          data-error={cell.error ? "" : undefined}
                          title={cell.error ?? `Calculated: ${c.formula}`}
                          onClick={() => choose(c.id)}
                        >
                          {cell.error ? "error" : cell.value}
                        </button>
                      ) : (
                        <CellInput
                          cell={`${i}:${c.id}`}
                          label={`${c.name}, row ${i + 1}`}
                          value={cell.value}
                          onSave={(value) =>
                            change((current) =>
                              setCell(current, table.id, row.id, c.id, value)
                            )
                          }
                          onMove={(by, enter) => {
                            // Enter on the last row starts another one.
                            if (enter && i === table.rows.length - 1) {
                              grid.current
                                ?.querySelector<HTMLElement>(":focus")
                                ?.blur()
                              change((current) => addRow(current, table.id))
                              requestAnimationFrame(() => goTo(i + 1, c.id))
                            } else goTo(i + by, c.id)
                          }}
                          onPaste={(text) =>
                            change((current) =>
                              pasteCells(current, table.id, row.id, c.id, text)
                            )
                          }
                        />
                      )}
                    </td>
                  )
                })}
                <td>
                  <button
                    className={styles.rowDelete}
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
                    ×
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <button
          className={styles.rowAdd}
          onClick={() => change((current) => addRow(current, table.id))}
        >
          + Row
        </button>
      </div>
      {charted && <Chart table={table} values={values} />}
      {column && chosen && (
        <ColumnPanel
          key={column.id}
          {...{ change, table, column, values }}
          place={chosen}
          onClose={(back) => {
            setChosen(null)
            if (back) heading(column.id)?.focus()
          }}
        />
      )}
    </div>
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
  onMove: (by: number, enter?: boolean) => void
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
        if (e.key === "Enter") onMove(1, true)
        else if (e.key === "ArrowDown") onMove(1)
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

type Mode = "typed" | "calculated" | "steps"
const MODES: { mode: Mode; name: string; about: string }[] = [
  { mode: "typed", name: "Typed in", about: "You fill in each cell" },
  {
    mode: "calculated",
    name: "Calculated",
    about: "Worked out from the other columns",
  },
  {
    mode: "steps",
    name: "Filled in steps",
    about: "Goes from one number to another down the rows",
  },
]
const SIGNS = [
  ["+", "+"],
  ["-", "−"],
  ["*", "×"],
  ["/", "÷"],
  ["(", "("],
  [")", ")"],
]

function ColumnPanel({
  change,
  table,
  column,
  values,
  place,
  onClose,
}: {
  change: Change
  table: BalanceTable
  column: BalanceColumn
  values: Record<string, Computed>[]
  place: { left: number; top: number }
  /** `back` when the keyboard should return to the column's name. */
  onClose: (back?: boolean) => void
}) {
  const [mode, setMode] = useState<Mode>(
    column.formula ? "calculated" : "typed"
  )
  const [formula, setFormula] = useState(column.formula ?? "")
  const panel = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const others = table.columns.filter((c) => c.id !== column.id)
  // Names and notes cannot be calculated with.
  const usable = others.filter((c) =>
    values.every(
      (row) => row[c.id].value === "" || typeof row[c.id].value === "number"
    )
  )
  const index = table.columns.indexOf(column)

  // A press anywhere else closes it, except on a column's name, which opens
  // that column instead.
  useEffect(() => {
    const press = (e: PointerEvent) => {
      const target = e.target as Element
      if (!panel.current?.contains(target) && !target.closest("[data-column]"))
        onClose()
    }
    document.addEventListener("pointerdown", press)
    return () => document.removeEventListener("pointerdown", press)
  })
  useEffect(() => {
    const name = panel.current?.querySelector("input")
    name?.focus()
    name?.select()
  }, [])

  const reorder = (by: number) => {
    const columns = [...table.columns]
    columns.splice(index, 1)
    columns.splice(index + by, 0, column)
    change((current) => updateTable(current, table.id, { columns }))
  }
  /** Saved as it is typed, so the table shows the answers straight away. */
  const write = (next: string) => {
    setFormula(next)
    change((current) =>
      updateColumn(current, table.id, column.id, { formula: next })
    )
  }
  /** Puts a column or a sign where the text cursor is. */
  const insert = (text: string) => {
    const from = field.current?.selectionStart ?? formula.length
    const to = field.current?.selectionEnd ?? from
    const before = formula.slice(0, from).trimEnd()
    const start = before ? `${before} ${text} ` : `${text} `
    write(start + formula.slice(to).trimStart())
    requestAnimationFrame(() => {
      field.current?.focus()
      field.current?.setSelectionRange(start.length, start.length)
    })
  }
  const pick = (next: Mode) => {
    setMode(next)
    // Typing takes over from the answers that are there.
    if (next === "typed" && column.formula)
      change((current) =>
        fillColumn(
          current,
          table.id,
          column.id,
          values.map((row) => row[column.id].value)
        )
      )
    if (next === "calculated") {
      if (formula) write(formula)
      requestAnimationFrame(() => field.current?.focus())
    }
  }
  const failed = values.find((row) => row[column.id].error)?.[column.id].error
  const example = values[0]?.[column.id]
  return (
    <div
      ref={panel}
      className={styles.columnPanel}
      style={{
        left: place.left,
        top: place.top,
        maxHeight: `calc(100% - ${place.top + 8}px)`,
      }}
      role="dialog"
      aria-label={`Column ${column.name}`}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return
        e.preventDefault()
        e.stopPropagation()
        onClose(true)
      }}
    >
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
          onClick={() => onClose(true)}
        >
          ×
        </button>
      </div>
      <fieldset className={styles.modes}>
        <legend>Its values are</legend>
        {MODES.map((option) => (
          <label key={option.mode}>
            <input
              type="radio"
              name="column-mode"
              checked={mode === option.mode}
              onChange={() => pick(option.mode)}
            />
            <span>
              {option.name}
              <small>{option.about}</small>
            </span>
          </label>
        ))}
      </fieldset>
      {mode === "calculated" && (
        <div className={styles.modeBody}>
          <input
            ref={field}
            aria-label="Calculation"
            placeholder={
              usable.length
                ? `${formulaName(usable.at(-1)!.name)} * 2`
                : "row * 10"
            }
            spellCheck={false}
            value={formula}
            onChange={(e) => write(e.target.value)}
          />
          <div className={styles.chips}>
            {usable.map((c) => (
              <button key={c.id} onClick={() => insert(formulaName(c.name))}>
                {c.name}
              </button>
            ))}
            {SIGNS.map(([sign, shown]) => (
              <button key={sign} onClick={() => insert(sign)}>
                {shown}
              </button>
            ))}
          </div>
          {!column.formula ? (
            <small>Click columns and signs, or type. Numbers work too.</small>
          ) : failed ? (
            <small role="status" data-error="">
              Not right yet: {failed}
            </small>
          ) : (
            example && (
              <small role="status">
                The first row comes to {example.value}
              </small>
            )
          )}
          <details>
            <summary>More it can do</summary>
            <p>
              <code>row</code> is the row&apos;s number, <code>^</code> means to
              the power of, and <code>%</code> gives the remainder. Functions:
              min, max, round, floor, ceil, abs, sqrt, pow, log. For example,{" "}
              <code>round(price * 1.2, 2)</code>.
            </p>
          </details>
        </div>
      )}
      {mode === "steps" && (
        <Steps
          {...{ change, table, column, values }}
          onDone={() => onClose(true)}
        />
      )}
      <div className={styles.columnFoot}>
        <button
          disabled={index === 0}
          title="Move the column left"
          aria-label="Move the column left"
          onClick={() => reorder(-1)}
        >
          ←
        </button>
        <button
          disabled={index === table.columns.length - 1}
          title="Move the column right"
          aria-label="Move the column right"
          onClick={() => reorder(1)}
        >
          →
        </button>
        <span className={styles.grow} />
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
          Delete column
        </button>
      </div>
    </div>
  )
}

/** Fills a column from one number to another; nothing changes until "Fill". */
function Steps({
  change,
  table,
  column,
  values,
  onDone,
}: {
  change: Change
  table: BalanceTable
  column: BalanceColumn
  values: Record<string, Computed>[]
  onDone: () => void
}) {
  const numbers = values
    .map((row) => row[column.id].value)
    .filter((value) => typeof value === "number")
  const [curve, setCurve] = useState<CurveKind>("linear")
  const [from, setFrom] = useState(numbers[0] ?? 10)
  const [to, setTo] = useState(numbers.length > 1 ? numbers.at(-1)! : 100)
  const [digits, setDigits] = useState(0)
  let filled: number[] = []
  let problem = ""
  try {
    filled = curveValues(curve, from, to, table.rows.length, digits)
  } catch (error) {
    problem = error instanceof Error ? error.message : "That does not work."
  }
  return (
    <div className={styles.modeBody}>
      <div className={styles.fields}>
        <NumberField label="First row" value={from} onChange={setFrom} />
        <NumberField label="Last row" value={to} onChange={setTo} />
      </div>
      <div className={styles.curves} role="group" aria-label="How it grows">
        {CURVES.map((c) => (
          <button
            key={c.kind}
            aria-pressed={curve === c.kind}
            onClick={() => setCurve(c.kind)}
          >
            <svg viewBox="-1 -1 34 22" aria-hidden="true">
              <path
                d={curveValues(c.kind, 1, 12, 17, 3)
                  .map(
                    (v, i) =>
                      `${i ? "L" : "M"}${i * 2} ${20 - ((v - 1) / 11) * 20}`
                  )
                  .join("")}
              />
            </svg>
            {c.name}
          </button>
        ))}
      </div>
      <NumberField
        label="Decimal places"
        min={0}
        max={4}
        value={digits}
        onChange={setDigits}
      />
      {problem ? (
        <small role="status" data-error="">
          {problem}
        </small>
      ) : (
        <small>
          Gives {filled.slice(0, 5).join(", ")}
          {filled.length > 5 ? ` … ${filled.at(-1)}` : ""}
        </small>
      )}
      <button
        className={styles.primary}
        disabled={!filled.length}
        onClick={() => {
          if (
            change(
              (current) => fillColumn(current, table.id, column.id, filled),
              `Filled ${plural(filled.length, "row")}. Ctrl+Z takes it back.`
            )
          )
            onDone()
        }}
      >
        Fill {plural(table.rows.length, "row")}
      </button>
    </div>
  )
}

// ---- The chart -------------------------------------------------------------

/**
 * Rows that are numbered (levels) are drawn as lines over them. Rows that are
 * named (enemies, items) have nothing between them, so those are bars, one
 * column at a time: health and damage do not share a scale.
 */
function Chart(props: {
  table: BalanceTable
  values: Record<string, Computed>[]
}) {
  const { table, values } = props
  const [first, ...rest] = table.columns
  const named =
    rest.length > 0 &&
    values.some((row) => {
      const { value } = row[first.id]
      return typeof value === "string" && value !== ""
    })
  const columns = (rest.length ? rest : table.columns).filter(
    (c) =>
      values.filter((row) => typeof row[c.id].value === "number").length >
      (named ? 0 : 1)
  )
  if (!columns.length)
    return (
      <div className={styles.chart}>
        <small>
          Nothing to draw yet. Put numbers in at least two rows of a column
          {rest.length ? " after the first one" : ""}.
        </small>
      </div>
    )
  return named ? (
    <BarChart {...props} columns={columns} />
  ) : (
    <LineChart {...props} />
  )
}

function BarChart({
  table,
  values,
  columns,
}: {
  table: BalanceTable
  values: Record<string, Computed>[]
  columns: BalanceColumn[]
}) {
  const [picked, setPicked] = useState<string | null>(null)
  // The last one is most often the answer the others lead up to.
  const column = columns.find((c) => c.id === picked) ?? columns.at(-1)!
  const bars = table.rows.map((row, i) => {
    const { value } = values[i][column.id]
    return {
      id: row.id,
      name: String(values[i][table.columns[0].id].value || `Row ${i + 1}`),
      value: typeof value === "number" ? value : null,
    }
  })
  const numbers = bars.flatMap((bar) => bar.value ?? [])
  const low = Math.min(0, ...numbers)
  const span = Math.max(0, ...numbers) - low || 1
  return (
    <div className={styles.chart}>
      <label className={styles.chartHead}>
        Compare
        <select value={column.id} onChange={(e) => setPicked(e.target.value)}>
          {columns.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <dl className={styles.bars}>
        {bars.map((bar) => (
          <div
            key={bar.id}
            title={`${bar.name} · ${column.name}: ${bar.value ?? "no number"}`}
          >
            <dt>{bar.name}</dt>
            <dd>
              <i>
                {bar.value !== null && (
                  <b
                    data-negative={bar.value < 0 ? "" : undefined}
                    style={{
                      left: `${((Math.min(0, bar.value) - low) / span) * 100}%`,
                      width: `${(Math.abs(bar.value) / span) * 100}%`,
                    }}
                  />
                )}
              </i>
              <span>{bar.value === null ? "–" : short(bar.value)}</span>
            </dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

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

function LineChart({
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
            { value: "values", label: "Actual numbers" },
            {
              value: "growth",
              label: "Growth from the start",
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
