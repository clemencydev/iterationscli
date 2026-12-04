import test from "node:test"
import assert from "node:assert/strict"
import {
  addTask,
  confettiOn,
  deleteTask,
  execute,
  initialWorkspace,
  normalizeWorkspace,
  updateTask,
} from "../lib/alpha.ts"
import {
  addChecklistItem,
  addNode,
  completions,
  updateChecklistItem,
} from "../lib/progress.ts"

const kinds = (list) => list.map((c) => `${c.kind}:${c.name}`).sort()

test("checking off a ticket celebrates it, its column and the board", () => {
  let w = addTask(initialWorkspace(), "Ship it", "Backlog")
  const id = w.tasks[0].id
  const done = updateTask(w, id, { done: true })
  assert.deepEqual(kinds(completions(w, done)), [
    "board:Every ticket",
    "column:Backlog",
    "task:Ship it",
  ])
  // Reopening and doing nothing new never celebrates.
  assert.deepEqual(completions(done, updateTask(done, id, { done: false })), [])
  assert.deepEqual(completions(done, done), [])
})

test("only what newly reaches 100% counts", () => {
  let w = addTask(initialWorkspace(), "One", "Backlog")
  w = addTask(w, "Two", "Backlog")
  const [one, two] = w.tasks
  const half = updateTask(w, one.id, { done: true })
  assert.deepEqual(kinds(completions(w, half)), ["task:One"])
  const all = updateTask(half, two.id, { done: true })
  assert.deepEqual(kinds(completions(half, all)), [
    "board:Every ticket",
    "column:Backlog",
    "task:Two",
  ])
})

test("finishing a checklist fills the ticket", () => {
  let w = addTask(initialWorkspace(), "Steps", "Backlog")
  w = addTask(w, "Other", "In progress")
  const id = w.tasks[0].id
  w = addChecklistItem(w, id, "a")
  w = addChecklistItem(w, id, "b")
  const [a, b] = w.tasks[0].checklist
  const first = updateChecklistItem(w, id, a.id, { done: true })
  assert.deepEqual(completions(w, first), [])
  const second = updateChecklistItem(first, id, b.id, { done: true })
  assert.deepEqual(kinds(completions(first, second)), [
    "column:Backlog",
    "task:Steps",
  ])
})

test("progress nodes celebrate when their columns are all done", () => {
  let w = addTask(initialWorkspace(), "A", "Backlog")
  w = addTask(w, "B", "In progress")
  w = addTask(w, "C", "Done")
  w = addNode(w, "Launch", ["Backlog", "In progress"])
  w = updateTask(w, w.tasks[0].id, { done: true })
  const next = updateTask(w, w.tasks[1].id, { done: true })
  assert.ok(kinds(completions(w, next)).includes("node:Launch"))
})

test("deleting the last open ticket is not a celebration", () => {
  let w = addTask(initialWorkspace(), "Done one", "Backlog")
  w = updateTask(w, w.tasks[0].id, { done: true })
  w = addTask(w, "Open one", "Backlog")
  const open = w.tasks.find((t) => t.title === "Open one")
  assert.deepEqual(completions(w, deleteTask(w, open.id)), [])
})

test("confetti is on by default and the terminal toggles it", () => {
  const w = initialWorkspace()
  assert.equal(confettiOn(w), true)
  assert.equal(confettiOn(normalizeWorkspace({ ...w })), true)
  assert.match(execute(w, "confetti").output, /Confetti is on/)
  const off = execute(w, "confetti off").workspace
  assert.equal(confettiOn(off), false)
  assert.match(execute(off, "confetti").output, /Confetti is off/)
  assert.equal(confettiOn(execute(off, "confetti toggle").workspace), true)
  assert.equal(confettiOn(execute(off, "confetti on").workspace), true)
  assert.equal(execute(w, "confetti test").celebrate, true)
  assert.equal(execute(w, "confetti on").workspace, w)
  assert.throws(() => execute(w, "confetti sideways"), /confetti on\|off/)
})
