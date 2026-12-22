import test from "node:test"
import assert from "node:assert/strict"
import { HELP, HELP_SECTIONS, execute, help, initialWorkspace } from "../lib/alpha.ts"

const run = (line) => execute(initialWorkspace(), line).output

test("help lists every section of the reference", () => {
  const written = HELP.split("\n").filter((line) => /^[A-Z]+$/.test(line))
  assert.deepEqual(Object.keys(HELP_SECTIONS), written.map((s) => s.toLowerCase()))
  for (const section of Object.keys(HELP_SECTIONS))
    assert.match(run("help"), new RegExp(`help ${section} `))
})
test("a section prints alone, by its name, another name or a command in it", () => {
  assert.match(run("help board"), /^BOARD\n/)
  assert.doesNotMatch(run("help board"), /WHITEBOARD|wb add/)
  for (const topic of ["whiteboard", "wb", "WB", "unlink", "canvas"])
    assert.match(run(`help ${topic}`), /^WHITEBOARD\n/)
  assert.equal(run("help task"), run("help board"))
  assert.equal(run("help feature"), run("help project"))
  assert.match(run("help keys"), /Ctrl\+R/)
  assert.equal(run("help all"), HELP)
})
test("an unknown topic says which sections there are", () => {
  assert.throws(() => help("pizza"), /board project game whiteboard/)
})
