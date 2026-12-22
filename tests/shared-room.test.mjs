import test from "node:test"
import assert from "node:assert/strict"
import { Room, WireError } from "../lib/shared-room.ts"
import { seedUpdates } from "../lib/shared-doc.ts"
import * as A from "../lib/alpha.ts"

const wait = (ms) => new Promise((r) => setTimeout(r, ms))
function server() {
  const updates = []
  const s = { updates, down: false, role: "editor", refuse: 0, pushes: 0, page: 1000 }
  s.wire = {
    async pull(after) {
      await wait(1)
      if (s.down) throw new TypeError("offline")
      if (s.refuse === 410) throw new WireError(410)
      return { name: "W", role: s.role, user: 1, seq: updates.length, live: null,
        updates: updates.map((data, i) => ({ seq: i + 1, data })).slice(after, after + s.page) }
    },
    async push(update) {
      await wait(1)
      if (s.down) throw new TypeError("offline")
      if (s.refuse) throw new WireError(s.refuse, "no")
      s.pushes++
      updates.push(update)
      return { seq: updates.length }
    },
  }
  return s
}
function memory() {
  const m = { kept: undefined, unsent: new Map() }
  m.shelf = {
    load: async () => ({ kept: m.kept, unsent: [...m.unsent].map(([id, update]) => ({ id, update })) }),
    save: async (kept) => void (m.kept = kept),
    hold: async (id, update) => void m.unsent.set(id, update),
    release: async (id) => void m.unsent.delete(id),
    clear: async () => { m.kept = undefined; m.unsent.clear() },
  }
  return m
}
async function enter(s, m = memory()) {
  const p = { m, w: A.initialWorkspace(), opened: false }
  const look = () => (p.w = { ...p.w, ...p.room.shared.read() })
  p.room = new Room(s.wire, m.shelf, { onOpen: () => { p.opened = true; look() }, onChange: look, onInfo() {} })
  p.do = (fn) => { const n = fn(p.w); p.room.shared.apply(p.w, n); p.w = n }
  p.add = (t) => p.do((w) => A.addTask(w, t))
  p.titles = () => p.w.tasks.map((t) => t.title)
  await p.room.open()
  return p
}
const start = () => {
  const s = server()
  s.updates.push(...seedUpdates(A.initialWorkspace(), A.initialWorkspace()))
  return s
}

test("what one person does reaches the other", async () => {
  const s = start()
  const a = await enter(s), b = await enter(s)
  assert.equal(a.room.status, "synced")
  a.add("One"); b.add("Two")
  await wait(250)
  await a.room.look(); await b.room.look()
  assert.deepEqual(a.titles().sort(), ["One", "Two"])
  assert.deepEqual(a.titles(), b.titles())
  a.add("Three"); await wait(250)
  b.room.noticed(s.updates.length); await wait(20)
  assert.ok(b.titles().includes("Three"))
  await a.room.close(); await b.room.close()
})
test("a burst of edits is sent as one change", async () => {
  const s = start(), a = await enter(s)
  for (let i = 0; i < 50; i++) a.add(`T${i}`)
  await wait(250)
  assert.equal(s.pushes, 1)
  await a.room.close()
})
test("work done offline is sent once there is a connection", async () => {
  const s = start(), a = await enter(s), b = await enter(s)
  s.down = true
  a.add("Offline"); await wait(250)
  assert.equal(a.room.status, "offline")
  s.down = false
  b.add("Meanwhile"); await wait(250)
  await a.room.look(); await b.room.look()
  assert.equal(a.room.status, "synced")
  assert.deepEqual(a.titles(), b.titles())
  assert.equal(a.titles().length, 2)
  await a.room.close(); await b.room.close()
})
test("closing the tab offline loses nothing", async () => {
  const s = start(), m = memory(), a = await enter(s, m)
  a.add("First"); await wait(250)
  s.down = true
  a.add("Unsent")
  await a.room.close()
  assert.equal(m.unsent.size, 1)
  const again = await enter(s, m)
  assert.ok(again.opened)
  assert.deepEqual(again.titles(), ["First", "Unsent"])
  s.down = false
  await again.room.look()
  assert.equal(m.unsent.size, 0)
  const b = await enter(s)
  assert.deepEqual(b.titles(), ["First", "Unsent"])
  await again.room.close(); await b.room.close()
})
test("a long history arrives in parts", async () => {
  const s = start(), a = await enter(s)
  for (let i = 0; i < 5; i++) { a.add(`T${i}`); await a.room.settle() }
  s.page = 2
  const b = await enter(s)
  assert.equal(b.titles().length, 5)
  await a.room.close(); await b.room.close()
})
test("somebody removed loses the copy; a refused change is kept", async () => {
  const s = start(), a = await enter(s)
  s.refuse = 413
  a.add("Huge"); await wait(250)
  assert.equal(a.room.status, "refused")
  assert.equal(a.room.problem, "no")
  assert.equal(a.m.unsent.size, 1)
  const b = await enter(s)
  b.add("x"); await b.room.settle()
  s.refuse = 410
  await b.room.look()
  assert.equal(b.room.status, "gone")
  await b.room.close()
  assert.equal(b.m.kept, undefined)
  assert.equal(b.m.unsent.size, 0)
  await a.room.close()
})
