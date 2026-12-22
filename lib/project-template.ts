// A starting point for a project: folders, columns and labels for its work, a
// first feature map and a document to write the idea down in. A game also gets
// a table of enemies and, in 3D, a first scene. It only ever adds, so it can be
// used in a workspace that is already in use, and it is a single step to undo.
// Pure, so it runs under `node --test`.
import type { Workspace, WhiteboardObject } from "./alpha.ts"
import { addTable, TABLE_STARTERS } from "./balance.ts"
import {
  addFeature,
  addNeed,
  arrangeFeatures,
  type NeedKind,
} from "./features.ts"
import { addFolder } from "./files.ts"
import { addScene, addSceneObject } from "./scene.ts"

export type GameKind = "2d" | "3d"
export type ProjectKind = "general" | "app" | GameKind
export const PROJECT_KINDS: ProjectKind[] = ["general", "app", "2d", "3d"]
export const isGame = (kind: ProjectKind): kind is GameKind =>
  kind === "2d" || kind === "3d"

type Named = [name: string, color: string]
type Starter = {
  name: string
  summary: string
  after?: string[]
  needs?: [NeedKind, string][]
}
type Template = {
  folders: { name: string; color: string; inside?: string[] }[]
  /** The column work passes through before it is called done. */
  check: string
  labels: Named[]
  features: Starter[]
  /** Headings of the document, each with a question to answer under it. */
  document: [title: string, hint: string][]
}

const game = (kind: GameKind): Template => ({
  folders: [
    ...(kind === "2d"
      ? [
          { name: "Sprites", color: "#60a5fa" },
          { name: "Tilesets", color: "#4ade80" },
          { name: "Backgrounds", color: "#c084fc" },
        ]
      : [
          { name: "Models", color: "#60a5fa" },
          { name: "Textures", color: "#4ade80" },
          { name: "Animations", color: "#c084fc" },
        ]),
    { name: "UI", color: "#f472b6" },
    { name: "Audio", color: "#fbbf24", inside: ["Sound effects", "Music"] },
    { name: "Playtests", color: "#f87171" },
  ],
  check: "Playtest",
  labels: [
    ["Design", "#c084fc"],
    ["Code", "#60a5fa"],
    ["Art", "#4ade80"],
    ["Audio", "#fbbf24"],
    ["Bug", "#f87171"],
  ],
  features: [
    {
      name: "Movement",
      summary: "How it feels to move, before anything else exists.",
      needs:
        kind === "2d"
          ? [["sprite", "Player sheet"]]
          : [
              ["model", "Player character"],
              ["animation", "Run and jump"],
            ],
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
      needs: [
        kind === "2d" ? ["sprite", "Enemy sheet"] : ["model", "Enemy"],
        ["sound", "Hit"],
      ],
    },
    {
      name: "First level",
      summary: "A small place that shows the loop from start to finish.",
      after: ["Camera", "Core loop"],
      needs: [
        kind === "2d" ? ["sprite", "Ground tiles"] : ["texture", "Ground"],
      ],
    },
    {
      name: "Menus and HUD",
      summary: "Start, pause, and what the player needs to know while playing.",
      after: ["Core loop"],
    },
  ],
  document: [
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
  ],
})

const TEMPLATES: Record<ProjectKind, Template> = {
  general: {
    folders: [
      { name: "Research", color: "#60a5fa" },
      { name: "Documents", color: "#4ade80" },
      { name: "Images", color: "#c084fc" },
      { name: "Final files", color: "#fbbf24" },
    ],
    check: "Review",
    labels: [
      ["Idea", "#c084fc"],
      ["Research", "#60a5fa"],
      ["Make", "#4ade80"],
      ["Waiting on someone", "#fbbf24"],
      ["Problem", "#f87171"],
    ],
    features: [
      {
        name: "Goal",
        summary: "What will be different when this is finished, and for whom.",
      },
      {
        name: "Research",
        summary: "What you need to find out before starting.",
        after: ["Goal"],
      },
      {
        name: "First version",
        summary: "The smallest version someone else could look at.",
        after: ["Research"],
      },
      {
        name: "Feedback",
        summary: "Show it to a few people and write down what they say.",
        after: ["First version"],
      },
      {
        name: "Final version",
        summary: "The first version with what you learned from the feedback.",
        after: ["Feedback"],
      },
      {
        name: "Share it",
        summary: "Where it goes, and who needs to hear about it.",
        after: ["Final version"],
      },
    ],
    document: [
      ["In one sentence", "What is it, and why does it matter?"],
      ["Who it is for", "Who will use it, see it or read it?"],
      ["What it needs", "Time, money, people and materials."],
      [
        "What makes it finished",
        "The smallest version worth showing to someone.",
      ],
      ["What could go wrong", "And what you would do about it."],
      ["Not this time", "Good ideas that will have to wait."],
    ],
  },
  app: {
    folders: [
      { name: "Designs", color: "#c084fc" },
      { name: "Images", color: "#60a5fa" },
      { name: "Copy", color: "#4ade80" },
      { name: "User tests", color: "#f87171" },
    ],
    check: "Review",
    labels: [
      ["Design", "#c084fc"],
      ["Frontend", "#60a5fa"],
      ["Backend", "#4ade80"],
      ["Content", "#fbbf24"],
      ["Bug", "#f87171"],
    ],
    features: [
      {
        name: "Main task",
        summary: "The one thing people come here to do, from start to finish.",
        needs: [["image", "Screen design"]],
      },
      {
        name: "Data",
        summary: "What has to be stored, and where.",
      },
      {
        name: "Accounts",
        summary: "Signing up, signing in and getting back in.",
        after: ["Data"],
      },
      {
        name: "First visit",
        summary: "What someone sees before they have made anything.",
        after: ["Main task"],
      },
      {
        name: "Settings",
        summary: "What people can change, and how they leave.",
        after: ["Accounts"],
      },
      {
        name: "Launch",
        summary: "A place to put it, a page about it, and a way to hear back.",
        after: ["Main task", "First visit", "Accounts"],
        needs: [["image", "Icon"]],
      },
    ],
    document: [
      ["In one sentence", "What does it do, and why would someone use it?"],
      ["Who it is for", "Who are they, and what do they use today?"],
      ["Main task", "What do they do, step by step?"],
      ["Look and feel", "Three apps or sites it should remind people of."],
      [
        "What makes it finished",
        "The smallest version worth showing to someone.",
      ],
      ["Not in this version", "Good ideas that will have to wait."],
    ],
  },
  "2d": game("2d"),
  "3d": game("3d"),
}

const escape = (text: string) =>
  text.replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!
  )

function projectDocument(
  w: Workspace,
  name: string,
  sections: Template["document"]
): WhiteboardObject {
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

/** Sets a workspace up for a project. Returns it with the project's folder. */
export function startProject(
  w: Workspace,
  name: string,
  kind: ProjectKind = "general"
): { workspace: Workspace; folder: string; name: string } {
  if (!name.trim())
    throw new Error(`A ${isGame(kind) ? "game" : "project"} needs a name.`)
  const template = TEMPLATES[kind]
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
  for (const { name: folderName, color, inside } of template.folders) {
    const made = folder(folderName, top, color)
    for (const inner of inside ?? []) folder(inner, made)
  }

  // Work is looked at once more before it is called done.
  const { check } = template
  if (!next.columns.some((c) => c.toLowerCase() === check.toLowerCase()))
    next = {
      ...next,
      columns: [...next.columns.slice(0, -1), check, ...next.columns.slice(-1)],
    }
  next = {
    ...next,
    labels: [
      ...next.labels,
      ...template.labels
        .filter(
          ([label]) =>
            !next.labels.some(
              (l) => l.name.toLowerCase() === label.toLowerCase()
            )
        )
        .map(([label, color]) => ({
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
    for (const feature of template.features) {
      const made = addFeature(next, feature.name, {
        summary: feature.summary,
        after: (feature.after ?? []).map((other) => ids.get(other)!),
      })
      next = made.workspace
      ids.set(feature.name, made.id)
      for (const [need, what] of feature.needs ?? [])
        next = addNeed(next, made.id, need, what)
    }
    next = arrangeFeatures(next)
  }

  next = {
    ...next,
    objects: [...next.objects, projectDocument(next, title, template.document)],
  }
  if (!isGame(kind)) return { workspace: next, folder: top, name: title }

  next = addTable(
    next,
    freeName(
      "Enemies",
      (next.tables ?? []).map((t) => t.name)
    ),
    TABLE_STARTERS.find((t) => t.id === "enemies")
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
