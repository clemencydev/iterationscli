// The order of the sidebar: which views are in which group, and which are put
// away under Hidden. Kept per browser. Pure, so it runs under `node --test`.
import type { View } from "./alpha.ts"

export type SidebarGroup = { name: string; views: View[] }
/** The last group, folded away at the bottom. */
export const HIDDEN = "HIDDEN"

/** Planning first, then the tools; what only games use has its own group. */
export const SIDEBAR: SidebarGroup[] = [
  { name: "PROJECT", views: ["features", "board", "whiteboard", "files"] },
  { name: "TOOLS", views: ["terminal", "balance", "annotate", "latex"] },
  { name: "GAME", views: ["scene", "assets"] },
  { name: "MORE", views: ["stats", "inbox", "history", "settings"] },
  { name: HIDDEN, views: [] },
]

const homeOf = (view: View) => SIDEBAR.find((g) => g.views.includes(view))!.name

/**
 * A saved order made whole: every view exactly once. A view it does not know,
 * because it was added since, goes to the end of the group it belongs to.
 */
export function readSidebar(saved: unknown): SidebarGroup[] {
  const lists = Array.isArray(saved) ? saved : []
  const seen = new Set<View>()
  const groups = SIDEBAR.map(({ name }) => {
    const views: unknown = lists.find((g) => g?.name === name)?.views
    return {
      name,
      views: (Array.isArray(views) ? views : []).filter((view): view is View => {
        const known = SIDEBAR.some((g) => g.views.includes(view))
        if (!known || seen.has(view)) return false
        seen.add(view)
        return true
      }),
    }
  })
  for (const { name, views } of SIDEBAR)
    groups
      .find((g) => g.name === name)!
      .views.push(...views.filter((view) => !seen.has(view)))
  return groups
}

/** Puts a view in a group, before another one or at the end. */
export function moveView(
  groups: SidebarGroup[],
  view: View,
  to: string,
  before?: View
): SidebarGroup[] {
  if (view === before) return groups
  return groups.map(({ name, views }) => {
    const rest = views.filter((v) => v !== view)
    if (name !== to) return { name, views: rest }
    const at = before ? rest.indexOf(before) : -1
    return {
      name,
      views: at < 0 ? [...rest, view] : rest.toSpliced(at, 0, view),
    }
  })
}

/** One place up or down, on into the next group that is not empty (or Hidden). */
export function stepView(
  groups: SidebarGroup[],
  view: View,
  step: 1 | -1
): SidebarGroup[] {
  const from = groups.findIndex((g) => g.views.includes(view))
  const { name, views } = groups[from]
  const at = views.indexOf(view)
  if (views[at + step])
    return moveView(groups, view, name, step < 0 ? views[at - 1] : views[at + 2])
  for (let i = from + step; groups[i]; i += step)
    if (groups[i].views.length || groups[i].name === HIDDEN)
      return moveView(
        groups,
        view,
        groups[i].name,
        step > 0 ? groups[i].views[0] : undefined
      )
  return groups
}

export const isHidden = (groups: SidebarGroup[], view: View) =>
  groups.some((g) => g.name === HIDDEN && g.views.includes(view))

/** Puts a view away, or back in the group it came with. */
export const toggleHidden = (groups: SidebarGroup[], view: View) =>
  moveView(groups, view, isHidden(groups, view) ? homeOf(view) : HIDDEN)
