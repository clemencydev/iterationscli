import test from "node:test"
import assert from "node:assert/strict"
import { addTask, initialWorkspace } from "../lib/alpha.ts"
import { reconcile } from "../lib/sync.ts"

const at = (updated, title = "Task") => ({
  ...addTask(initialWorkspace(), title),
  updated,
})
const link = (synced, sent = [], account = 1) => ({ account, synced, sent })

test("guest work never replaces the account's workspace, however new it is", () => {
  assert.deepEqual(reconcile(at("2026-02"), at("2026-01"), 1, null), {
    use: "account",
    aside: true,
  })
})
test("work from another account is set aside, not sent", () => {
  assert.deepEqual(
    reconcile(at("2026-02"), at("2026-01"), 1, link("2026-01", [], 2)),
    { use: "account", aside: true }
  )
})
test("an empty browser simply opens the account's workspace", () => {
  assert.deepEqual(reconcile(initialWorkspace(), at("2026-01"), 1, null), {
    use: "account",
    aside: false,
  })
})
test("an account with nothing saved takes what is in the browser", () => {
  assert.deepEqual(reconcile(at("2026-01"), null, 1, null), { use: "local" })
})
test("offline edits are sent when the account has not changed since", () => {
  assert.deepEqual(reconcile(at("2026-03"), at("2026-02"), 1, link("2026-02")), {
    use: "local",
  })
})
test("a save whose answer was lost still counts as this browser's own", () => {
  assert.deepEqual(
    reconcile(at("2026-04"), at("2026-03"), 1, link("2026-02", ["2026-03"])),
    { use: "local" }
  )
})
test("another device's changes are opened, and unsent edits here are kept", () => {
  assert.deepEqual(reconcile(at("2026-02"), at("2026-03"), 1, link("2026-02")), {
    use: "account",
    aside: false,
  })
  assert.deepEqual(reconcile(at("2026-04"), at("2026-03"), 1, link("2026-02")), {
    use: "account",
    aside: true,
  })
})
