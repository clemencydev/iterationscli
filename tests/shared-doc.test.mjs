import test from "node:test"
import assert from "node:assert/strict"
import * as Y from "yjs"
import { SharedDoc, REMOTE, QUIET, seedUpdates, personal } from "../lib/shared-doc.ts"
import * as A from "../lib/alpha.ts"
import { addFeature } from "../lib/features.ts"
import { addScene, addSceneObject } from "../lib/scene.ts"
import { addTable } from "../lib/balance.ts"
import { setColumnColor, addNode, addChecklistItem, isDoneColumn, setDoneColumn } from "../lib/progress.ts"

/** Two people on one workspace. Nothing travels until `meet`. */
function pair(start = A.initialWorkspace()) {
  const people = [0, 1].map(() => {
    const shared = new SharedDoc()
    const person = { shared, w: null, out: [] }
    shared.doc.on("update", (u, origin) => origin !== REMOTE && person.out.push(u))
    person.look = () => (person.w = { ...person.w, ...shared.read() })
    person.do = (fn, origin) => {
      const next = fn(person.w)
      shared.apply(person.w, next, origin)
      person.w = next
    }
    return person
  })
  const seed = seedUpdates(A.initialWorkspace(), start)
  for (const p of people) {
    for (const u of seed) Y.applyUpdate(p.shared.doc, u, REMOTE)
    p.w = { schema: 1, ...personal(start), ...p.shared.read() }
  }
  const meet = () => {
    const [a, b] = people
    const fromA = a.out.splice(0), fromB = b.out.splice(0)
    for (const u of fromA) Y.applyUpdate(b.shared.doc, u, REMOTE)
    for (const u of fromB) Y.applyUpdate(a.shared.doc, u, REMOTE)
    a.look(); b.look()
    assert.deepEqual(a.shared.read(), b.shared.read())
  }
  return [...people, meet]
}
const task = (w, title) => w.tasks.find((t) => t.title === title)

function full() {
  let w = A.initialWorkspace()
  for (const line of ['task new "One"', 'task new "Two"', 'label new "Bug" global', 'wb add sticky "Hi"', 'wb add text "There"', 'checkpoint "Start"', 'project new "Demo" 3d'])
    w = A.execute(w, line).workspace
  w = addChecklistItem(w, w.tasks[0].id, "Step")
  w = setColumnColor(w, w.columns[0], "#ff0000")
  w = addNode(w, "Release", [w.columns[0], w.columns[1]])
  w = A.linkItems(w, w.objects[0].id, w.objects[1].id)
  const s = addScene(w, "Level"); w = s.workspace ?? s
  return w
}
const shape = (w) => {
  const copy = JSON.parse(JSON.stringify(w))
  delete copy.updated
  copy.groups ??= []
  // Absent and empty optional lists mean the same.
  const tidy = (v) => {
    if (Array.isArray(v)) return v.map(tidy)
    if (v && typeof v === "object")
      return Object.fromEntries(Object.entries(v)
        .filter(([k, x]) => !(["comments", "checklist", "taskIds"].includes(k) && !x.length))
        .map(([k, x]) => [k, tidy(x)]))
    return v
  }
  const { commits, ...rest } = copy
  return { ...tidy(rest), commits }
}

test("a workspace comes back from the document as it went in", () => {
  const w = full()
  const [a] = pair(w)
  assert.deepEqual(shape(a.w), shape(w))
})
test("every kind of command ends in the same workspace on both sides", () => {
  const [a, b, meet] = pair()
  for (const line of ['project new "Demo" 3d', 'task new "One"', 'check add One "Step"', 'column new "Review"', 'task move One Review', 'column rename Review "In review"', 'column color "In review" #00ff00', 'node new Release "In review" Done', 'wb add sticky "Hi"', 'label new Urgent global', 'label add One Urgent', 'task comment One "Yes"', 'checkpoint "Here"', 'column delete Done', 'folder new Art', 'table new Prices', 'scene new Level', 'scene add Level box', 'task delete One']) {
    a.do((w) => A.execute(w, line).workspace)
    meet()
    assert.deepEqual(shape(b.w), shape(a.w), line)
  }
})
test("edits to different things at once are all kept", () => {
  const [a, b, meet] = pair(full())
  a.do((w) => A.updateTask(w, task(w, "One").id, { title: "One!" }))
  b.do((w) => A.updateTask(w, task(w, "One").id, { done: true }))
  a.do((w) => A.addTask(w, "From A"))
  b.do((w) => A.addTask(w, "From B"))
  const id = a.w.objects[0].id
  a.do((w) => ({ ...w, objects: w.objects.map((o) => (o.id === id ? { ...o, x: 5 } : o)) }))
  b.do((w) => ({ ...w, objects: w.objects.map((o) => (o.id === id ? { ...o, text: "B" } : o)) }))
  meet()
  assert.equal(task(b.w, "One!").done, true)
  assert.ok(task(a.w, "From B") && task(b.w, "From A"))
  const o = a.w.objects.find((o) => o.id === id)
  assert.deepEqual([o.x, o.text], [5, "B"])
})
test("comments, labels and cells written at once are all kept", () => {
  let start = full()
  const made = addTable(start, "Prices"); start = made.workspace ?? made
  const [a, b, meet] = pair(start)
  const say = (text) => (w) => A.updateTask(w, w.tasks[0].id, { comments: [...w.tasks[0].comments, text] })
  a.do(say("a")); b.do(say("b"))
  const note = (text) => (w) => ({ ...w, objects: w.objects.map((o, i) => (i ? o : { ...o, comments: [...(o.comments ?? []), text] })) })
  a.do(note("a")); b.do(note("b"))
  const table = start.tables.at(-1)
  const cell = (c, v) => (w) => ({ ...w, tables: w.tables.map((t) => t.id === table.id ? { ...t, rows: t.rows.map((r, i) => i ? r : { ...r, cells: { ...r.cells, [c]: v } }) } : t) })
  a.do(cell(table.columns[0].id, "Sword")); b.do(cell("other", 7))
  meet()
  assert.deepEqual([...a.w.tasks[0].comments].sort(), ["a", "b"])
  assert.deepEqual([...a.w.objects[0].comments].sort(), ["a", "b"])
  const cells = a.w.tables.find((t) => t.id === table.id).rows[0].cells
  assert.deepEqual([cells[table.columns[0].id], cells.other], ["Sword", 7])
})
test("a renamed column keeps tickets added to it meanwhile", () => {
  const [a, b, meet] = pair(full())
  a.do((w) => A.renameColumn(w, "Backlog", "Ideas"))
  b.do((w) => A.addTask(w, "Late", "Backlog"))
  meet()
  assert.equal(task(a.w, "Late").column, "Ideas")
  assert.equal(a.w.columnColors.Ideas, "#ff0000")
  assert.ok(!a.w.columns.includes("Backlog"))
  assert.ok(a.w.nodes[0].columns.includes("Ideas"))
  assert.equal(a.shared.doc.getMap("nodes").toJSON()[a.w.nodes[0].id].columns.length, 2)
})
test("a ticket never ends up in a column that is gone", () => {
  const [a, b, meet] = pair(full())
  a.do((w) => A.deleteColumn(w, "Done"))
  b.do((w) => A.addTask(w, "Late", "Done"))
  meet()
  assert.equal(task(a.w, "Late").column, a.w.columns[0])
})
test("two people adding the same column get one", () => {
  const [a, b, meet] = pair()
  a.do((w) => A.addTask(A.addColumn(w, "Review"), "A", "Review"))
  b.do((w) => A.addTask(A.addColumn(w, "Review"), "B", "Review"))
  meet()
  assert.equal(a.w.columns.filter((c) => c === "Review").length, 1)
  a.do((w) => A.renameColumn(w, "Review", "Checked"))
  meet()
  assert.deepEqual(b.w.tasks.map((t) => t.column), ["Checked", "Checked"])
})
test("reordering moves one item and survives another's move", () => {
  const start = ["a", "b", "c", "d"].reduce((w, t) => A.addTask(w, t), A.initialWorkspace())
  const [a, b, meet] = pair(start)
  const move = (title, to) => (w) => {
    const t = task(w, title), rest = w.tasks.filter((x) => x !== t)
    return { ...w, tasks: rest.toSpliced(to, 0, t) }
  }
  a.do(move("a", 3)); b.do(move("d", 0))
  meet()
  assert.equal(a.w.tasks.length, 4)
  assert.deepEqual(a.w.tasks.map((t) => t.title), ["d", "b", "c", "a"])
  // Always between the same two: runs out of numbers, and still works.
  for (let i = 0; i < 80; i++) a.do(move(a.w.tasks[3].title, 1))
  const want = a.w.tasks.map((t) => t.title)
  meet()
  assert.deepEqual(b.w.tasks.map((t) => t.title), want)
})
test("undo takes back your own change and leaves the other's", () => {
  const [a, b, meet] = pair(full())
  a.do((w) => A.addTask(w, "Mine"))
  meet()
  b.do((w) => A.addTask(w, "Theirs"))
  b.do((w) => A.updateTask(w, task(w, "Mine").id, { done: true }))
  meet()
  assert.equal(a.shared.travel("undo"), true)
  meet()
  assert.ok(!task(b.w, "Mine") && task(b.w, "Theirs"))
  assert.equal(a.shared.travel("undo"), false)
  assert.equal(a.shared.travel("redo"), true)
  meet()
  assert.ok(task(b.w, "Mine"))
  a.do((w) => A.addTask(w, "Bookkeeping"), QUIET)
  a.shared.travel("undo"); meet()
  assert.ok(task(b.w, "Bookkeeping") && !task(b.w, "Mine"))
})
test("restoring a checkpoint changes only what differs, for everyone", () => {
  const [a, b, meet] = pair(full())
  const point = a.w.commits[0].id
  a.do((w) => A.revert(w, point))
  meet()
  assert.equal(b.w.labels.length, 1)
  a.shared.travel("undo"); meet()
  assert.ok(b.w.features.length > 0)
})
test("editing something deleted by the other does not bring it back", () => {
  const [a, b, meet] = pair(full())
  const id = a.w.tasks[0].id
  a.do((w) => A.deleteTask(w, id))
  b.do((w) => A.updateTask(w, id, { title: "Still?" }))
  meet()
  assert.ok(!b.w.tasks.some((t) => t.id === id))
})
test("what did not change keeps its identity", () => {
  const [a, b, meet] = pair(full())
  const before = b.w
  a.do((w) => A.updateTask(w, w.tasks[0].id, { title: "New" }))
  meet()
  assert.equal(b.w.objects, before.objects)
  assert.equal(b.w.tasks[1], before.tasks[1])
  assert.notEqual(b.w.tasks[0], before.tasks[0])
})
test("personal settings and folders on this computer are not shared", () => {
  const w = { ...full(), accent: "#123456" }
  w.folders = [...w.folders, { id: "disk", name: "Art", linked: {} }]
  const [a] = pair(w)
  assert.ok(!("accent" in a.shared.read()))
  assert.equal(a.w.folders.find((f) => f.id === "disk").linked, undefined)
})

test("two people type in one source at once and both texts stay", () => {
  const [a, b, meet] = pair()
  a.shared.shareSource("k", "Hello world\r\n")
  meet()
  assert.equal(b.shared.sources.get("k").toString(), "Hello world\n")
  a.shared.writeSource("k", "Hello big world\n")
  b.shared.writeSource("k", "Hello world!\n")
  meet()
  assert.equal(a.shared.sources.get("k").toString(), "Hello big world!\n")
  // Sharing it again does not replace what is there.
  b.shared.shareSource("k", "old")
  assert.equal(b.shared.sources.get("k").toString(), "Hello big world!\n")
})

test("comments made at once are both kept, with who wrote them", () => {
  const [a, b, meet] = pair()
  a.do((w) => A.addTask(w, "One"))
  meet()
  const id = task(a.w, "One").id
  a.do((w) => A.addComment(w, id, "from a", "Ann"))
  b.do((w) => A.addComment(w, id, "from b", "Bob"))
  meet()
  const { comments, commentInfo } = task(a.w, "One")
  assert.deepEqual([...comments].sort(), ["from a", "from b"])
  assert.equal(commentInfo["from a"].by, "Ann")
  assert.equal(commentInfo["from b"].by, "Bob")
  a.do((w) => A.removeComment(w, id, comments.indexOf("from a")))
  meet()
  assert.deepEqual(task(b.w, "One").comments, ["from b"])
  assert.deepEqual(Object.keys(task(b.w, "One").commentInfo), ["from b"])
})

test("columns that complete tickets are shared", () => {
  const [a, b, meet] = pair()
  const column = a.w.columns[1]
  a.do((w) => setDoneColumn(w, column, true))
  meet()
  assert.equal(isDoneColumn(b.w, column), true)
  b.do((w) => setDoneColumn(w, column, false))
  meet()
  assert.equal(isDoneColumn(a.w, column), false)
})
