import assert from "node:assert/strict"
import test from "node:test"
import {
  addTask,
  checkpoint,
  execute,
  initialWorkspace,
  normalizeWorkspace,
  revert,
  updateTask,
} from "../lib/alpha.ts"
import {
  addSoundGroup,
  assetType,
  clipFrameAt,
  clipFrames,
  guessSheet,
  loopJump,
  pickVariation,
  sheetFrames,
  soundGroupFromFolder,
  soundStats,
  spriteJson,
  textureReport,
  updateAsset,
  updateSoundGroup,
  zeroCrossing,
} from "../lib/assets.ts"
import { ticketFromMoment } from "../lib/playtest.ts"
import {
  addRow,
  addTable,
  addTableColumn,
  computeTable,
  curveValues,
  evaluate,
  fillColumn,
  parseCell,
  pasteCells,
  setCell,
  tableCsv,
  tableFromCsv,
  tableJson,
  updateColumn,
} from "../lib/balance.ts"
import {
  addFeature,
  addNeed,
  arrangeFeatures,
  buildOrder,
  connectFeature,
  deleteFeature,
  featureStatus,
  linkFeatureTask,
  updateFeature,
  updateNeed,
} from "../lib/features.ts"
import {
  addFile,
  addFolder,
  deleteFile,
  deleteFolder,
  fileKind,
  folderPath,
  ticketFiles,
  tieFile,
  usedBlobs,
} from "../lib/files.ts"
import {
  addLinkedFolder,
  diskKey,
  isLinkable,
  parseDiskKey,
  skipFolder,
  syncLinkedFolder,
} from "../lib/linked-folder.ts"
import {
  addScene,
  addSceneObject,
  deleteSceneObject,
  duplicateSceneObject,
  sceneJson,
  snapTo,
  updateSceneObject,
} from "../lib/scene.ts"
import { PROJECT_KINDS, startProject } from "../lib/project-template.ts"

const file = (w, name, extra = {}) =>
  addFile(w, { name, mime: "", size: 10, blob: `blob-${name}`, ...extra })
/** Makes features by name and returns the workspace with their ids. */
const features = (...names) => {
  let w = initialWorkspace()
  const ids = {}
  for (const name of names) {
    const made = addFeature(w, name)
    w = made.workspace
    ids[name] = made.id
  }
  return { w, ids }
}
const status = (w, id) =>
  featureStatus(
    w,
    w.features.find((f) => f.id === id)
  )

// ---- Assets ----------------------------------------------------------------

test("3D models are their own kind of file, whatever type the system gives them", () => {
  assert.equal(fileKind("", "hero.glb"), "model")
  assert.equal(fileKind("text/plain", "crate.OBJ"), "model")
  assert.equal(fileKind("model/gltf+json", "scene"), "model")
  assert.equal(fileKind("image/png", "glb.png"), "image")
})

test("images are told apart as sprites and textures by name, then by folder", () => {
  const folder = addFolder(initialWorkspace(), "Textures")
  const type = (name, extra) => {
    const made = file(folder.workspace, name, extra)
    return assetType(
      made.workspace,
      made.workspace.files.find((f) => f.id === made.id)
    )
  }
  assert.equal(type("hero_walk.png"), "sprite")
  assert.equal(type("StoneWall_Normal.png"), "texture")
  assert.equal(type("bricks.png"), undefined)
  assert.equal(type("bricks.png", { folder: folder.id }), "texture")
  // A frame size smaller than the picture; a picture's own size says nothing.
  const strip = { width: 256, height: 32 }
  assert.equal(type("slime_hop_32x32.png", strip), "sprite")
  assert.equal(type("banner_256x32.png", strip), undefined)
  // The name says more than the folder, and a choice says more than both.
  assert.equal(type("grass_tileset.png", { folder: folder.id }), "sprite")
  assert.equal(type("hero_walk.png", { asset: { role: "texture" } }), "texture")
  assert.equal(type("hit.wav"), "sound")
  assert.equal(type("notes.txt"), undefined)
})

test("asset settings merge, and undefined clears one", () => {
  const made = file(initialWorkspace(), "hero.png")
  let w = updateAsset(made.workspace, made.id, { role: "sprite" })
  w = updateAsset(w, made.id, { sprite: { frameWidth: 8, frameHeight: 8 } })
  assert.equal(w.files[0].asset.role, "sprite")
  w = updateAsset(w, made.id, { role: undefined })
  assert.deepEqual(w.files[0].asset, {
    sprite: { frameWidth: 8, frameHeight: 8 },
  })
})

test("a sheet's frame size is guessed from its name or its shape", () => {
  assert.deepEqual(guessSheet("hero_32x48.png", 128, 96), {
    frameWidth: 32,
    frameHeight: 48,
  })
  // The size of the whole picture is not a frame size.
  assert.deepEqual(guessSheet("hero_256x64.png", 256, 64), {
    frameWidth: 64,
    frameHeight: 64,
  })
  assert.deepEqual(guessSheet("column.png", 16, 64), {
    frameWidth: 16,
    frameHeight: 16,
  })
  assert.deepEqual(guessSheet("photo.png", 300, 200), {
    frameWidth: 300,
    frameHeight: 200,
  })
})

test("frames respect margin and spacing and leave out partial ones", () => {
  const frames = sheetFrames(
    { frameWidth: 16, frameHeight: 16, margin: 1, spacing: 2 },
    1 + 16 + 2 + 16 + 1,
    40
  )
  assert.deepEqual(
    frames.map((f) => [f.x, f.y]),
    [
      [1, 1],
      [19, 1],
      [1, 19],
      [19, 19],
    ]
  )
  assert.deepEqual(sheetFrames({ frameWidth: 0, frameHeight: 16 }, 64, 64), [])
})

test("clips loop, bounce, stop and run backwards", () => {
  const clip = { from: 2, to: 4, fps: 10, loop: "loop" }
  assert.deepEqual(
    [0, 0.1, 0.2, 0.3].map((t) => clipFrameAt(clip, t)),
    [2, 3, 4, 2]
  )
  assert.equal(clipFrameAt({ ...clip, loop: "once" }, 9), 4)
  assert.deepEqual(clipFrames({ ...clip, loop: "pingpong" }), [2, 3, 4, 3])
  assert.deepEqual(clipFrames({ from: 4, to: 2, loop: "loop" }), [4, 3, 2])
  assert.equal(clipFrameAt({ ...clip, fps: 0 }, 5), 2)
})

test("a sheet exports as Aseprite JSON with its clips as tags", () => {
  const json = JSON.parse(
    spriteJson(
      "hero.png",
      {
        frameWidth: 16,
        frameHeight: 16,
        clips: [
          { id: "a", name: "run", from: 1, to: 3, fps: 10, loop: "loop" },
        ],
      },
      64,
      16
    )
  )
  assert.equal(json.frames.length, 4)
  assert.deepEqual(json.frames[2].frame, { x: 32, y: 0, w: 16, h: 16 })
  assert.equal(json.frames[2].duration, 100)
  assert.deepEqual(json.meta.frameTags, [
    { name: "run", from: 1, to: 3, direction: "forward" },
  ])
})

test("texture sizes are checked for mipmaps and compression", () => {
  assert.deepEqual(textureReport(1024, 512).warnings, [])
  assert.equal(textureReport(1000, 1000).warnings.length, 1)
  assert.equal(textureReport(1001, 1000).warnings.length, 2)
  assert.equal(textureReport(8192, 8192).warnings.length, 1)
  assert.equal(textureReport(1024, 1024).compressed, 1398101)
})

test("sounds are measured for loudness, clipping and silence", () => {
  const rate = 1000
  const samples = new Float32Array(1000)
  for (let i = 200; i < 900; i++) samples[i] = i % 2 ? 0.5 : -0.5
  const stats = soundStats([samples], rate)
  assert.ok(Math.abs(stats.peak - -6.02) < 0.01)
  assert.equal(stats.clipped, 0)
  assert.equal(stats.leading, 0.2)
  assert.equal(stats.trailing, 0.1)
  assert.equal(soundStats([new Float32Array(500)], rate).leading, 0.5)
  assert.equal(soundStats([new Float32Array([1, -1])], rate).clipped, 2)
})

test("a loop that jumps is found, and a zero crossing near it", () => {
  const wave = Float32Array.from({ length: 400 }, (_, i) =>
    Math.sin((i / 100) * Math.PI * 2)
  )
  assert.ok(loopJump(wave, 0, 400) < 0.07)
  assert.ok(loopJump(wave, 0, 325) > 0.9)
  const crossing = zeroCrossing(wave, 290)
  assert.ok(Math.abs(crossing - 300) <= 1)
})

test("sound groups hold sounds only, and never repeat the last one", () => {
  const folder = addFolder(initialWorkspace(), "Steps")
  let w = folder.workspace
  const ids = []
  for (const name of ["a.wav", "b.wav", "notes.txt"]) {
    const made = file(w, name, { folder: folder.id })
    w = made.workspace
    ids.push(made.id)
  }
  const made = soundGroupFromFolder(w, folder.id)
  const group = made.workspace.sounds[0]
  assert.equal(group.name, "Steps")
  assert.deepEqual(group.fileIds, ids.slice(0, 2))
  for (let i = 0; i < 20; i++)
    assert.equal(pickVariation(group, ids[0]).fileId, ids[1])
  const flat = pickVariation(
    { ...group, pitch: 12, volume: 0 },
    undefined,
    () => 1
  )
  assert.equal(flat.rate, 2)
  assert.equal(flat.gain, 1)
  assert.equal(pickVariation({ ...group, fileIds: [] }), undefined)
  assert.throws(() => addSoundGroup(made.workspace, "steps"), /already exists/)
  const loud = updateSoundGroup(made.workspace, made.id, { pitch: 99 })
  assert.equal(loud.sounds[0].pitch, 12)
})

// ---- Features --------------------------------------------------------------

test("unfinished features block a feature; missing assets only keep it from being done", () => {
  const start = features("Movement", "Dash")
  const { ids } = start
  let w = connectFeature(start.w, ids.Dash, ids.Movement)
  w = addNeed(w, ids.Dash, "sound", "Whoosh")
  assert.deepEqual(status(w, ids.Dash), {
    state: "blocked",
    progress: 0,
    blockers: ['needs "Movement"'],
    missing: ["no sound yet: Whoosh"],
  })
  w = updateFeature(w, ids.Movement, { done: true })
  // It can be started with a stand-in.
  assert.equal(status(w, ids.Dash).state, "ready")
  const sound = file(w, "whoosh.wav")
  const need = w.features.find((f) => f.id === ids.Dash).assets[0]
  w = updateNeed(sound.workspace, ids.Dash, need.id, { fileId: sound.id })
  assert.deepEqual(status(w, ids.Dash).missing, [])
  // Deleting the file opens the need again.
  assert.equal(status(deleteFile(w, sound.id), ids.Dash).missing.length, 1)
  // Every ticket done is not enough while the sound is not there.
  w = addTask(deleteFile(w, sound.id), "Code it")
  w = linkFeatureTask(w, ids.Dash, w.tasks[0].id)
  w = updateTask(w, w.tasks[0].id, { done: true })
  assert.equal(status(w, ids.Dash).state, "building")
})

test("a feature moves from idea to done as its tickets do", () => {
  const { w: start, ids } = features("Dash")
  assert.equal(status(start, ids.Dash).state, "idea")
  let w = addTask(start, "Code it")
  w = addTask(w, "Tune it")
  for (const task of w.tasks) w = linkFeatureTask(w, ids.Dash, task.id)
  assert.equal(status(w, ids.Dash).state, "ready")
  w = updateTask(w, w.tasks[0].id, { done: true })
  assert.deepEqual(status(w, ids.Dash), {
    state: "building",
    progress: 0.5,
    blockers: [],
    missing: [],
  })
  w = updateTask(w, w.tasks[1].id, { done: true })
  assert.equal(status(w, ids.Dash).state, "done")
})

test("features cannot need each other in a circle", () => {
  const { w: start, ids } = features("A", "B", "C")
  let w = connectFeature(start, ids.B, ids.A)
  w = connectFeature(w, ids.C, ids.B)
  assert.throws(() => connectFeature(w, ids.A, ids.C), /circle/)
  assert.throws(() => connectFeature(w, ids.A, ids.A), /itself/)
  w = deleteFeature(w, ids.B)
  assert.deepEqual(w.features.find((f) => f.id === ids.C).after, [])
})

test("the build order and the layout put what is needed first", () => {
  const { w: start, ids } = features("Boss", "Combat", "Movement")
  let w = connectFeature(start, ids.Boss, ids.Combat)
  w = connectFeature(w, ids.Combat, ids.Movement)
  assert.deepEqual(
    buildOrder(w).map((f) => f.name),
    ["Movement", "Combat", "Boss"]
  )
  const x = Object.fromEntries(
    arrangeFeatures(w).features.map((f) => [f.name, f.x])
  )
  assert.ok(x.Movement < x.Combat && x.Combat < x.Boss)
})

// ---- Scenes ----------------------------------------------------------------

test("a scene holds shapes, models and pictures, each with its own name", () => {
  const scene = addScene(initialWorkspace(), "Level 1")
  let w = addSceneObject(scene.workspace, scene.id, "box").workspace
  w = addSceneObject(w, scene.id, "box").workspace
  const picture = file(w, "tree.png", { width: 100, height: 200 })
  w = picture.workspace
  const placed = addSceneObject(w, scene.id, w.files[0])
  const objects = placed.workspace.scenes[0].objects
  assert.deepEqual(
    objects.map((o) => o.name),
    ["Box", "Box 2", "tree"]
  )
  assert.equal(objects[2].shape, "picture")
  assert.deepEqual(objects[2].scale, [1, 2, 1])
  const sound = file(w, "hit.wav")
  assert.throws(
    () => addSceneObject(sound.workspace, scene.id, sound.workspace.files[1]),
    /models and pictures/
  )
})

test("scene objects move, copy and leave, and never scale to nothing", () => {
  const scene = addScene(initialWorkspace(), "Level 1")
  const box = addSceneObject(scene.workspace, scene.id, "box")
  let w = updateSceneObject(box.workspace, scene.id, box.id, {
    position: [1.00004, NaN, 2],
    scale: [0, 2, 2],
  })
  assert.deepEqual(w.scenes[0].objects[0].position, [1, 0, 2])
  assert.equal(w.scenes[0].objects[0].scale[0], 0.01)
  const copy = duplicateSceneObject(w, scene.id, box.id)
  w = copy.workspace
  assert.equal(w.scenes[0].objects[1].name, "Box 2")
  assert.notDeepEqual(
    w.scenes[0].objects[1].position,
    w.scenes[0].objects[0].position
  )
  w = deleteSceneObject(w, scene.id, box.id)
  assert.equal(w.scenes[0].objects.length, 1)
  assert.equal(JSON.parse(sceneJson(w, w.scenes[0])).objects[0].name, "Box 2")
  assert.equal(snapTo(1.3, 0.5), 1.5)
  assert.equal(snapTo(1.3, 0), 1.3)
})

// ---- Balance ---------------------------------------------------------------

test("formulas follow the usual order and refuse anything else", () => {
  const value = (name) => ({ damage: 10, rate: 2 })[name] ?? 0
  assert.equal(evaluate("damage * rate + 1", value), 21)
  assert.equal(evaluate("2 + 3 * 4 ^ 2", value), 50)
  assert.equal(evaluate("-2^2", value), -4)
  assert.equal(evaluate("2^-1", value), 0.5)
  assert.equal(evaluate("10 - 3 - 2", value), 5)
  assert.equal(evaluate("(damage - 4) / 3", value), 2)
  assert.equal(evaluate("max(damage, 12) + round(2.345, 2)", value), 14.35)
  for (const bad of [
    "",
    "2 +",
    "(2",
    "2 2",
    "alert(1)",
    "a.b",
    "constructor(1)",
  ])
    assert.throws(() => evaluate(bad, value), undefined, bad)
})

test("formula columns build on each other and report what is wrong", () => {
  const made = addTable(initialWorkspace(), "Weapons", {
    columns: [
      "Name",
      "Damage",
      { name: "Fire rate", formula: "row / 2" },
      { name: "DPS", formula: "damage * fire_rate" },
      { name: "Loop", formula: "loop + 1" },
      { name: "Bad", formula: "name * 2" },
    ],
    rows: [
      ["Sword", 10],
      ["Axe", 20],
    ],
  })
  const table = made.workspace.tables[0]
  const id = (name) => table.columns.find((c) => c.name === name).id
  const [first, second] = computeTable(table)
  assert.equal(first[id("DPS")].value, 5)
  assert.equal(second[id("DPS")].value, 20)
  assert.match(first[id("Loop")].error, /itself/)
  assert.match(first[id("Bad")].error, /not a number/)
})

test("curves start and end where they are told to", () => {
  for (const kind of [
    "linear",
    "ease-in",
    "ease-out",
    "s-curve",
    "exponential",
  ]) {
    const values = curveValues(kind, 10, 1000, 10)
    assert.equal(values[0], 10)
    assert.equal(values.at(-1), 1000)
    assert.deepEqual(
      values,
      [...values].sort((a, b) => a - b)
    )
  }
  assert.deepEqual(curveValues("exponential", 100, 400, 3), [100, 200, 400])
  assert.throws(() => curveValues("exponential", 0, 10, 3), /above zero/)
})

test("tables change cell by cell, and levels keep counting", () => {
  const made = addTable(initialWorkspace(), "Levels")
  let w = addRow(made.workspace, made.id)
  let table = w.tables[0]
  const [level, health] = table.columns
  assert.equal(table.rows.at(-1).cells[level.id], 11)
  w = fillColumn(w, made.id, health.id, curveValues("linear", 10, 110, 11))
  w = setCell(w, made.id, table.rows[0].id, health.id, 5)
  w = addTableColumn(w, made.id, "Double", "= health * 2")
  table = w.tables[0]
  const double = table.columns.at(-1)
  assert.equal(computeTable(table)[0][double.id].value, 10)
  assert.equal(computeTable(table)[10][double.id].value, 220)
  assert.throws(() => addTableColumn(w, made.id, "HEALTH"), /already/)
  // Filling a formula column makes it ordinary numbers.
  w = fillColumn(w, made.id, double.id, [1])
  assert.equal(w.tables[0].columns.at(-1).formula, undefined)
  w = updateColumn(w, made.id, double.id, { formula: "row" })
  assert.equal(w.tables[0].columns.at(-1).formula, "row")
})

test("tables survive a trip through CSV, and JSON uses plain keys", () => {
  const csv = 'Name,Max HP,Notes\r\nSword,12,"Sharp, ""very"""\nAxe,-3.5,\n'
  const made = addTable(initialWorkspace(), "Weapons", tableFromCsv(csv))
  const table = made.workspace.tables[0]
  assert.equal(
    tableCsv(table),
    'Name,Max HP,Notes\nSword,12,"Sharp, ""very"""\nAxe,-3.5,'
  )
  assert.deepEqual(JSON.parse(tableJson(table))[1], {
    name: "Axe",
    max_hp: -3.5,
    notes: null,
  })
  assert.deepEqual(tableFromCsv("a\ta\n1\t2").columns, ["a", "a 2"])
  assert.equal(parseCell("12 gold"), "12 gold")
  assert.equal(parseCell(""), "")
})

// ---- Linked folders --------------------------------------------------------

const onDisk = (path, modified = 1, size = 10) => ({
  path,
  modified,
  size,
  mime: "",
})

test("a linked folder mirrors what is on disk and keeps what files mean", () => {
  const linked = addLinkedFolder(initialWorkspace(), "Assets")
  let { workspace: w, counts } = syncLinkedFolder(linked.workspace, linked.id, [
    onDisk("hero.glb"),
    onDisk("Textures/Stone/wall.png"),
  ])
  assert.deepEqual(counts, { added: 2, changed: 0, missing: 0 })
  const wall = w.files.find((f) => f.name === "wall.png")
  assert.equal(folderPath(w, wall.folder), "Assets / Textures / Stone")

  w = addTask(w, "Make walls")
  w = tieFile(w, wall.id, w.tasks[0].id)
  // Nothing new: the very same workspace comes back, so nothing is saved.
  const again = [onDisk("hero.glb"), onDisk("Textures/Stone/wall.png")]
  assert.equal(syncLinkedFolder(w, linked.id, again).workspace, w)
  ;({ workspace: w, counts } = syncLinkedFolder(w, linked.id, [
    onDisk("Textures/Stone/wall.png", 2),
  ]))
  assert.deepEqual(counts, { added: 0, changed: 1, missing: 1 })
  const after = w.files.find((f) => f.id === wall.id)
  assert.notEqual(after.blob, wall.blob)
  assert.deepEqual(after.taskIds, [w.tasks[0].id])
  assert.ok(w.files.find((f) => f.name === "hero.glb").disk.missing)
})

test("a file removed from the explorer stays away, and unlinking takes the rest", () => {
  const linked = addLinkedFolder(initialWorkspace(), "Assets")
  const found = [onDisk("a.png"), onDisk("Sub/b.png")]
  let w = syncLinkedFolder(linked.workspace, linked.id, found).workspace
  w = deleteFile(w, w.files.find((f) => f.name === "a.png").id)
  w = syncLinkedFolder(w, linked.id, found).workspace
  assert.deepEqual(
    w.files.map((f) => f.name),
    ["b.png"]
  )
  const mine = file(w, "mine.txt", {
    folder: w.folders.find((f) => f.name === "Sub").id,
  })
  w = deleteFolder(mine.workspace, linked.id)
  assert.deepEqual(
    w.files.map((f) => f.name),
    ["mine.txt"]
  )
  assert.deepEqual(
    w.folders.map((f) => [f.name, f.linked]),
    [
      ["Assets", undefined],
      ["Sub", undefined],
    ]
  )
})

test("disk keys name a place, and engine folders are skipped", () => {
  const key = diskKey("root-id", { path: "a:b/c.png", modified: 5 })
  assert.deepEqual(parseDiskKey(key), {
    root: "root-id",
    modified: 5,
    path: "a:b/c.png",
  })
  assert.equal(parseDiskKey("0f8fad5b"), undefined)
  for (const name of [".git", "Library", "node_modules", "Temp"])
    assert.ok(skipFolder(name), name)
  assert.ok(!skipFolder("Textures"))
  assert.ok(isLinkable("a.FBX") && isLinkable("scene.bin"))
  assert.ok(!isLinkable("a.cs") && !isLinkable(".hidden.png"))
})

test("a rendered thumbnail counts as used, so it is not cleaned away", () => {
  const made = file(initialWorkspace(), "hero.glb", { thumb: "thumb-key" })
  assert.ok(usedBlobs(made.workspace).has("thumb-key"))
})

// ---- The template and the terminal -----------------------------------------

test("a new game sets up a workspace without touching what is there", () => {
  let w = addTask(initialWorkspace(), "Mine")
  w = addFeature(w, "My feature").workspace
  const made = startProject(w, "Cave", "3d")
  const next = made.workspace
  assert.deepEqual(next.tasks, w.tasks)
  assert.deepEqual(
    next.features.map((f) => f.name),
    ["My feature"]
  )
  assert.deepEqual(next.columns, ["Backlog", "In progress", "Playtest", "Done"])
  assert.ok(
    next.folders.some((f) => f.name === "Models" && f.parent === made.folder)
  )
  assert.equal(next.scenes.length, 1)
  // Twice over it makes a second game, not a mess.
  const twice = startProject(next, "Cave", "2d")
  assert.equal(twice.name, "Cave 2")
  assert.equal(twice.workspace.columns.length, 4)
  assert.equal(twice.workspace.labels.length, next.labels.length)
  assert.deepEqual(
    startProject(
      initialWorkspace(),
      "A <b>",
      "2d"
    ).workspace.objects[0].html.slice(0, 22),
    "<h1>A &lt;b&gt;</h1><h"
  )
})

test("every kind of project starts with a map that has no dead ends", () => {
  for (const value of PROJECT_KINDS) {
    const { workspace: w } = startProject(initialWorkspace(), "Thing", value)
    const game = value === "2d" || value === "3d"
    assert.equal(w.features.length, 6)
    // Features only wait for ones listed before them, so every link is real.
    for (const f of w.features) assert.ok(f.after.every(Boolean), f.name)
    assert.ok(w.columns.includes(game ? "Playtest" : "Review"))
    assert.equal(w.columns.at(-1), "Done")
    assert.equal(w.tables?.length ?? 0, game ? 1 : 0)
    assert.equal(w.scenes?.length ?? 0, value === "3d" ? 1 : 0)
    assert.equal(w.objects.length, 1)
  }
})

test("project new takes any kind and game new only games", () => {
  const run = (line) => execute(initialWorkspace(), line).workspace
  assert.ok(run('project new "Zine"').columns.includes("Review"))
  assert.ok(run('project new "Shop" app').labels.some((l) => l.name === "Backend"))
  assert.ok(run('project new "Cave" 2d').folders.some((f) => f.name === "Sprites"))
  assert.equal(run('game new "Cave"').scenes.length, 1)
  // A name on its own is a name, even when it is also a kind.
  assert.equal(run("project new app").folders[0].name, "app")
  assert.throws(() => run("game start"), /2d\|3d/)
  assert.throws(() => run("project new"), /needs a name/)
})

test("the terminal builds a feature map", () => {
  let w = initialWorkspace()
  const run = (line) => {
    const result = execute(w, line)
    w = result.workspace
    return result
  }
  assert.equal(run('game new "Cave" 2d').view, "features")
  const made = run("feature new Dash")
  assert.equal(made.show.id, w.features.at(-1).id)
  run('feature after Dash "Movement"')
  assert.match(
    run('feature need Dash sound "Whoosh"').output,
    /Waiting    needs "Movement"[^]*\[ \] sound: Whoosh/
  )
  assert.match(
    run('feature ticket Dash "Code the dash"').output,
    /Code the dash/
  )
  assert.equal(w.tasks.length, 1)
  run(`feature ticket "Core loop" ${w.tasks[0].id.slice(0, 8)}`)
  assert.equal(w.tasks.length, 1)
  w = file(w, "whoosh.wav").workspace
  run('feature fill Dash Whoosh "whoosh.wav"')
  run("feature done Movement")
  assert.match(run("feature next").output, /READY\n(.*\n)*\s+Dash/)
  assert.throws(() => run("feature after Movement Dash"), /circle/)
})

test("the terminal opens assets, scenes and tables", () => {
  let w = file(initialWorkspace(), "hero.glb").workspace
  const run = (line) => {
    const result = execute(w, line)
    w = result.workspace
    return result
  }
  assert.match(run("asset list models").output, /model {4}hero\.glb/)
  assert.deepEqual(run("asset open hero.glb").show, {
    view: "assets",
    id: w.files[0].id,
  })
  run('scene new "Level 1"')
  run('scene add "Level 1" box "Crate"')
  run('scene add "Level 1" hero.glb')
  assert.deepEqual(
    w.scenes[0].objects.map((o) => o.name),
    ["Crate", "hero"]
  )
  run("table new Enemies")
  const saved = run("balance export Enemies csv").save
  assert.equal(saved.name, "Enemies.csv")
  assert.match(saved.content, /^Level,Health,Damage\n1,,/)
  assert.equal(run("vsplit level").pane.view, "scene")
})

test("checkpoints bring back the map, and older ones leave it alone", () => {
  let w = checkpoint(initialWorkspace(), "empty")
  w = addFeature(w, "Dash").workspace
  w = checkpoint(w, "with dash")
  const changed = updateFeature(w, w.features[0].id, { name: "Roll" })
  assert.equal(revert(changed, w.commits[1].id).features[0].name, "Dash")
  assert.equal(revert(changed, w.commits[0].id).features[0].name, "Roll")
})

test("saved workspaces from before games, or damaged ones, still load", () => {
  const old = initialWorkspace()
  for (const key of ["features", "scenes", "tables", "sounds"]) delete old[key]
  const loaded = normalizeWorkspace(old)
  assert.deepEqual(
    [loaded.features, loaded.scenes, loaded.tables, loaded.sounds],
    [[], [], [], []]
  )
  const damaged = normalizeWorkspace({
    ...old,
    features: [{ id: "a", name: "A", after: ["gone"], assets: "no" }, null],
    scenes: [{ id: "s", name: "S", objects: [{ id: "x" }] }],
    tables: [{ id: "t", name: "T" }],
  })
  assert.deepEqual(damaged.features[0].after, [])
  assert.deepEqual(damaged.scenes[0].objects, [])
  assert.deepEqual(damaged.tables[0].rows, [])
})

test("pasting spreadsheet cells fills down and right, adds rows and skips formulas", () => {
  const made = addTable(initialWorkspace(), "Levels", {
    columns: ["Level", { name: "Double", formula: "level * 2" }, "Name"],
    rows: [
      [1, "", "a"],
      [2, "", "b"],
    ],
  })
  const table = made.workspace.tables[0]
  const w = pasteCells(
    made.workspace,
    made.id,
    table.rows[1].id,
    table.columns[0].id,
    "5\tignored\tHello, you\r\n6\t\tBye\r\n"
  )
  assert.equal(
    tableCsv(w.tables[0]),
    'Level,Double,Name\n1,2,a\n5,10,"Hello, you"\n6,12,Bye'
  )
  assert.equal(made.workspace.tables[0].rows.length, 2)
})

test("a comment on a playtest becomes a ticket with its frame and moment", () => {
  const clip = addFile(initialWorkspace(), {
    name: "run 3.mp4",
    mime: "video/mp4",
    size: 10,
    blob: "clip",
  })
  const made = ticketFromMoment(clip.workspace, {
    fileId: clip.id,
    at: 72.5,
    text: "Fell through the bridge",
    still: {
      blob: "frame",
      mime: "image/webp",
      size: 5,
      width: 640,
      height: 360,
    },
  })
  const task = made.workspace.tasks.find((t) => t.id === made.id)
  assert.equal(task.title, "Fell through the bridge")
  assert.deepEqual(task.moment, { fileId: clip.id, at: 72.5 })
  const files = ticketFiles(made.workspace, made.id)
  assert.deepEqual(files.map((f) => f.blob).sort(), ["clip", "frame"])
  assert.ok(files.every((f) => !f.name.includes(":")))
  // It survives being saved and opened again.
  assert.deepEqual(
    normalizeWorkspace(JSON.parse(JSON.stringify(made.workspace))).tasks.at(-1)
      .moment,
    task.moment
  )
})

test("a ticket from an empty or very long comment still has a sensible title", () => {
  const clip = addFile(initialWorkspace(), {
    name: "hit.wav",
    mime: "audio/wav",
    size: 10,
    blob: "clip",
  })
  const empty = ticketFromMoment(clip.workspace, {
    fileId: clip.id,
    at: 3,
    text: " ",
  })
  assert.match(empty.workspace.tasks.at(-1).title, /^hit\.wav at /)
  assert.equal(empty.workspace.tasks.at(-1).moment, undefined)
  const long = ticketFromMoment(clip.workspace, {
    fileId: clip.id,
    at: 3,
    text: "x".repeat(400),
  })
  assert.equal(long.workspace.tasks.at(-1).title.length, 120)
  assert.ok(long.workspace.tasks.at(-1).comments[0].includes("x".repeat(400)))
})

test("the gaps between drawings give a sheet's frame size away", () => {
  // Dots of `size` pixels in the middle of every w×h cell.
  const draw = (width, height, w, h, size, skip = () => false) => {
    const rgba = new Uint8ClampedArray(width * height * 4)
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++)
        if (
          Math.abs((x % w) + 0.5 - w / 2) <= size / 2 &&
          Math.abs((y % h) + 0.5 - h / 2) <= size / 2 &&
          !skip(Math.floor(x / w), Math.floor(y / h))
        )
          rgba[(y * width + x) * 4 + 3] = 255
    return rgba
  }
  assert.deepEqual(guessSheet("hero.png", 128, 64, draw(128, 64, 32, 32, 14)), {
    frameWidth: 32,
    frameHeight: 32,
  })
  // Frames that are not square, and a row that is not full.
  assert.deepEqual(
    guessSheet(
      "hero.png",
      96,
      96,
      draw(96, 96, 32, 48, 20, (x, y) => y === 1 && x === 2)
    ),
    { frameWidth: 32, frameHeight: 48 }
  )
  // One drawing is one frame, and a picture without gaps goes by its shape.
  assert.deepEqual(guessSheet("icon.png", 64, 64, draw(64, 64, 64, 64, 30)), {
    frameWidth: 64,
    frameHeight: 64,
  })
  assert.deepEqual(
    guessSheet(
      "tiles.png",
      128,
      32,
      new Uint8ClampedArray(128 * 32 * 4).fill(255)
    ),
    { frameWidth: 32, frameHeight: 32 }
  )
})
