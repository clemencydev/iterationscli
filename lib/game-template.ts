// A starting point for a game: folders for its assets, columns and labels for
// its work, a first feature map, a design document and a balance table. It
// only ever adds, so it can be used in a workspace that is already in use, and
// it is a single step to undo. Pure, so it runs under `node --test`.
import type { Workspace, WhiteboardObject } from "./alpha.ts"
import { addTable } from "./balance.ts"
import {
  addFeature,
  addNeed,
  arrangeFeatures,
  type NeedKind,
} from "./features.ts"
import { addFolder } from "./files.ts"
import { addScene, addSceneObject } from "./scene.ts"

export type GameKind = "2d" | "3d"

const FOLDERS: Record<GameKind, [name: string, color: string][]> = {
  "2d": [
    ["Sprites", "#60a5fa"],
    ["Tilesets", "#4ade80"],
    ["Backgrounds", "#c084fc"],
    ["UI", "#f472b6"],
  ],
  "3d": [
    ["Models", "#60a5fa"],
    ["Textures", "#4ade80"],
    ["Animations", "#c084fc"],
    ["UI", "#f472b6"],
  ],
}
const LABELS: [name: string, color: string][] = [
  ["Design", "#c084fc"],
  ["Code", "#60a5fa"],
  ["Art", "#4ade80"],
  ["Audio", "#fbbf24"],
  ["Bug", "#f87171"],
]
type Starter = {
  name: string
  summary: string
  after?: string[]
  needs?: Record<GameKind, [NeedKind, string][]>
}
const FEATURES: Starter[] = [
  {
    name: "Movement",
    summary: "How it feels to move, before anything else exists.",
    needs: {
      "2d": [["sprite", "Player sheet"]],
      "3d": [
        ["model", "Player character"],
        ["animation", "Run and jump"],
      ],
    },
  },
  {
    name: "Camera",
    summary: "What the player sees while moving.",
    after: ["Movement"],
  },
  {
    name: "Core loop",
    summary: "The thing the player does over and over, and why it is fun.",
    after: ["Movement"],
  },
  {
    name: "First enemy",
    summary: "One opponent or obstacle that tests the core loop.",
    after: ["Core loop"],
    needs: {
      "2d": [
        ["sprite", "Enemy sheet"],
        ["sound", "Hit"],
      ],
      "3d": [
        ["model", "Enemy"],
        ["sound", "Hit"],
      ],
    },
  },
  {
    name: "First level",
    summary: "A small place that shows the loop from start to finish.",
    after: ["Camera", "Core loop"],
    needs: {
      "2d": [["sprite", "Ground tiles"]],
      "3d": [["texture", "Ground"]],
    },
  },
  {
    name: "Menus and HUD",
    summary: "Start, pause, and what the player needs to know while playing.",
    after: ["Core loop"],
  },
]

const escape = (text: string) =>
  text.replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!
  )

function designDocument(w: Workspace, name: string): WhiteboardObject {
  const sections: [string, string][] = [
    ["In one sentence", "What is it, and why would someone play it?"],
    ["The player", "Who are they, and what can they do?"],
    ["Core loop", "Do what, get what, to do what better?"],
    [
      "Look and sound",
      "Three games, films or pictures it should remind people of.",
    ],
    [
      "What makes it finished",
      "The smallest version worth showing to someone.",
    ],
    ["Not in this game", "Good ideas that will have to wait."],
  ]
  // To the right of whatever is on the whiteboard already.
  const right = w.objects.length
    ? Math.max(...w.objects.map((o) => o.x + Math.max(0, o.width))) + 60
    : 160
  return {
    id: crypto.randomUUID(),
    kind: "document",
    x: right,
    y: 110,
    width: 460,
    height: 560,
    html: [
      `<h1>${escape(name)}</h1>`,
      ...sections.map(([title, hint]) => `<h2>${title}</h2><p>${hint}</p>`),
    ].join(""),
    text: [name, ...sections.flat()].join("\n"),
  }
}

/** `base`, or `base 2`, `base 3`, … when something already has that name. */
function freeName(base: string, taken: string[]) {
  const used = new Set(taken.map((name) => name.toLowerCase()))
  if (!used.has(base.toLowerCase())) return base
  for (let n = 2; ; n++)
    if (!used.has(`${base} ${n}`.toLowerCase())) return `${base} ${n}`
}

/** Sets a workspace up for a game. Returns it with the game's folder. */
export function startGame(
  w: Workspace,
  name: string,
  kind: GameKind = "3d"
): { workspace: Workspace; folder: string; name: string } {
  if (!name.trim()) throw new Error("A game needs a name.")
  const title = freeName(
    name.trim(),
    (w.folders ?? []).filter((f) => !f.parent).map((f) => f.name)
  )
  let next = w
  const folder = (folderName: string, parent?: string, color?: string) => {
    const made = addFolder(next, folderName, { parent, color })
    next = made.workspace
    return made.id
  }
  const top = folder(title)
  for (const [folderName, color] of FOLDERS[kind])
    folder(folderName, top, color)
  const audio = folder("Audio", top, "#fbbf24")
  folder("Sound effects", audio)
  folder("Music", audio)
  folder("Playtests", top, "#f87171")

  // Work is played before it is called done.
  if (!next.columns.some((c) => c.toLowerCase() === "playtest"))
    next = {
      ...next,
      columns: [
        ...next.columns.slice(0, -1),
        "Playtest",
        ...next.columns.slice(-1),
      ],
    }
  next = {
    ...next,
    labels: [
      ...next.labels,
      ...LABELS.filter(
        ([label]) =>
          !next.labels.some((l) => l.name.toLowerCase() === label.toLowerCase())
      ).map(([label, color]) => ({
        id: crypto.randomUUID(),
        name: label,
        color,
        scope: "global" as const,
      })),
    ],
  }

  // A first map, only where there is none: these are placeholders to rename.
  if (!next.features?.length) {
    const ids = new Map<string, string>()
    for (const feature of FEATURES) {
      const made = addFeature(next, feature.name, {
        summary: feature.summary,
        after: (feature.after ?? []).map((other) => ids.get(other)!),
      })
      next = made.workspace
      ids.set(feature.name, made.id)
      for (const [need, what] of feature.needs?.[kind] ?? [])
        next = addNeed(next, made.id, need, what)
    }
    next = arrangeFeatures(next)
  }

  next = { ...next, objects: [...next.objects, designDocument(next, title)] }
  next = addTable(
    next,
    freeName(
      "Enemies",
      (next.tables ?? []).map((t) => t.name)
    ),
    {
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
    }
  ).workspace
  if (kind === "3d") {
    const scene = addScene(
      next,
      freeName(
        "Level 1",
        (next.scenes ?? []).map((s) => s.name)
      )
    )
    next = addSceneObject(scene.workspace, scene.id, "floor").workspace
  }
  return { workspace: next, folder: top, name: title }
}
