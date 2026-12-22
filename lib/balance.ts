// What the Tables view holds: small spreadsheets for prices, budgets, or the
// numbers a game is tuned with (damage, health, cost). A column can be typed in, filled along a curve, or
// worked out from the others with a formula. Exports to JSON and CSV. Pure, so
// it runs under `node --test`.
import type { Workspace } from "./alpha.ts"

export type Cell = string | number
export type BalanceColumn = {
  id: string
  name: string
  /** Works the column out from the others, e.g. `damage * rate`. */
  formula?: string
}
export type BalanceRow = { id: string; cells: Record<string, Cell> }
export type BalanceTable = {
  id: string
  name: string
  columns: BalanceColumn[]
  rows: BalanceRow[]
}

const newId = () => crypto.randomUUID()
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
const all = (w: Pick<Workspace, "tables">) => w.tables ?? []
const round = (value: number) => Math.round(value * 10000) / 10000 || 0

/** "12.5" → 12.5, "Sword" → "Sword", "" → "". */
export function parseCell(text: string): Cell {
  const value = text.trim()
  return /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(value)
    ? Number(value)
    : value
}

// ---- Formulas --------------------------------------------------------------

const FUNCTIONS: Record<string, (...args: number[]) => number> = {
  min: Math.min,
  max: Math.max,
  round: (value, digits = 0) => Math.round(value * 10 ** digits) / 10 ** digits,
  floor: Math.floor,
  ceil: Math.ceil,
  abs: Math.abs,
  sqrt: Math.sqrt,
  pow: Math.pow,
  log: Math.log,
}
/** How a column is written in a formula: "Fire rate" is `fire_rate`. */
export const formulaName = (name: string) =>
  name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")

/**
 * Works out a formula. Numbers, column names, + - * / % ^, brackets and the
 * functions above; nothing else is understood, so it can never run code.
 */
export function evaluate(
  formula: string,
  value: (name: string) => number
): number {
  const tokens =
    formula.match(
      /\d+\.?\d*(?:e[+-]?\d+)?|\.\d+|[a-z_][a-z0-9_]*|\*\*|[^\s]/gi
    ) ?? []
  let at = 0
  const peek = (): string | undefined => tokens[at]
  const take = (token: string) => {
    if (peek() !== token)
      throw new Error(
        peek() === undefined
          ? `The formula ends too early: expected ${token}`
          : `Expected ${token} but found ${peek()}`
      )
    at++
  }
  const sum = (): number => {
    let left = product()
    while (peek() === "+" || peek() === "-")
      left = tokens[at++] === "+" ? left + product() : left - product()
    return left
  }
  const product = (): number => {
    let left = signed()
    while (peek() === "*" || peek() === "/" || peek() === "%") {
      const operator = tokens[at++]
      const right = signed()
      left =
        operator === "*"
          ? left * right
          : operator === "/"
            ? left / right
            : left % right
    }
    return left
  }
  // -2^2 is -(2^2), as on paper.
  const signed = (): number => {
    if (peek() === "-") {
      at++
      return -signed()
    }
    if (peek() === "+") {
      at++
      return signed()
    }
    return power()
  }
  const power = (): number => {
    const base = atom()
    if (peek() !== "^" && peek() !== "**") return base
    at++
    return base ** signed()
  }
  const atom = (): number => {
    const token = tokens[at++]
    if (token === undefined) throw new Error("The formula ends too early")
    if (token === "(") {
      const inner = sum()
      take(")")
      return inner
    }
    if (/^\.?\d/.test(token)) return Number(token)
    if (/^[a-z_]/i.test(token)) {
      const name = token.toLowerCase()
      if (peek() !== "(") return value(name)
      if (!Object.hasOwn(FUNCTIONS, name))
        throw new Error(`Unknown function: ${token}`)
      at++
      const args: number[] = []
      if (peek() !== ")") {
        args.push(sum())
        while (peek() === ",") {
          at++
          args.push(sum())
        }
      }
      take(")")
      return FUNCTIONS[name](...args)
    }
    throw new Error(`Unexpected ${token}`)
  }
  const result = sum()
  if (at < tokens.length) throw new Error(`Unexpected ${tokens[at]}`)
  return result
}

export type Computed = { value: Cell; error?: string }

/**
 * Every cell's value, with formulas worked out. Columns may build on other
 * formula columns; one that goes in a circle says so. `row` is the row's
 * number, from 1.
 */
export function computeTable(table: BalanceTable): Record<string, Computed>[] {
  const byName = new Map(table.columns.map((c) => [formulaName(c.name), c]))
  return table.rows.map((row, index) => {
    const done: Record<string, Computed> = {}
    const working = new Set<string>()
    const compute = (column: BalanceColumn): Computed => {
      if (done[column.id]) return done[column.id]
      if (!column.formula)
        return (done[column.id] = { value: row.cells[column.id] ?? "" })
      if (working.has(column.id))
        return { value: "", error: `${column.name} depends on itself` }
      working.add(column.id)
      let result: Computed
      try {
        const value = evaluate(column.formula, (name) => {
          const other = byName.get(name)
          if (!other) {
            if (name === "row") return index + 1
            throw new Error(`No column called ${name}`)
          }
          const cell = compute(other)
          if (cell.error) throw new Error(cell.error)
          if (cell.value === "") return 0
          if (typeof cell.value !== "number")
            throw new Error(`${other.name} is not a number`)
          return cell.value
        })
        result = Number.isFinite(value)
          ? { value: round(value) }
          : { value: "", error: "Not a number (a division by zero?)" }
      } catch (error) {
        result = {
          value: "",
          error:
            error instanceof Error
              ? error.message
              : "The formula does not work",
        }
      }
      working.delete(column.id)
      return (done[column.id] = result)
    }
    for (const column of table.columns) compute(column)
    return done
  })
}

// ---- Curves ----------------------------------------------------------------

export type CurveKind =
  | "linear"
  | "ease-in"
  | "ease-out"
  | "s-curve"
  | "exponential"
export const CURVES: { kind: CurveKind; name: string }[] = [
  { kind: "linear", name: "Straight line" },
  { kind: "ease-in", name: "Slow start" },
  { kind: "ease-out", name: "Fast start" },
  { kind: "s-curve", name: "S-curve" },
  { kind: "exponential", name: "Constant growth %" },
]

/** `count` values from start to end along a curve, rounded to `digits`. */
export function curveValues(
  kind: CurveKind,
  start: number,
  end: number,
  count: number,
  digits = 0
) {
  if (kind === "exponential" && !(start > 0 && end > 0))
    throw new Error("Constant growth needs a start and end above zero.")
  const scale = 10 ** digits
  return Array.from({ length: count }, (_, i) => {
    const t = count > 1 ? i / (count - 1) : 0
    const eased =
      kind === "ease-in"
        ? t ** 2
        : kind === "ease-out"
          ? 1 - (1 - t) ** 2
          : kind === "s-curve"
            ? t * t * (3 - 2 * t)
            : t
    const value =
      kind === "exponential"
        ? start * (end / start) ** t
        : start + (end - start) * eased
    return Math.round(value * scale) / scale || 0
  })
}

// ---- Changing tables -------------------------------------------------------

export function findTable(
  w: Pick<Workspace, "tables">,
  ref: string | undefined
) {
  const key = (ref ?? "").trim()
  const named = all(w).filter((t) => same(t.name, key))
  if (named.length === 1) return named[0]
  const matches = all(w).filter((t) => key && t.id.startsWith(key))
  if (matches.length !== 1)
    throw new Error(
      "Name a table by its name or ID. `table list` shows them."
    )
  return matches[0]
}

export type TableContents = {
  columns: (string | { name: string; formula: string })[]
  rows: Cell[][]
}
/** What a new table can start from; the first is the empty one. */
export const TABLE_STARTERS: ({
  id: string
  name: string
  about: string
} & TableContents)[] = [
  {
    id: "blank",
    name: "Table",
    about: "Two empty columns",
    columns: ["Name", "Amount"],
    rows: [[], [], [], [], []],
  },
  {
    id: "budget",
    name: "Budget",
    about: "What to buy, how many, and what it comes to",
    columns: [
      "Item",
      "Price",
      "Quantity",
      { name: "Total", formula: "price * quantity" },
    ],
    rows: [
      ["Paint", 12, 3],
      ["Canvas", 25, 2],
      ["Brushes", 8, 4],
    ],
  },
  {
    id: "enemies",
    name: "Enemies",
    about: "Health and damage, with damage per second worked out",
    columns: [
      "Name",
      "Health",
      "Damage",
      "Attacks per second",
      { name: "DPS", formula: "damage * attacks_per_second" },
    ],
    rows: [
      ["Grunt", 20, 5, 1],
      ["Runner", 12, 3, 2.5],
      ["Brute", 80, 18, 0.5],
    ],
  },
  {
    id: "levels",
    name: "Levels",
    about: "What a player needs and gets at each level",
    columns: ["Level", "XP needed", "Health"],
    rows: [
      [1, 100, 50],
      [2, 150, 60],
      [3, 225, 70],
      [4, 340, 80],
      [5, 505, 90],
    ],
  },
]

/** A new table; without contents it starts as ten levels to fill in. */
export function addTable(
  w: Workspace,
  name: string,
  contents?: TableContents
): { workspace: Workspace; id: string } {
  const value = name.trim()
  if (!value) throw new Error("A table needs a name.")
  if (all(w).some((t) => same(t.name, value)))
    throw new Error("A table with that name already exists.")
  const { columns: headings, rows } = contents ?? {
    columns: ["Level", "Health", "Damage"],
    rows: Array.from({ length: 10 }, (_, i): Cell[] => [i + 1, "", ""]),
  }
  const columns: BalanceColumn[] = headings.map((heading) =>
    typeof heading === "string"
      ? { id: newId(), name: heading }
      : { id: newId(), ...heading }
  )
  const table: BalanceTable = {
    id: newId(),
    name: value,
    columns,
    rows: rows.map((cells) => ({
      id: newId(),
      cells: Object.fromEntries(
        columns
          .map((c, i) => [c.id, cells[i] ?? ""] as const)
          .filter(([, cell]) => cell !== "")
      ),
    })),
  }
  return { id: table.id, workspace: { ...w, tables: [...all(w), table] } }
}

export function updateTable(
  w: Workspace,
  id: string,
  patch: Partial<Omit<BalanceTable, "id">>
): Workspace {
  const table = all(w).find((t) => t.id === id)
  if (!table) throw new Error("Table not found.")
  const next = { ...table, ...patch }
  if (patch.name !== undefined) {
    next.name = patch.name.trim()
    if (!next.name) throw new Error("A table needs a name.")
    if (all(w).some((t) => t.id !== id && same(t.name, next.name)))
      throw new Error("A table with that name already exists.")
  }
  if (patch.columns) {
    const names = new Set<string>()
    for (const column of patch.columns) {
      const key = formulaName(column.name)
      if (!key)
        throw new Error("A column needs a name with a letter or number in it.")
      if (names.has(key))
        throw new Error(`There is already a column called ${column.name}.`)
      names.add(key)
    }
  }
  return { ...w, tables: all(w).map((t) => (t.id === id ? next : t)) }
}

export const deleteTable = (w: Workspace, id: string): Workspace => ({
  ...w,
  tables: all(w).filter((t) => t.id !== id),
})

const tableOf = (w: Workspace, id: string) => {
  const table = all(w).find((t) => t.id === id)
  if (!table) throw new Error("Table not found.")
  return table
}

export function setCell(
  w: Workspace,
  id: string,
  rowId: string,
  columnId: string,
  value: Cell
): Workspace {
  return updateTable(w, id, {
    rows: tableOf(w, id).rows.map((row) =>
      row.id === rowId
        ? { ...row, cells: { ...row.cells, [columnId]: value } }
        : row
    ),
  })
}

/**
 * Pastes spreadsheet cells from one cell down and to the right, adding rows
 * where it runs past the end. Formula columns are passed over.
 */
export function pasteCells(
  w: Workspace,
  id: string,
  rowId: string,
  columnId: string,
  text: string
): Workspace {
  const table = tableOf(w, id)
  const top = table.rows.findIndex((row) => row.id === rowId)
  const left = table.columns.findIndex((c) => c.id === columnId)
  if (top < 0 || left < 0) throw new Error("That cell is not in the table.")
  const rows = [...table.rows]
  const lines = text.replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n")
  lines.forEach((line, i) => {
    const row = rows[top + i] ?? { id: newId(), cells: {} }
    const cells = { ...row.cells }
    line.split("\t").forEach((cell, j) => {
      const column = table.columns[left + j]
      if (column && !column.formula) cells[column.id] = parseCell(cell)
    })
    rows[top + i] = { ...row, cells }
  })
  return updateTable(w, id, { rows })
}

/** Adds a row; a first column that counts up (levels) keeps counting. */
export function addRow(w: Workspace, id: string): Workspace {
  const table = tableOf(w, id)
  const first = table.columns[0]
  const cells: Record<string, Cell> = {}
  if (first && !first.formula) {
    const last = table.rows.at(-1)?.cells[first.id]
    const before = table.rows.at(-2)?.cells[first.id]
    if (typeof last === "number")
      cells[first.id] =
        typeof before === "number" ? round(last * 2 - before) : last + 1
  }
  return updateTable(w, id, {
    rows: [...table.rows, { id: newId(), cells }],
  })
}

export function addTableColumn(
  w: Workspace,
  id: string,
  name: string,
  formula = ""
): Workspace {
  const column: BalanceColumn = { id: newId(), name: name.trim() }
  if (formula.trim()) column.formula = formula.trim().replace(/^=/, "").trim()
  return updateTable(w, id, { columns: [...tableOf(w, id).columns, column] })
}

/** Renames a column or changes its formula; an empty formula clears it. */
export function updateColumn(
  w: Workspace,
  id: string,
  columnId: string,
  patch: { name?: string; formula?: string }
): Workspace {
  return updateTable(w, id, {
    columns: tableOf(w, id).columns.map((column) => {
      if (column.id !== columnId) return column
      const next = { ...column }
      if (patch.name !== undefined) next.name = patch.name.trim()
      if (patch.formula !== undefined) {
        const formula = patch.formula.trim().replace(/^=/, "").trim()
        if (formula) next.formula = formula
        else delete next.formula
      }
      return next
    }),
  })
}

/** Fills a column, one value per row. It stops being a formula. */
export function fillColumn(
  w: Workspace,
  id: string,
  columnId: string,
  values: Cell[]
): Workspace {
  const next = updateColumn(w, id, columnId, { formula: "" })
  return updateTable(next, id, {
    rows: tableOf(next, id).rows.map((row, i) => ({
      ...row,
      cells: { ...row.cells, [columnId]: values[i] ?? "" },
    })),
  })
}

// ---- CSV and JSON ----------------------------------------------------------

/** Splits CSV or pasted spreadsheet text (tabs) into rows of cells. */
export function parseCsv(text: string): string[][] {
  const source = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n")
  const separator = source.split("\n", 1)[0].includes("\t") ? "\t" : ","
  const rows: string[][] = [[]]
  let cell = ""
  let quoted = false
  const endCell = () => {
    rows[rows.length - 1].push(cell)
    cell = ""
  }
  for (let i = 0; i < source.length; i++) {
    const c = source[i]
    if (quoted) {
      if (c === '"' && source[i + 1] === '"') {
        cell += '"'
        i++
      } else if (c === '"') quoted = false
      else cell += c
    } else if (c === '"' && !cell) quoted = true
    else if (c === separator) endCell()
    else if (c === "\n") {
      endCell()
      rows.push([])
    } else cell += c
  }
  endCell()
  return rows.filter((row) => row.some((value) => value.trim()))
}

/** A table from CSV text: the first row names the columns. */
export function tableFromCsv(text: string) {
  const [head, ...rows] = parseCsv(text)
  if (!head) throw new Error("That file has no rows.")
  const used = new Set<string>()
  const columns = head.map((raw, i) => {
    const base = formulaName(raw) ? raw.trim() : `Column ${i + 1}`
    let name = base
    for (let n = 2; used.has(formulaName(name)); n++) name = `${base} ${n}`
    used.add(formulaName(name))
    return name
  })
  return { columns, rows: rows.map((row) => row.map(parseCell)) }
}

export function tableCsv(table: BalanceTable) {
  const quote = (cell: Cell) => {
    const value = String(cell)
    return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
  }
  return [
    table.columns.map((c) => quote(c.name)).join(","),
    ...computeTable(table).map((row) =>
      table.columns.map((c) => quote(row[c.id].value)).join(",")
    ),
  ].join("\n")
}

/** The table as a list of objects: `[{ "level": 1, "damage": 12 }, …]`. */
export function tableJson(table: BalanceTable) {
  return JSON.stringify(
    computeTable(table).map((row) =>
      Object.fromEntries(
        table.columns.map((c) => {
          const { value } = row[c.id]
          return [formulaName(c.name), value === "" ? null : value]
        })
      )
    ),
    null,
    2
  )
}

/** The table in columns, for the terminal. */
export function tableText(table: BalanceTable) {
  const rows = [
    table.columns.map((c) => c.name),
    ...computeTable(table).map((row) =>
      table.columns.map((c) =>
        row[c.id].error ? "#ERR" : String(row[c.id].value)
      )
    ),
  ]
  const widths = table.columns.map((_, i) =>
    Math.max(...rows.map((row) => row[i].length))
  )
  return rows
    .map((row) =>
      row
        .map((cell, i) => cell.padEnd(widths[i]))
        .join("  ")
        .trimEnd()
    )
    .join("\n")
}

export function tablesText(w: Pick<Workspace, "tables">) {
  return (
    all(w)
      .map(
        (t) =>
          `${t.id.slice(0, 8)}  ${t.name}  ${t.rows.length} rows · ${t.columns.map((c) => c.name).join(", ")}`
      )
      .join("\n") || 'No tables yet. Try table new "Prices".'
  )
}

/** Saved tables with anything malformed left out. */
export function normalizeTables(saved: unknown): BalanceTable[] {
  if (!Array.isArray(saved)) return []
  return saved
    .filter((t) => typeof t?.id === "string" && typeof t?.name === "string")
    .map((t) => ({
      id: t.id,
      name: t.name,
      columns: (Array.isArray(t.columns) ? t.columns : []).filter(
        (c: BalanceColumn) =>
          typeof c?.id === "string" && typeof c?.name === "string"
      ),
      rows: (Array.isArray(t.rows) ? t.rows : []).filter(
        (r: BalanceRow) =>
          typeof r?.id === "string" && !!r?.cells && typeof r.cells === "object"
      ),
    }))
}
