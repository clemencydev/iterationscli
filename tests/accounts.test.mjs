import test from "node:test"
import assert from "node:assert/strict"
import { passwordProblem, usernameProblem } from "../lib/account-rules.ts"
import { columnOfTicket, isId, ownsBoard, ownsColumn } from "../lib/board-access.ts"

/** Just enough of the Supabase client: equality filters over rows in memory. */
const db = (tables) => ({
  from: (name) => {
    let rows = tables[name]
    const query = {
      select: () => query,
      eq: (key, value) => {
        rows = rows.filter((row) => row[key] === value)
        return query
      },
      maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
    }
    return query
  },
})
const data = db({
  boards: [
    { board_id: 1, user_id: 10 },
    { board_id: 2, user_id: 20 },
  ],
  columns: [
    { column_id: 100, board_id: 1 },
    { column_id: 200, board_id: 2 },
  ],
  tickets: [{ ticket_id: 1000, column_id: 100 }],
})

test("an account only reaches its own board and columns", async () => {
  assert.equal(await ownsBoard(data, 10, 1), true)
  assert.equal(await ownsBoard(data, 10, 2), false)
  assert.equal(await ownsColumn(data, 10, 100), true)
  assert.equal(await ownsColumn(data, 10, 200), false)
  assert.equal(await ownsColumn(data, 10, 999), false)
  assert.equal(await columnOfTicket(data, 1000), 100)
  assert.equal(await columnOfTicket(data, 1), null)
})
test("a database error is not mistaken for permission", async () => {
  const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: null, error: new Error("down") }) }
  await assert.rejects(ownsColumn({ from: () => query }, 10, 100))
})
test("ids are whole positive numbers", () => {
  assert.equal(isId(Date.now()), true)
  for (const value of ["1", 0, -1, 1.5, null, { gt: 0 }]) assert.equal(isId(value), false)
})
test("usernames and passwords are checked before an account is made", () => {
  assert.equal(usernameProblem("slime_dev-1"), null)
  for (const name of ["", "ab", "has space", "x".repeat(33), 5]) assert.ok(usernameProblem(name))
  assert.equal(passwordProblem("long enough"), null)
  assert.ok(passwordProblem("short"))
  assert.ok(passwordProblem("é".repeat(40)))
  assert.ok(passwordProblem(undefined))
})
