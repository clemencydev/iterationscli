import test from "node:test"
import assert from "node:assert/strict"
import { VIEWS } from "../lib/alpha.ts"
import {
  HIDDEN,
  SIDEBAR,
  isHidden,
  moveView,
  readSidebar,
  stepView,
  toggleHidden,
} from "../lib/sidebar.ts"

const views = (groups, name) => groups.find((g) => g.name === name).views
const all = (groups) => groups.flatMap((g) => g.views).toSorted()

test("the sidebar holds every view once, whatever was saved", () => {
  const every = VIEWS.toSorted()
  assert.deepEqual(all(SIDEBAR), every)
  for (const saved of [
    null,
    "x",
    [null, { name: "GAME" }, { name: "GONE", views: ["board"] }],
    [{ name: "TOOLS", views: ["board", "board", "nope", 4] }],
  ])
    assert.deepEqual(all(readSidebar(saved)), every)
  // A view added after the order was saved shows up in its own group.
  const old = readSidebar([{ name: HIDDEN, views: ["scene"] }])
  assert.deepEqual(views(old, "GAME"), ["assets"])
  assert.deepEqual(readSidebar(JSON.parse(JSON.stringify(old))), old)
})
test("a view moves before another, to the end of a group, or nowhere", () => {
  const moved = moveView(SIDEBAR, "terminal", "PROJECT", "board")
  assert.deepEqual(views(moved, "PROJECT").slice(0, 3), ["features", "terminal", "board"])
  assert.equal(views(moveView(moved, "features", "PROJECT"), "PROJECT").at(-1), "features")
  assert.deepEqual(moveView(SIDEBAR, "board", "PROJECT", "board"), SIDEBAR)
  assert.deepEqual(all(moved), all(SIDEBAR))
})
test("stepping goes through the groups and into Hidden", () => {
  assert.deepEqual(views(stepView(SIDEBAR, "features", 1), "PROJECT").slice(0, 2), ["board", "features"])
  assert.deepEqual(views(stepView(SIDEBAR, "files", -1), "PROJECT").slice(-2), ["files", "whiteboard"])
  assert.equal(views(stepView(SIDEBAR, "files", 1), "TOOLS")[0], "files")
  assert.equal(views(stepView(SIDEBAR, "terminal", -1), "PROJECT").at(-1), "terminal")
  assert.ok(isHidden(stepView(SIDEBAR, "settings", 1), "settings"))
  assert.deepEqual(stepView(SIDEBAR, "features", -1), SIDEBAR)
  let down = SIDEBAR
  for (let i = 0; i < 40; i++) down = stepView(down, "features", 1)
  assert.deepEqual(views(down, HIDDEN), ["features"])
})
test("hiding a view and showing it again returns it to its group", () => {
  const hidden = toggleHidden(SIDEBAR, "scene")
  assert.ok(isHidden(hidden, "scene"))
  assert.ok(views(toggleHidden(hidden, "scene"), "GAME").includes("scene"))
})
