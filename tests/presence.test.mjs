import test from "node:test"
import assert from "node:assert/strict"
import { Presence, along } from "../lib/presence.ts"

const wait = (ms) => new Promise((r) => setTimeout(r, ms))
/** Browsers on one live channel, sharing a clock the test moves. */
function channel() {
  const clock = { now: 1000 }
  const all = []
  const sent = []
  const join = (id, user, name = id) => {
    const p = new Presence(
      id,
      { user, name, view: "board", ticket: null },
      (m) => {
        const wire = JSON.parse(JSON.stringify(m))
        sent.push(wire)
        for (const other of all) if (other !== p) other.receive(wire)
      },
      () => {},
      () => clock.now
    )
    all.push(p)
    p.join()
    return p
  }
  return { clock, sent, join, end: () => all.forEach((p) => p.close()) }
}

test("people find each other, follow where the others are, and leave", () => {
  const { join, end } = channel()
  const ann = join("a", 1, "Ann")
  const bob = join("b", 2, "Bob")
  assert.equal(ann.people.get("b").name, "Bob")
  assert.equal(bob.people.get("a").name, "Ann")
  ann.set({ view: "whiteboard", ticket: "t1" })
  assert.equal(bob.people.get("a").view, "whiteboard")
  assert.equal(bob.people.get("a").ticket, "t1")
  bob.close()
  assert.equal(ann.people.size, 0)
  end()
})

test("nothing is sent about a pointer nobody can see", async () => {
  const { join, sent, end } = channel()
  const ann = join("a", 1)
  ann.move({ anchor: "board", x: 0.5, y: 10 })
  await wait(130)
  assert.deepEqual(sent.map((m) => m.t), ["hi"])
  end()
})

test("a moving pointer travels in batches and arrives with all its points", async () => {
  const { join, sent, clock, end } = channel()
  const ann = join("a", 1)
  const bob = join("b", 2)
  const before = sent.length
  for (let i = 0; i < 6; i++) {
    clock.now += 16
    ann.move({ anchor: "board", x: i / 10, y: i * 10 })
  }
  await wait(130)
  const moves = sent.slice(before)
  assert.equal(moves.length, 1)
  assert.equal(moves[0].t, "move")
  const { path } = bob.people.get("a")
  assert.equal(path.length, 6)
  // Played back in between the points, in order.
  const half = (path[0].at + path[1].at) / 2
  const { from, to, share } = along([...path], half)
  assert.ok(Math.abs(share - 0.5) < 0.01)
  assert.ok(from.x < to.x)
  assert.equal(along([...path], path[5].at + 999).to.x, 0.5)
  end()
})

test("messages that make no sense are ignored", () => {
  const { join, end } = channel()
  const ann = join("a", 1)
  join("b", 2)
  for (const bad of [
    null, 5, "x", {}, { t: "move" },
    { t: "move", from: "b", a: "no", p: [1] },
    { t: "move", from: "b", a: [1], p: [0, 0, 1, 1] },
    { t: "move", from: "b", a: ["x"], p: [0, 0, null, 1] },
    { t: "move", from: "stranger", a: ["x"], p: [0, 0, 1, 1] },
  ])
    ann.receive(bad)
  assert.equal(ann.people.get("b").path.length, 0)
  assert.equal(ann.people.size, 1)
  end()
})
