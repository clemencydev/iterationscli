// The workspace terminal's commands for making games: game, feature, asset,
// sound, scene and balance. lib/alpha.ts `execute` hands them over; anything
// that is not one of these returns undefined and goes on to the rest.
import { addTask, type CommandResult, type Workspace } from "./alpha.ts"
import {
  ASSET_TYPES,
  addSoundGroup,
  assetFiles,
  assetType,
  deleteSoundGroup,
  soundGroupFromFolder,
  type AssetType,
} from "./assets.ts"
import {
  addTable,
  deleteTable,
  findTable,
  tableCsv,
  tableJson,
  tablesText,
  tableText,
} from "./balance.ts"
import {
  addFeature,
  addNeed,
  buildOrder,
  connectFeature,
  deleteFeature,
  featureStatus,
  featuresText,
  featureTasks,
  findFeature,
  linkFeatureTask,
  needFile,
  NEED_KINDS,
  STATE_NAMES,
  updateFeature,
  updateNeed,
  type Feature,
  type NeedKind,
} from "./features.ts"
import {
  fileKind,
  findFile,
  findFolder,
  folderPath,
  formatBytes,
} from "./files.ts"
import {
  isGame,
  PROJECT_KINDS,
  startProject,
  type ProjectKind,
} from "./project-template.ts"
import {
  addScene,
  addSceneObject,
  BASIC_SHAPES,
  deleteScene,
  findScene,
  scenesText,
  type SceneShape,
} from "./scene.ts"

const shortId = (id: string) => id.slice(0, 8)
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/** One feature as text: its state, what is in the way, tickets and assets. */
export function featureText(w: Workspace, feature: Feature) {
  const { state, progress, blockers } = featureStatus(w, feature)
  const after = feature.after.flatMap(
    (id) => (w.features ?? []).find((f) => f.id === id)?.name ?? []
  )
  const tasks = featureTasks(w, feature)
  return [
    `${shortId(feature.id)}  ${feature.name}`,
    ...(feature.summary ? [`  ${feature.summary}`] : []),
    `  State      ${STATE_NAMES[state]} · ${Math.round(progress * 100)}%`,
    ...(blockers.length ? [`  Waiting    ${blockers.join("; ")}`] : []),
    `  After      ${after.join(", ") || "nothing"}`,
    `  Tickets    ${tasks.length || "none"}`,
    ...tasks.map(
      (t) => `    ${shortId(t.id)}  [${t.done ? "x" : " "}] ${t.title}`
    ),
    `  Files      ${feature.assets.length || "none"}`,
    ...feature.assets.map((need) => {
      const file = needFile(w, need)
      return `    [${file ? "x" : " "}] ${need.kind}: ${need.name}${file ? `  <- ${file.name}` : ""}`
    }),
  ].join("\n")
}

/** What to work on now, and what is stopping the rest. */
export function nextText(w: Workspace) {
  const all = buildOrder(w).map((feature) => ({
    feature,
    ...featureStatus(w, feature),
  }))
  const list = (title: string, states: string[]) => {
    const found = all.filter((f) => states.includes(f.state))
    return found.length
      ? [
          title,
          ...found.map(
            ({ feature, blockers, missing }) =>
              `  ${feature.name}${blockers.length || missing.length ? ` — ${[...blockers, ...missing].join("; ")}` : ""}`
          ),
        ]
      : []
  }
  const lines = [
    ...list("IN PROGRESS", ["building"]),
    ...list("READY", ["ready"]),
    ...list("BLOCKED", ["blocked"]),
    ...list("IDEAS (no tickets or files yet)", ["idea"]),
  ]
  if (lines.length) return lines.join("\n")
  return all.length ? "Every feature is done." : featuresText(w)
}

export function executeGame(
  w: Workspace,
  verb: string | undefined,
  sub: string | undefined,
  args: string[]
): CommandResult | undefined {
  const result = (
    workspace: Workspace,
    output: string,
    more: Partial<CommandResult> = {}
  ): CommandResult => ({ workspace, output, ...more })
  const rest = (from = 0) => args.slice(from).join(" ").trim()

  if (verb === "project" || verb === "game") {
    const kinds = PROJECT_KINDS.filter((k) => verb === "project" || isGame(k))
    if (sub !== "new")
      throw new Error(`Use ${verb} new "Name" [${kinds.join("|")}].`)
    const last = args.at(-1)?.toLowerCase() as ProjectKind
    const named = args.length > 1 && kinds.includes(last)
    const kind = named ? last : verb === "game" ? "3d" : "general"
    const made = startProject(
      w,
      (named ? args.slice(0, -1) : args).join(" "),
      kind
    )
    return result(
      made.workspace,
      `"${made.name}" is set up: folders, a ${isGame(kind) ? "Playtest" : "Review"} column, labels, a feature map and a document on the whiteboard${isGame(kind) ? ", plus an Enemies table" : ""}. undo takes it all back.`,
      { view: "features" }
    )
  }

  if (verb === "feature" || verb === "features") {
    if (!sub || sub === "list") return result(w, featuresText(w))
    if (sub === "next") return result(w, nextText(w))
    if (sub === "new") {
      const made = addFeature(w, rest())
      return result(made.workspace, `Feature "${rest()}" is on the map.`, {
        view: "features",
        show: { view: "features", id: made.id },
      })
    }
    const actions =
      "show|done|reopen|rename|delete|after|free|need|fill|ticket|next"
    if (!actions.split("|").includes(sub))
      throw new Error(`Use feature list|new|${actions}.`)
    const feature = findFeature(w, args[0])
    const about = (next: Workspace) =>
      featureText(next, next.features!.find((f) => f.id === feature.id)!)
    if (sub === "show")
      return result(w, about(w), { show: { view: "features", id: feature.id } })
    if (sub === "done" || sub === "reopen") {
      const next = updateFeature(w, feature.id, { done: sub === "done" })
      return result(next, about(next))
    }
    if (sub === "rename") {
      return result(
        updateFeature(w, feature.id, { name: rest(1) }),
        "Feature renamed."
      )
    }
    if (sub === "delete")
      return result(
        deleteFeature(w, feature.id),
        `"${feature.name}" is off the map. Its tickets and files are untouched.`
      )
    if (sub === "after" || sub === "free") {
      const before = findFeature(w, args[1])
      return result(
        connectFeature(w, feature.id, before.id, sub === "after"),
        sub === "after"
          ? `"${feature.name}" comes after "${before.name}".`
          : `"${feature.name}" no longer waits for "${before.name}".`
      )
    }
    if (sub === "need") {
      const kind = args[1]?.toLowerCase() as NeedKind
      if (!NEED_KINDS.includes(kind) || !rest(2))
        throw new Error(
          `Use feature need "${feature.name}" ${NEED_KINDS.join("|")} "What it is".`
        )
      const next = addNeed(w, feature.id, kind, rest(2))
      return result(next, about(next))
    }
    if (sub === "fill") {
      const need = feature.assets.find((n) => same(n.name, args[1] ?? ""))
      if (!need)
        throw new Error(
          `Name one of the files it needs: ${feature.assets.map((n) => `"${n.name}"`).join(", ") || "it has none yet"}.`
        )
      const next = updateNeed(w, feature.id, need.id, {
        fileId: findFile(w, args[2]).id,
      })
      return result(next, about(next))
    }
    // ticket: an existing one by its ID, otherwise a new one by that title.
    const title = rest(1)
    if (!title) throw new Error(`Use feature ticket "${feature.name}" "Title".`)
    const existing = /^[\da-f-]{4,}$/i.test(title)
      ? w.tasks.filter((t) => t.id.startsWith(title.toLowerCase()))
      : []
    const added = existing.length === 1 ? w : addTask(w, title)
    const task = existing.length === 1 ? existing[0] : added.tasks.at(-1)!
    const next = linkFeatureTask(added, feature.id, task.id)
    return result(next, about(next))
  }

  if (verb === "asset" || verb === "assets") {
    if (!sub || sub === "list") {
      const type = args[0]?.toLowerCase().replace(/s$/, "") as AssetType
      if (args[0] && !ASSET_TYPES.includes(type))
        throw new Error(`Use asset list [${ASSET_TYPES.join("|")}].`)
      const lines = assetFiles(w)
        .map((file) => ({ file, type: assetType(w, file) }))
        .filter((a) => !args[0] || a.type === type)
        .map(({ file, type }) => {
          const path = folderPath(w, file.folder)
          return `${shortId(file.id)}  ${(type ?? "image").padEnd(8)} ${file.name}  ${formatBytes(file.size)}${path ? `  in ${path}` : ""}`
        })
      return result(
        w,
        lines.join("\n") ||
          "No game assets yet. Import models, images or sounds in Files, or link your project folder there."
      )
    }
    if (sub !== "open") throw new Error("Use asset list|open <file-id>.")
    const file = findFile(w, rest())
    if (!["model", "image", "audio"].includes(fileKind(file.mime, file.name)))
      throw new Error(`${file.name} is not a model, image or sound.`)
    return result(w, `Opened ${file.name}.`, {
      view: "assets",
      show: { view: "assets", id: file.id },
    })
  }

  if (verb === "sound") {
    const groups = w.sounds ?? []
    if (!sub || sub === "list")
      return result(
        w,
        groups
          .map(
            (g) =>
              `${shortId(g.id)}  ${g.name}  ${g.fileIds.length} sounds · pitch ±${g.pitch} · volume -${g.volume} dB`
          )
          .join("\n") ||
          'No sound groups yet. Try sound new "Footsteps" ["Folder"].'
      )
    if (sub === "new") {
      const folder = args[1] ? findFolder(w, args[1]) : undefined
      let made = folder
        ? soundGroupFromFolder(w, folder.id)
        : addSoundGroup(w, args[0] ?? "")
      if (folder && args[0])
        made = addSoundGroup(w, args[0], made.workspace.sounds!.at(-1)!.fileIds)
      const group = made.workspace.sounds!.at(-1)!
      return result(
        made.workspace,
        `Sound group "${group.name}": ${group.fileIds.length} sounds.`,
        { view: "assets", show: { view: "assets", id: null } }
      )
    }
    if (sub === "delete") {
      const group = groups.find(
        (g) => same(g.name, rest()) || (rest() && g.id.startsWith(rest()))
      )
      if (!group)
        throw new Error("Name a sound group. `sound list` shows them.")
      return result(
        deleteSoundGroup(w, group.id),
        `Sound group "${group.name}" deleted. Its files are untouched.`
      )
    }
    throw new Error("Use sound list|new|delete.")
  }

  if (verb === "scene" || verb === "scenes") {
    if (!sub || sub === "list") return result(w, scenesText(w))
    if (sub === "new") {
      const made = addScene(w, rest())
      return result(made.workspace, `Scene "${rest()}" created.`, {
        view: "scene",
        show: { view: "scene", id: made.id },
      })
    }
    if (!["open", "add", "delete"].includes(sub))
      throw new Error("Use scene list|new|open|add|delete.")
    const scene = findScene(w, sub === "add" ? args[0] : rest())
    if (sub === "delete")
      return result(deleteScene(w, scene.id), `Scene "${scene.name}" deleted.`)
    const show = {
      view: "scene" as const,
      show: { view: "scene" as const, id: scene.id },
    }
    if (sub === "open") return result(w, `Opened "${scene.name}".`, show)
    const what = args[1]?.toLowerCase() as SceneShape
    if (!what)
      throw new Error(
        `Use scene add "${scene.name}" ${BASIC_SHAPES.join("|")}|<file-id> ["Name"].`
      )
    const made = addSceneObject(
      w,
      scene.id,
      BASIC_SHAPES.includes(what) ? what : findFile(w, args[1]),
      rest(2) ? { name: rest(2) } : {}
    )
    const added = made.workspace
      .scenes!.find((s) => s.id === scene.id)!
      .objects.at(-1)!
    return result(
      made.workspace,
      `Added ${added.name} to "${scene.name}".`,
      show
    )
  }

  // "balance" is what the Tables view was called before.
  if (verb === "table" || verb === "tables" || verb === "balance") {
    if (!sub || sub === "list") return result(w, tablesText(w))
    if (sub === "new") {
      const made = addTable(w, rest())
      return result(made.workspace, `Table "${rest()}" created.`, {
        view: "balance",
        show: { view: "balance", id: made.id },
      })
    }
    if (!["show", "open", "delete", "export"].includes(sub))
      throw new Error("Use table list|new|show|open|export|delete.")
    if (sub === "export") {
      const last = args.at(-1)?.toLowerCase()
      const format = last === "csv" || last === "json" ? last : undefined
      const table = findTable(w, (format ? args.slice(0, -1) : args).join(" "))
      const csv = format === "csv"
      return result(w, `Downloading "${table.name}".`, {
        save: {
          name: `${table.name}.${csv ? "csv" : "json"}`,
          content: csv ? tableCsv(table) : tableJson(table),
          type: csv ? "text/csv" : "application/json",
        },
      })
    }
    const table = findTable(w, rest())
    if (sub === "delete")
      return result(deleteTable(w, table.id), `Table "${table.name}" deleted.`)
    if (sub === "show") return result(w, tableText(table))
    return result(w, `Opened "${table.name}".`, {
      view: "balance",
      show: { view: "balance", id: table.id },
    })
  }
}
