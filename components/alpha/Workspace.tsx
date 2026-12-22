"use client"

import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type FormEvent,
  useCallback,
} from "react"
import {
  RiArtboardLine,
  RiBarChart2Line,
  RiBox3Line,
  RiEqualizerLine,
  RiFolder3Line,
  RiFunctions,
  RiHistoryLine,
  RiImage2Line,
  RiInboxArchiveLine,
  RiKanbanView,
  RiMarkPenLine,
  RiMindMap,
  RiTable2,
  RiTerminalLine,
  type RemixiconComponentType,
} from "@remixicon/react"
import {
  addPaletteColor,
  addTask,
  addWhiteboardObject,
  resolveArrow,
  resolveView,
  deleteLabel,
  checkpoint,
  DEFAULT_PALETTE,
  describeObject,
  drawingGroups,
  execute,
  lineEnds,
  linkItems,
  linkSymbol,
  HELP,
  confettiOn,
  initialWorkspace,
  isHexColor,
  isWorkspace,
  linkObjectToTask,
  mergeProposal,
  normalizeWorkspace,
  parseProposals,
  removePaletteColor,
  revert,
  setLabelColor,
  THEMES,
  uid,
  updateTask,
  VERSION,
  VIEWS,
  type CommandResult,
  type Label,
  type Task,
  type View,
  type Workspace as WorkspaceData,
} from "@/lib/alpha"
import {
  familyFromFile,
  isFontFile,
  MAX_FONT_BYTES,
  parseGoogleFont,
  type SavedFont,
} from "@/lib/font"
import { applyFont, readSavedFont, saveFont } from "@/lib/font-client"
import { WorkspaceCommands } from "@/contexts/TerminalContext/commands"
import { useCompletion } from "@/hooks/use-completion"
import { authClient } from "@/lib/authClient"
import {
  HIDDEN,
  isHidden,
  moveView,
  readSidebar,
  SIDEBAR,
  stepView,
  toggleHidden,
  type SidebarGroup,
} from "@/lib/sidebar"
import { useWorkspaceSync, type SyncStatus } from "@/hooks/use-workspace-sync"
import {
  ASIDE_STORAGE,
  readAside,
  writeAside,
  type SetAside,
} from "@/lib/sync"
import type { Sources } from "@/lib/completion"
import styles from "./workspace.module.css"
import { useTheme } from "next-themes"
import dynamic from "next/dynamic"
import Link from "next/link"
import Board from "./Board"
import Icon from "./Icon"
import LiveCursors, { Avatar, People } from "./LiveCursors"
import Ticket from "./Ticket"
import Whiteboard from "./Whiteboard"
import { applySelection } from "@/lib/whiteboard-selection"
import Menu from "./Menu"
import TrendChart from "./TrendChart"
import ShellTerminal, { type LogEntry } from "./ShellTerminal"
import { Divider, PaneChooser, PaneTree, VIEW_DRAG } from "./Panes"
import {
  closePane,
  findBlank,
  findLeaf,
  findView,
  isLayout,
  leaf,
  leaves,
  nextLeaf,
  onlyPane,
  placeView,
  resizeSplit,
  setView as setPaneView,
  splitPane,
  type Pane,
  type Zone,
} from "@/lib/panes"
import { useAuthenticate } from "@/hooks/use-authenticate"
import {
  nodeProgress,
  completions,
} from "@/lib/progress"
import { confetti } from "@/lib/confetti"
import {
  addFile,
  ensureTicketFolder,
  ensureVideoFolder,
  fileKind,
  fileProject,
  folderName,
  folderPath,
  isTexSource,
  projectFiles,
  texProjects,
  usedBlobs,
} from "@/lib/files"
import { download, getBlob, keepStorage, mediaSize, pruneBlobs, putBlob } from "@/lib/file-store"
import {
  editsCsv,
  editsEdl,
  editsSrt,
  videoSources,
  type Annotation,
} from "@/lib/annotations"
import { assetType } from "@/lib/assets"
import {
  featureStatus,
  STATE_NAMES,
} from "@/lib/features"
import { addScene, addSceneObject } from "@/lib/scene"
import { writePlayhead } from "@/lib/video-playhead"
import { useLinkedFolders } from "@/hooks/use-linked-folders"
import AssetView from "./AssetView"
import BalanceView from "./BalanceView"
import FeatureMap from "./FeatureMap"
import { DEFAULT_SCHEME, SCHEMES } from "@/lib/themes"
import { useSiteScheme } from "@/lib/theme-client"
import Annotator from "./Annotator"
import LatexEditor, { type LatexOpen } from "./LatexEditor"
import { createLatexProject } from "@/lib/latex-project"
import { TEMPLATES } from "@/lib/latex"
import FloatingFiles from "./FloatingFiles"
import Sharing from "./Sharing"
import { useSharedFiles } from "@/hooks/use-shared-files"
import { useSharedWorkspace } from "@/hooks/use-shared-workspace"
import type { Person } from "@/lib/presence"
import { comeBackTo, sharedBlobs, sharedHref } from "@/lib/shared-client"
import { LOCAL, personal, QUIET } from "@/lib/shared-doc"
import type { RoomStatus } from "@/lib/shared-room"
import FileExplorer, { type Place } from "./FileExplorer"
import {
  banner,
  builtin,
  confirmPrompt,
  detectShell,
  isShell,
  promptSegments,
  remember,
  SHELL_TITLES,
  windowTitle,
  type ShellFlavor,
} from "@/lib/shell"

// Brings three.js, so only when a scene is looked at.
const SceneView = dynamic(() => import("./SceneView"), {
  ssr: false,
  loading: () => <p className={styles.loading}>Opening the scene builder…</p>,
})

const STORAGE = "iterationscli.alpha.v1"
const actions = {
  terminal:"Clear terminal", board:"New ticket", ticket:"Edit ticket title",
  whiteboard:"Add sticky note", annotate:"Play or pause media", latex:"Compile document"
}
const shortcutStorage = "iterations.focus-shortcuts.v1"
const names: Record<View, string> = {
  terminal: "Terminal",
  board: "Tickets",
  whiteboard: "Whiteboard",
  features: "Feature map",
  scene: "Scene builder",
  assets: "Assets",
  balance: "Tables",
  files: "Files",
  annotate: "Annotate",
  latex: "LaTeX",
  stats: "Statistics",
  inbox: "Incoming",
  history: "History",
  settings: "Customize",
}
const icons: Record<View, RemixiconComponentType> = {
  terminal: RiTerminalLine,
  board: RiKanbanView,
  whiteboard: RiArtboardLine,
  features: RiMindMap,
  scene: RiBox3Line,
  assets: RiImage2Line,
  balance: RiTable2,
  files: RiFolder3Line,
  annotate: RiMarkPenLine,
  latex: RiFunctions,
  stats: RiBarChart2Line,
  inbox: RiInboxArchiveLine,
  history: RiHistoryLine,
  settings: RiEqualizerLine,
}
/** The icon of a view, sized by the text around it. */
function ViewIcon({ view }: { view: View }) {
  const Icon = icons[view]
  return <Icon className={styles.viewIcon} aria-hidden="true" />
}
/** Views that fill their pane and do their own scrolling. */
const FILLING = new Set<View>([
  "board",
  "features",
  "scene",
  "assets",
  "balance",
  "files",
  "annotate",
  "latex",
])
const syncText: Record<SyncStatus, string> = {
  checking: "Checking…",
  local: "Saved in this browser",
  "signed-out": "Saved in this browser",
  synced: "Saved",
  saving: "Saving…",
  error: "Saved in this browser only",
}
const sharedText: Record<RoomStatus, string> = {
  opening: "Opening…",
  synced: "Saved",
  saving: "Saving…",
  offline: "Offline. Changes send when you are back",
  "signed-out": "Signed out",
  gone: "You are no longer in this workspace",
  reset: "Opening…",
  refused: "Your latest change could not be shared",
}
const VIEW_ONLY = "You can view this workspace but not change it."
const stamp = (w: WorkspaceData): WorkspaceData => ({
  ...w,
  updated: new Date().toISOString(),
})
/** Accent, pen and the like, as last set in any shared workspace. */
const SHARED_SETTINGS = "iterations:shared-settings"
const SHELL_STORAGE = "iterations:shell"
const HISTORY_STORAGE = "iterations:history"
const LAYOUT_STORAGE = "iterations:layout"
const SIDEBAR_STORAGE = "iterations:sidebar"
const labelStyle = (label: Label) =>
  ({ "--label": label.color }) as CSSProperties

/**
 * Confetti for whatever an edit finished: a ticket completed, or a column,
 * node or the whole board reaching 100%.
 */
function celebrate(before: WorkspaceData, after: WorkspaceData) {
  if (!confettiOn(after)) return
  const finished = completions(before, after)
  if (!finished.length) return
  const big = finished.filter((c) => c.kind !== "task").length
  confetti({ size: 1 + big, accent: after.accent })
}

/** Brings the open tab into the part of the bar that shows. */
const showTab = (tab: HTMLElement | null) =>
  tab?.scrollIntoView({ block: "nearest", inline: "nearest" })

/** A shared workspace's name as one word, for prompts. */
const workspaceSlug = (name = "") =>
  name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "") || "shared"

/** Puts the keyboard inside a pane that is on screen. */
function enterPane(id: string) {
  const pane = document.querySelector<HTMLElement>(`[data-pane="${id}"]`)
  if (!pane) return
  const target =
    pane.querySelector<HTMLElement>("#alpha-command") ??
    pane.querySelector<HTMLElement>("[data-option]") ??
    pane.querySelector<HTMLElement>("[data-keys]") ??
    pane
  target.focus({ preventScroll: true })
}

/** The workspace in this browser, or the shared one with the given id. */
export default function Workspace({ shared }: { shared?: string }) {
  const { resolvedTheme, setTheme } = useTheme()
  const [w, setW] = useState<WorkspaceData>(initialWorkspace)
  // The workspace as of the last change, for work that finishes later (an
  // import, a save) and must build on what is there by then.
  const live = useRef(w)
  useEffect(() => {
    // In a shared workspace somebody else's change may be ahead of what is on
    // screen, so there everything that changes it sets this itself.
    if (!shared) live.current = w
  })
  const [bindings,setBindings] = useState<Record<string,string>>({})
  useEffect(()=>{
    try {
      const saved=JSON.parse(localStorage.getItem(shortcutStorage)??"{}")
      if(saved && typeof saved==="object")
        // Ctrl+Shift+U switches tabs now, so it is no longer free to choose.
        setBindings(Object.fromEntries(Object.entries(saved as Record<string,string>).filter(([,key])=>key!=="u")))
    } catch { /* Defaults remain available without storage. */ }
  },[])
  const [ready, setReady] = useState(false)
  // The site theme: a terminal color scheme for the whole website.
  const [scheme, chooseScheme] = useSiteScheme()
  /** The file open in Annotate, and unsaved annotations by file. */
  const [annotating, setAnnotating] = useState<string | null>(null)
  const [drafts, setDrafts] = useState<Record<string, Annotation>>({})
  /** The folder the file explorer is showing. */
  const [explorerOpen, setExplorerOpen] = useState(false)
  const [filePlace, setFilePlace] = useState<Place>({ type: "all" })
  /** What each game view has open: a feature, scene, file or table. */
  const [showing, setShowing] = useState<Partial<Record<View, string | null>>>(
    {}
  )
  const choose = (view: View) => (id: string | null) =>
    setShowing((prev) => ({ ...prev, [view]: id }))
  /** The LaTeX document open in the editor, and the file of it being shown. */
  const [latexOpen, setLatexOpen] = useState<LatexOpen>(null)
  const [storageError, setStorageError] = useState("")
  // Undo and redo: workspaces as they were before and after each change.
  const past = useRef<WorkspaceData[]>([])
  const future = useRef<WorkspaceData[]>([])
  const lastChange = useRef(0)
  // The views on screen: a tree of panes (lib/panes.ts) and the one the
  // keyboard belongs to. Each view is shown at most once.
  // A first visit opens on the feature map.
  const [layout, setLayout] = useState<Pane<View>>(() =>
    leaf<View>("features", "main")
  )
  const [focus, setFocus] = useState("main")
  /** A view being dragged from the sidebar, a tab or a pane's bar. */
  const [dragView, setDragView] = useState<View | null>(null)
  /** Where in the sidebar it would land: before a view, or last in the group. */
  const [dropAt, setDropAt] = useState<{ group: string; before?: View } | null>(
    null
  )
  const [groups, setGroups] = useState<SidebarGroup[]>(SIDEBAR)
  const [showHidden, setShowHidden] = useState(false)
  const arrange = (next: SidebarGroup[]) => {
    setGroups(next)
    try {
      localStorage.setItem(SIDEBAR_STORAGE, JSON.stringify(next))
    } catch {
      // The order lasts for this visit only.
    }
  }
  /** Share of the width the panes keep when a ticket or docked terminal sits beside them. */
  const [sideRatio, setSideRatio] = useState(0.62)
  /** The view the terminal last `cd`-ed to. */
  const [cwd, setCwd] = useState<View | null>(null)
  /** Pane to move keyboard focus into once it has rendered. */
  const pendingFocus = useRef<string | null>(null)
  /** The pane commands open views in, and the view they last put there. */
  const besideTerminal = useRef<{ id: string; view: View } | null>(null)
  const panes = leaves(layout)
  const focused = findLeaf(layout, focus) ?? panes[0]
  /** The view the keyboard is in; an empty pane counts as its neighbour. */
  const view: View =
    focused.view ?? panes.find((pane) => pane.view)?.view ?? "terminal"
  const [tabs, setTabs] = useState<View[]>(["features"])
  const [splitTask, setSplitTask] = useState<string | null>(null)
  const [boardCamera, setBoardCamera] = useState({ x: 0, y: 0, zoom: 1 })
  const boardSize = useRef({ width: 1000, height: 600 })
  const boardCenter = () => ({
    x: (boardSize.current.width / 2 - boardCamera.x) / boardCamera.zoom,
    y: (boardSize.current.height / 2 - boardCamera.y) / boardCamera.zoom,
  })
  const [terminalOpen, setTerminalOpen] = useState(false)
  const [terminalMode, setTerminalMode] = useState<
    "modal" | "floating" | "split"
  >("modal")
  const [sidebarHidden, setSidebarHidden] = useState(false)
  const [terminalPosition, setTerminalPosition] = useState({ x: 80, y: 80 })
  const floatingTerminal = useRef<HTMLDivElement>(null)
  const terminalDrag = useRef<{
    x: number
    y: number
    left: number
    top: number
  } | null>(null)
  const terminalDialog = useRef<HTMLDialogElement>(null)
  const mainPrompt = useRef<HTMLInputElement>(null)
  const popupPrompt = useRef<HTMLInputElement>(null)
  const [notice, setNotice] = useState("")
  // Long enough to read, then out of the way.
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(""), 4000 + notice.length * 50)
    return () => clearTimeout(timer)
  }, [notice])
  const [selected, setSelected] = useState<string | null>(null)
  const [whiteboardFocus, setWhiteboardFocus] = useState<{
    id: string
    request: number
  } | null>(null)
  const [confirm, setConfirm] = useState<CommandResult["confirm"]>()
  const reviewedState = useRef<WorkspaceData | null>(null)
  const [command, setCommand] = useState("")
  const [log, setLog] = useState<LogEntry[]>([])
  const [commands, setCommands] = useState<string[]>([])
  // The terminal dresses as the shell of the visitor's operating system
  // unless they picked one with the `shell` command.
  const [shellChoice, setShellChoice] = useState<ShellFlavor | "auto">("auto")
  const [deviceShell, setDeviceShell] = useState<ShellFlavor>("bash")
  const shell = shellChoice === "auto" ? deviceShell : shellChoice
  const { user } = useAuthenticate() ?? {}
  const [pendingJson, setPendingJson] = useState("")
  const [font, setFont] = useState<SavedFont | null>(null)
  const [fontInput, setFontInput] = useState("")
  const [fontMessage, setFontMessage] = useState("")
  const [fontBusy, setFontBusy] = useState(false)

  const dialog = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const timer = setTimeout(() => {
      setFont(readSavedFont())
      const device = detectShell(
        (navigator as { userAgentData?: { platform?: string } }).userAgentData
          ?.platform ||
          navigator.platform ||
          navigator.userAgent
      )
      setDeviceShell(device)
      let flavor = device
      try {
        const chosen = localStorage.getItem(SHELL_STORAGE)
        if (isShell(chosen)) {
          setShellChoice(chosen)
          flavor = chosen
        }
        const past: unknown = JSON.parse(
          localStorage.getItem(HISTORY_STORAGE) ?? "[]"
        )
        if (Array.isArray(past))
          setCommands(
            past.filter((line) => typeof line === "string").slice(-200)
          )
        setGroups(
          readSidebar(
            JSON.parse(localStorage.getItem(SIDEBAR_STORAGE) ?? "null")
          )
        )
        const saved: unknown = JSON.parse(
          localStorage.getItem(LAYOUT_STORAGE) ?? "null",
          // Layouts saved before the Whiteboard rename used "canvas".
          (key, value) => key === "view" && value === "canvas" ? "whiteboard" : value
        )
        if (isLayout(saved, VIEWS)) {
          const shown = leaves(saved)
          setLayout(saved)
          setFocus(shown[0].id)
          setTabs(shown.flatMap((pane) => (pane.view ? [pane.view] : [])))
        }
      } catch {
        // No saved shell, history or layout: start fresh.
      }
      try {
        const raw = localStorage.getItem(STORAGE)
        let loaded = initialWorkspace()
        if (raw) {
          const saved: unknown = JSON.parse(raw)
          if (!isWorkspace(saved)) throw new Error("Invalid saved workspace")
          loaded = normalizeWorkspace(saved)
          if (!shared) setW(loaded)
        }
        if (shared) {
          // Its contents come from the server; only these are this person's.
          const own = JSON.parse(localStorage.getItem(SHARED_SETTINGS) ?? "null")
          live.current = {
            ...live.current,
            ...personal(loaded),
            ...(own && typeof own === "object" ? own : {}),
          }
          setW(live.current)
          setSettled(true)
          return
        }
        setLog([
          {
            kind: "banner",
            text: banner(flavor, {
              version: VERSION,
              workspace: "personal",
              tasks: loaded.tasks.length,
              done: loaded.tasks.filter((t) => t.done).length,
              incoming: loaded.proposals.length,
            }),
          },
        ])
        setAsideList(readAside())
        setReady(true)
      } catch {
        setStorageError(
          shared
            ? "This browser is blocking storage, which shared workspaces need."
            : "Saved workspace could not be loaded. Recover your browser data before clearing storage; autosave is disabled."
        )
      }
    }, 0)
    return () => clearTimeout(timer)
  }, [shared])
  /** The workspace as another tab saved it: not this tab's to save again. */
  const fromTab = useRef<WorkspaceData | null>(null)
  useEffect(() => {
    if (!ready || fromTab.current === w) return
    if (shared) {
      try {
        localStorage.setItem(SHARED_SETTINGS, JSON.stringify(personal(w)))
      } catch {
        // They last for this visit only.
      }
      return
    }
    try {
      localStorage.setItem(STORAGE, JSON.stringify(w))
    } catch {
      const timer = setTimeout(
        () =>
          setStorageError(
            "Browser storage is full or unavailable. Export a backup now; recent changes may not survive a reload."
          ),
        0
      )
      return () => clearTimeout(timer)
    }
  }, [w, ready, shared])
  /** This browser's own settings are in place, so a shared workspace may open. */
  const [settled, setSettled] = useState(false)
  const [username, setUsername] = useState<string | null>(null)
  /** What the others in a shared workspace are told about this person. */
  const me = useMemo(
    () => ({
      name: username ?? "Someone",
      view,
      ticket: selected ?? splitTask,
    }),
    [username, view, selected, splitTask]
  )
  const {
    state: sharing,
    room,
    presence,
    people,
    awareness,
  } = useSharedWorkspace(
    settled ? shared : undefined,
    (contents, first) => {
      const next = { ...live.current, ...contents }
      // What somebody else finished is celebrated here too.
      if (!first && document.visibilityState === "visible")
        celebrate(live.current, next)
      live.current = next
      setW(next)
      if (!first) return
      setLog([
        {
          kind: "banner",
          text: banner(shell, {
            version: VERSION,
            workspace: workspaceSlug(room.current?.name),
            tasks: next.tasks.length,
            done: next.tasks.filter((t) => t.done).length,
            incoming: next.proposals.length,
          }),
        },
      ])
      setReady(true)
    },
    me
  )
  const [sharingOpen, setSharingOpen] = useState(false)
  /** What to call this workspace in a prompt. */
  const promptName = shared ? workspaceSlug(sharing?.name) : "personal"
  // Mirrors the workspace to the signed-in account when Supabase is configured;
  // otherwise this stays "local" and browser storage is the only copy.
  const [aside, setAsideList] = useState<SetAside[]>([])
  /** Opens a workspace that came from elsewhere. Undo must not go back past it. */
  const adopt = useCallback((next: WorkspaceData) => {
    past.current = []
    future.current = []
    live.current = next
    setW(next)
  }, [])
  const sync = useWorkspaceSync(w, ready && !shared, (remote, kept) => {
    adopt(remote)
    if (!kept) return
    setAsideList(readAside())
    setNotice(
      "Opened the workspace from your account. What was in this browser is kept in Customize, under Your data."
    )
  })
  const signedIn = sync === "synced" || sync === "saving" || (!!shared && ready)
  useEffect(() => {
    if (!signedIn) return
    let current = true
    void authClient.GetUser().then(({ user }) => {
      if (current && user) setUsername(user.username)
    })
    return () => {
      current = false
    }
  }, [signedIn])
  // Follows changes made in another tab. Without this, whichever tab saved
  // last would write its own older copy over the other's work.
  useEffect(() => {
    if (!ready || shared) return
    const follow = (raw: string | null) => {
      if (!raw) return
      try {
        const saved: unknown = JSON.parse(raw)
        if (
          !isWorkspace(saved) ||
          (saved.updated ?? "") === (live.current.updated ?? "")
        )
          return
        const next = normalizeWorkspace(saved)
        fromTab.current = next
        adopt(next)
      } catch {
        // Not a workspace: keep what is here.
      }
    }
    // What is stored is always the latest save of any tab, even when it is an
    // account's workspace that was last changed before this one.
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE) follow(localStorage.getItem(STORAGE))
      if (event.key === ASIDE_STORAGE) setAsideList(readAside())
    }
    // A tab restored from the back/forward cache was not told while away.
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) follow(localStorage.getItem(STORAGE))
    }
    window.addEventListener("storage", onStorage)
    window.addEventListener("pageshow", onShow)
    return () => {
      window.removeEventListener("storage", onStorage)
      window.removeEventListener("pageshow", onShow)
    }
  }, [ready, shared, adopt])
  // Shortly after opening, drop stored file contents nothing refers to any
  // more. Only then: during a session a deleted file can still be undone.
  useEffect(() => {
    if (!ready || shared) return
    const timer = setTimeout(async () => {
      const keep = usedBlobs(live.current)
      for (const earlier of [...past.current, ...future.current])
        for (const key of usedBlobs(earlier)) keep.add(key)
      for (const { workspace } of readAside())
        for (const key of usedBlobs(workspace)) keep.add(key)
      try {
        for (const key of await sharedBlobs()) keep.add(key)
        await pruneBlobs(keep)
      } catch {
        // Without knowing what shared workspaces use, delete nothing.
      }
    }, 8000)
    return () => clearTimeout(timer)
  }, [ready, shared])
  useEffect(() => {
    if (!ready) return
    try {
      localStorage.setItem(HISTORY_STORAGE, JSON.stringify(commands))
    } catch {
      // History is a convenience; losing it is fine.
    }
  }, [commands, ready])
  useEffect(() => {
    if (!ready) return
    try {
      localStorage.setItem(LAYOUT_STORAGE, JSON.stringify(layout))
    } catch {
      // The layout is rebuilt in a few keystrokes.
    }
  }, [layout, ready])
  // After a pane is opened or switched to from the keyboard, put the keyboard
  // in it: the prompt for the terminal, the first control anywhere else.
  useEffect(() => {
    const id = pendingFocus.current
    if (!id) return
    pendingFocus.current = null
    enterPane(id)
  })
  useEffect(() => {
    if (terminalOpen && terminalMode === "modal") {
      terminalDialog.current?.showModal()
    } else terminalDialog.current?.close()
    if (terminalOpen) popupPrompt.current?.focus()
  }, [terminalOpen, terminalMode])
  useEffect(() => {
    const clamp = () => {
      const rect = floatingTerminal.current?.getBoundingClientRect()
      if (!rect) return
      setTerminalPosition((p) => ({
        x: Math.max(0, Math.min(p.x, window.innerWidth - rect.width)),
        y: Math.max(0, Math.min(p.y, window.innerHeight - 48)),
      }))
    }
    const frame = requestAnimationFrame(clamp)
    window.addEventListener("resize", clamp)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener("resize", clamp)
    }
  }, [terminalOpen, terminalMode])
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!ready || event.defaultPrevented) return
      // Undo, redo, splitting and moving between panes (these may repeat, and
      // on a Mac they use ⌘).
      if (!event.altKey && keys.current.pane(event)) return
      if (event.repeat || event.altKey || event.metaKey) return
      if (event.ctrlKey && event.key.toLowerCase() === "y") {
        event.preventDefault()
        setSelected(null)
        setTerminalOpen((open) => !open)
        return
      }
      // Ctrl+` puts the keyboard back at the prompt from anywhere.
      if (event.ctrlKey && event.key === "`") {
        event.preventDefault()
        if (terminalOpen) popupPrompt.current?.focus()
        else keys.current.terminal()
        return
      }
      const typing =
        event.target instanceof HTMLElement &&
        !!event.target.closest(
          "input,textarea,select,[contenteditable=true],[role=textbox]"
        )
      if (event.target instanceof Element && event.target.closest("[data-scope=annotate],[data-scope=latex],[data-scope=ticket]") && !event.ctrlKey && event.key !== "Escape") return
      if (!typing && !event.ctrlKey && event.key.toLowerCase() === "m") {
        event.preventDefault()
        setTerminalMode((mode) =>
          mode === "modal"
            ? "floating"
            : mode === "floating"
              ? "split"
              : "modal"
        )
        setTerminalOpen(true)
      }
      if (!typing && !event.ctrlKey && event.key === "Tab" && !event.shiftKey) {
        event.preventDefault()
        setSidebarHidden((hidden) => !hidden)
      }
      if (event.key === "Escape" && terminalOpen && terminalMode !== "modal") {
        event.preventDefault()
        setTerminalOpen(false)
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [ready, terminalOpen, terminalMode])
  useEffect(() => {
    if (selected) dialog.current?.showModal()
    else dialog.current?.close()
  }, [selected])

  /** Whether changes made now are taken: not for viewers, or once removed. */
  const editable = () => {
    const open = room.current
    return (
      !shared ||
      (!!open &&
        open.role !== "viewer" &&
        open.status !== "gone" &&
        open.status !== "reset")
    )
  }
  const sending = useSharedFiles(
    shared,
    room,
    w,
    ready,
    sharing?.role !== "viewer",
    setNotice
  )
  const whereabouts = (person: Person) =>
    names[person.view as View] ?? "this workspace"
  /** Goes to where somebody else is working. */
  const follow = (person: Person) => {
    if (person.ticket && w.tasks.some((t) => t.id === person.ticket)) {
      setSelected(null)
      setSplitTask(person.ticket)
    }
    if (!(VIEWS as string[]).includes(person.view)) return
    open(person.view as View)
    const at = person.path[person.path.length - 1]
    if (person.view === "whiteboard" && at?.anchor === "board")
      setBoardCamera((camera) => ({
        ...camera,
        x: boardSize.current.width / 2 - at.x * 1000 * camera.zoom,
        y: boardSize.current.height / 2 - at.y * camera.zoom,
      }))
  }
  /**
   * Every edit to the workspace goes through here so it can be undone. Edits
   * that follow each other closely (a drag, a burst of typing) are one step.
   */
  const commit = (next: WorkspaceData) => {
    if (shared) {
      if (!editable())
        throw new Error(
          room.current?.status === "gone" ? sharedText.gone : VIEW_ONLY
        )
      const stamped = stamp(next)
      room.current!.shared.apply(live.current, stamped, LOCAL)
      celebrate(live.current, stamped)
      live.current = stamped
      setW(stamped)
      return
    }
    const now = Date.now()
    if (now - lastChange.current > 600 || !past.current.length)
      past.current = [...past.current, live.current].slice(-100)
    lastChange.current = now
    future.current = []
    const stamped = stamp(next)
    celebrate(live.current, stamped)
    live.current = stamped
    setW(stamped)
  }
  /** Steps back (undo) or forward (redo). Returns false at either end. */
  const travel = (direction: "undo" | "redo") => {
    if (shared) {
      // Only this person's own changes; what others did since stays.
      const open = room.current
      if (!open || !editable() || !open.shared.travel(direction)) return false
      live.current = { ...live.current, ...open.shared.read() }
      setW(live.current)
      return true
    }
    const from = direction === "undo" ? past : future
    const to = direction === "undo" ? future : past
    const target = from.current[from.current.length - 1]
    if (!target) return false
    from.current = from.current.slice(0, -1)
    to.current = [...to.current, w]
    // The next edit starts a step of its own.
    lastChange.current = 0
    setW(stamp(target))
    return true
  }

  const change = (
    fn: (current: WorkspaceData) => WorkspaceData,
    message?: string
  ) => {
    try {
      const current = live.current
      const next = fn(current)
      if (next !== current) commit(next)
      if (message) setNotice(message)
      return true
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "Something went wrong."
      )
      return false
    }
  }
  const addTab = (next: View) =>
    setTabs((prev) => (prev.includes(next) ? prev : [...prev, next]))
  /** Moves the keyboard to a pane (and, once rendered, into it). */
  const focusPane = (id: string) => {
    pendingFocus.current = id
    setFocus(id)
  }
  /**
   * Shows a view: the pane already showing it gets the keyboard, otherwise it
   * replaces what the focused pane shows.
   */
  const open = (next: View) => {
    const shown = findView(layout, next)
    if (shown) focusPane(shown.id)
    else {
      setLayout(setPaneView(layout, focused.id, next))
      pendingFocus.current = focused.id
    }
    addTab(next)
  }
  /**
   * Splits a pane (the focused one unless `target` is given). With a view it
   * opens beside the pane; without, an empty pane asks what to open. "row"
   * puts the new pane to the right, "column" below.
   */
  const splitWith = (
    direction: "row" | "column",
    next: View | null,
    { target = focused.id, keepFocus = false } = {}
  ) => {
    const side = direction === "row" ? "right" : "bottom"
    if (next === null) {
      // One empty pane at a time: asking twice goes back to the first.
      const blank = findBlank(layout)
      if (blank) return focusPane(blank.id)
      const added = leaf<View>(null)
      setLayout(splitPane(layout, target, side, added))
      return focusPane(added.id)
    }
    const placed = placeView(layout, next, target, side)
    setLayout(placed.layout)
    addTab(next)
    if (!keepFocus) focusPane(placed.id)
  }
  /**
   * Puts a view on screen for a command, with the keyboard left at the prompt.
   * The terminal has one pane for this: the next view takes the last one's
   * place, or a few commands would squeeze the terminal to nothing. A pane
   * that has been given something else since is left alone.
   */
  const showBeside = (next: View) => {
    if (findView(layout, next)) return
    const last = besideTerminal.current
    const reuse = !!last && findLeaf(layout, last.id)?.view === last.view
    const placed = placeView(
      layout,
      next,
      reuse ? last.id : focused.id,
      reuse ? "center" : "right"
    )
    besideTerminal.current = { id: placed.id, view: next }
    setLayout(placed.layout)
    addTab(next)
  }
  const closePaneById = (id: string) => {
    if (panes.length < 2) return false
    const index = panes.findIndex((pane) => pane.id === id)
    const next = closePane(layout, id)
    setLayout(next)
    if (focus === id) {
      const rest = leaves(next)
      focusPane(rest[Math.min(index, rest.length - 1)].id)
    }
    return true
  }
  const dropView = (target: string, zone: Zone) => {
    if (!dragView) return
    const placed = placeView(layout, dragView, target, zone)
    setLayout(placed.layout)
    addTab(dragView)
    focusPane(placed.id)
    setDragView(null)
  }
  const closeTab = (tab: View) => {
    const index = tabs.indexOf(tab)
    const rest = tabs.filter((t) => t !== tab)
    if (!rest.length) {
      const fallback = tab==="terminal" ? "board" : "terminal"
      setTabs([fallback])
      setLayout(setPaneView(layout,focused.id,fallback))
      focusPane(focused.id)
      return
    }
    setTabs(rest)
    const shown = findView(layout, tab)
    if (!shown) return
    // With other panes around the pane goes; the last pane shows another tab.
    if (!closePaneById(shown.id)) {
      setLayout(setPaneView(layout, shown.id, rest[Math.max(0, index - 1)]))
      focusPane(shown.id)
    }
  }
  /** What a draggable view (sidebar entry, tab) needs to be dropped on a pane. */
  const dragProps = (dragged: View) => ({
    draggable: true,
    onDragStart: (event: DragEvent<HTMLElement>) => {
      event.dataTransfer.setData(VIEW_DRAG, dragged)
      event.dataTransfer.effectAllowed = "move"
      setDragView(dragged)
    },
    onDragEnd: () => {
      setDragView(null)
      setDropAt(null)
    },
  })
  /**
   * What makes a row of the sidebar somewhere to drop: over its upper half the
   * view lands before it, over its lower half before the row after it. A
   * heading has no halves.
   */
  const dropProps = (group: string, before?: View, next?: View | null) => {
    const place = (event: DragEvent<HTMLElement>) => {
      const box = event.currentTarget.getBoundingClientRect()
      const row = event.currentTarget.className === styles.navItem
      const lower = row && event.clientY > box.top + box.height / 2
      return { group, before: lower ? (next ?? undefined) : before }
    }
    return {
      onDragOver: (event: DragEvent<HTMLElement>) => {
        if (!dragView) return
        event.preventDefault()
        event.dataTransfer.dropEffect = "move"
        const at = place(event)
        if (dropAt?.group !== at.group || dropAt.before !== at.before)
          setDropAt(at)
      },
      onDrop: (event: DragEvent<HTMLElement>) => {
        if (!dragView) return
        event.preventDefault()
        const at = place(event)
        arrange(moveView(groups, dragView, at.group, at.before))
        setDragView(null)
        setDropAt(null)
      },
    }
  }
  const undo = () => {
    const done = travel("undo")
    setNotice(done ? "Undone." : "Nothing to undo.")
    return done
  }
  const redo = () => {
    const done = travel("redo")
    setNotice(done ? "Redone." : "Nothing to redo.")
    return done
  }
  /**
   * Applies a change that is bookkeeping rather than something to undo: it
   * does not become an undo step (a file's size after its text was saved).
   */
  const amend = (fn: (current: WorkspaceData) => WorkspaceData) => {
    const current = live.current
    const next = fn(current)
    if (next === current || !editable()) return
    const stamped = stamp(next)
    if (shared) room.current!.shared.apply(current, stamped, QUIET)
    live.current = stamped
    setW(stamped)
  }
  const linked = useLinkedFolders(w, ready && !shared, {
    change,
    amend,
    notify: setNotice,
  })
  const links = shared
    ? {
        ...linked,
        link: async () => {
          setNotice(
            "A folder on this computer cannot be read by anyone else. Import its files instead."
          )
          return null
        },
      }
    : linked
  /** Opens a view at one of its things: a feature, scene, file or table. */
  const show = (next: View, id: string) => {
    choose(next)(id)
    setSelected(null)
    open(next)
  }
  /** Opens a document, or one file of it, in the LaTeX editor. */
  const openLatex = (target: LatexOpen) => {
    setLatexOpen(target)
    if (target) {
      setSelected(null)
      open("latex")
    }
  }
  /**
   * Opens a file where it is worked on: models in Assets, LaTeX and other text
   * TeX reads in the LaTeX editor, everything else in Annotate. Null goes back
   * to choosing.
   */
  const annotate = (id: string | null) => {
    const file = id ? (live.current.files ?? []).find((f) => f.id === id) : null
    if (file && fileKind(file.mime, file.name) === "model")
      return show("assets", file.id)
    if (file && isTexSource(file.name))
      return openLatex({
        folder: fileProject(live.current, file.id),
        file: file.id,
      })
    setAnnotating(id)
    if (id) {
      setSelected(null)
      open("annotate")
    }
  }
  /** Opens a file as what it is to the game, or as any other file. */
  const openAsset = (id: string) => {
    const file = (live.current.files ?? []).find((f) => f.id === id)
    if (file && assetType(live.current, file)) show("assets", id)
    else annotate(id)
  }
  /** Opens a recording at the moment a ticket was made of. */
  const openMoment = ({ fileId, at }: { fileId: string; at: number }) => {
    const file = (live.current.files ?? []).find((f) => f.id === fileId)
    if (!file) return setNotice("That recording is not in Files any more.")
    const { sources, duration } = drafts[fileId] ?? file.annotation ?? {}
    const parts = videoSources(
      {
        name: file.name,
        blob: file.blob,
        duration: file.duration ?? duration ?? 0,
      },
      sources
    )
    const part = Math.max(0, parts.findLastIndex((p) => at >= p.start))
    writePlayhead(
      fileId,
      {
        source: part,
        blob: parts[part].blob,
        seconds: at - parts[part].start,
        ended: false,
      },
      Symbol("moment")
    )
    annotate(fileId)
  }
  /** Puts a model or picture into the scene being built, or into a first one. */
  const addToScene = (fileId: string) => {
    let id = ""
    const done = change((current) => {
      const file = (current.files ?? []).find((f) => f.id === fileId)
      if (!file) throw new Error("File not found.")
      const scenes = current.scenes ?? []
      let next = current
      id = (scenes.find((s) => s.id === showing.scene) ?? scenes[0])?.id ?? ""
      if (!id) {
        const made = addScene(current, "Level 1")
        next = made.workspace
        id = made.id
      }
      return addSceneObject(next, id, file).workspace
    })
    if (done) show("scene", id)
  }
  /**
   * Imports files: their bytes go to this device's file store, their
   * descriptions into the workspace (a folder, or a ticket's own folder).
   */
  async function importFiles(
    picked: File[],
    where: { folder?: string; taskId?: string; videoId?: string } = {}
  ) {
    const stored: {
      file: File
      blob: string
      size: Awaited<ReturnType<typeof mediaSize>>
    }[] = []
    let failed = ""
    for (const file of picked) {
      try {
        const kind = fileKind(file.type, file.name)
        const size = await mediaSize(file, kind)
        if (where.videoId && (kind !== "video" || !size?.duration))
          throw new Error(`Could not read "${file.name}" as a video clip.`)
        const blob = await putBlob(file)
        stored.push({ file, blob, size })
      } catch (error) {
        failed = error instanceof Error ? error.message : "Import failed."
        break
      }
    }
    if (!stored.length) {
      setNotice(failed || "Nothing was imported.")
      return []
    }
    keepStorage()
    const ids: string[] = []
    const imported = change(
      (current) => {
        let next = current
        let folder = where.folder
        if (where.videoId) {
          const made = ensureVideoFolder(next, where.videoId)
          next = made.workspace
          folder = made.id
        }
        if (!folder && where.taskId) {
          const made = ensureTicketFolder(next, where.taskId)
          next = made.workspace
          folder = made.id
        }
        if (folder && !(next.folders ?? []).some((f) => f.id === folder))
          folder = undefined
        for (const item of stored) {
          const added = addFile(next, {
            name: item.file.name,
            mime: item.file.type || "application/octet-stream",
            size: item.file.size,
            blob: item.blob,
            folder,
            ...(item.size ?? {}),
          })
          next = added.workspace
          if (fileKind(item.file.type, item.file.name) === "video" &&
              !next.folders?.some((f) => f.id === folder && f.videoId))
            next = ensureVideoFolder(next, added.id).workspace
          ids.push(added.id)
        }
        return next
      },
      failed
        ? `Imported ${stored.length} of ${picked.length}. ${failed}`
        : `Imported ${stored.length} file${stored.length === 1 ? "" : "s"}.`
    )
    return imported ? ids : []
  }
  async function downloadWorkspaceFile(
    fileId: string,
    format: "file" | "csv" | "edl" | "srt" = "file"
  ) {
    const target = (live.current.files ?? []).find((f) => f.id === fileId)
    if (!target) return
    const ann = drafts[target.id] ?? target.annotation ?? {}
    const base = target.name.replace(/\.[^.]+$/, "")
    try {
      if (format === "csv" || format === "edl" || format === "srt") {
        const original = target.copyOf
          ? (live.current.files ?? []).find((f) => f.id === target.copyOf)
          : undefined
        const duration = target.duration ?? ann.duration ?? 0
        if (!duration && !ann.sources?.length) {
          return setNotice("Open the video in Annotate first so its duration is known.")
        }
        const exported = {
          name: original?.name ?? target.name,
          sources: ann.sources,
          clipOrder: ann.clipOrder,
          duration,
          edits: ann.edits ?? [],
          marks: ann.marks ?? [],
          fps: ann.fps ?? 30,
        }
        if (format === "csv") download(`${base}.edits.csv`, editsCsv(exported), "text/csv")
        else if (format === "edl") download(`${base}.edl`, editsEdl(exported))
        else download(`${base}.srt`, editsSrt(exported))
        return
      }
      const blob = await getBlob(target.blob)
      if (!blob) return setNotice("This file has not arrived yet. Whoever added it needs to open the workspace once.")
      download(target.name, blob)
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not download.")
    }
  }
  /** Puts a file on the whiteboard, sized to the picture when it is one. */
  const placeOnWhiteboard = (fileId: string, at?: {x:number;y:number}) =>
    change((current) => {
      const file = (current.files ?? []).find((f) => f.id === fileId)
      const added = addWhiteboardObject(current, "file", "", at ?? boardCenter(), !!at)
      const ratio =
        file?.width && file.height ? file.height / file.width : undefined
      return {
        ...added,
        objects: added.objects.map((o, i) =>
          i === added.objects.length - 1
            ? {
                ...o,
                fileId,
                ...(ratio
                  ? {
                      height: Math.round(
                        Math.min(520, Math.max(120, o.width * ratio)) + 34
                      ),
                    }
                  : {}),
              }
            : o
        ),
      }
    }, "Added to the whiteboard.")
  // Workspace-wide keys. The listener is registered once, so it reaches the
  // current state through this ref.
  const keys = useRef({
    terminal: () => {},
    pane: (() => false) as (event: KeyboardEvent) => boolean,
  })
  useEffect(() => {
    keys.current = {
      terminal: () => open("terminal"),
      pane: (event) => {
        const key = event.key.toLowerCase()
        const target = event.target as HTMLElement | null
        const typing = !!target?.closest?.(
          "input,textarea,select,[contenteditable=true],[role=textbox]"
        )
        // An empty prompt has nothing of its own to undo.
        const emptyPrompt =
          target instanceof HTMLInputElement &&
          !target.value &&
          (target.id === "alpha-command" ||
            target.id === "workspace-popup-command")
        const mod = event.ctrlKey || event.metaKey
        if (mod && key === "z" && (!typing || emptyPrompt)) {
          event.preventDefault()
          if (event.shiftKey) redo()
          else undo()
          return true
        }
        if (event.repeat) return false
        if (mod && event.code === "Backslash") {
          event.preventDefault()
          splitWith(event.shiftKey ? "column" : "row", null)
          return true
        }
        if (event.key === "F6") {
          event.preventDefault()
          focusPane(nextLeaf(layout, focused.id, event.shiftKey ? -1 : 1).id)
          return true
        }
        if (typing || mod || event.shiftKey || target?.closest?.("[data-scope=annotate],[data-scope=latex],[data-scope=ticket]")) return false
        if (key === "v" || key === "h") {
          event.preventDefault()
          splitWith(key === "v" ? "row" : "column", null)
          return true
        }
        if (key === "x" && panes.length > 1) {
          event.preventDefault()
          closePaneById(focused.id)
          return true
        }
        return false
      },
    }
  })
  useEffect(()=>{
    function shortcut(e:KeyboardEvent){
      if(!ready || !e.ctrlKey || e.metaKey || e.altKey || e.isComposing || !(e.target instanceof Element))return
      const key=e.key.toLowerCase()
      const scope=e.target.closest<HTMLElement>("[data-scope]")
      const name=e.target.id==="workspace-popup-command"?"terminal":scope?.dataset.scope
      // Like Alt+Tab: on to the next thing that is open. A terminal window that
      // floats or is docked beside the panes takes its turn after the tabs.
      if(e.shiftKey && key==="u"){
        e.preventDefault()
        e.stopPropagation()
        if(e.repeat)return
        const beside=terminalOpen && terminalMode!=="modal"
        const inTerminal=e.target.id==="workspace-popup-command" || !!e.target.closest("[data-terminal-window]")
        if(terminalOpen && !beside)setTerminalOpen(false)
        // On a split screen it goes round the panes, so nothing on screen is
        // replaced; with one pane it goes round the tabs.
        const split=panes.length>1
        const places=split ? panes.map(pane=>pane.id) : tabs
        const at=places.indexOf(split ? focused.id : view)
        if(beside && !inTerminal && at===places.length-1){popupPrompt.current?.focus();return}
        if(places.length<2 && !terminalOpen){setNotice("Only one tab is open. Open another from the sidebar to switch between them.");return}
        const next=beside && inTerminal ? 0 : (at+1)%places.length
        const pane=split ? panes[next].id : (findView(layout,tabs[next])?.id ?? focused.id)
        if(split)focusPane(pane)
        else open(tabs[next])
        // Coming back from the terminal the pane may already be the focused one.
        requestAnimationFrame(()=>enterPane(pane))
        return
      }
      const cycle=!e.shiftKey && (key==="[" || key==="]")
      const close=e.shiftKey && key==="x"
      if(cycle || close){
        e.preventDefault()
        e.stopPropagation()
        if(e.repeat)return
        if(terminalOpen)setTerminalOpen(false)
        if(close){
          if(e.target.id!=="workspace-popup-command")closeTab(view)
        } else open(tabs[(tabs.indexOf(view)+tabs.length+(key==="]"?1:-1))%tabs.length])
        return
      }
      if(!e.shiftKey || !name || !Object.hasOwn(actions,name) || key!==(bindings[name]??"k"))return
      const control=Array.from(scope?.querySelectorAll<HTMLElement>("[data-primary]")??[]).find(el=>el.closest("[data-scope]")===scope)
      if(name!=="terminal" && !control)return
      e.preventDefault()
      e.stopPropagation()
      if(e.repeat)return
      if(name==="terminal")setLog([])
      else if(control instanceof HTMLInputElement)control.focus()
      else control?.click()
    }
    window.addEventListener("keydown",shortcut,true)
    return ()=>window.removeEventListener("keydown",shortcut,true)
  })
  const completed = w.tasks.filter((t) => t.done).length
  const pending = w.tasks.filter((t) => t.done && t.submission === "pending")
  const task = w.tasks.find((t) => t.id === selected)
  const paneTask = w.tasks.find((t) => t.id === splitTask)
  const palette = w.palette ?? DEFAULT_PALETTE
  const penColor =
    w.penColor ?? (isHexColor(w.accent) ? w.accent : DEFAULT_PALETTE[0])

  // Live values the terminal can complete: IDs are shown as the 8-character
  // prefixes the commands accept.
  const sources = useMemo<Sources>(
    () => ({
      task: [...w.tasks.map(t=>t.title), ...w.tasks.map((t) => ({
        value: t.id.slice(0, 8),
        description: t.title,
      }))],
      column: w.columns,
      label: w.labels.map((l) => l.name),
      checkpoint: [...w.commits].reverse().map((c) => ({
        value: c.id.slice(0, 8),
        description: c.message,
      })),
      proposal: w.proposals.map((p) => ({ value: p.id, description: p.title })),
      // What `link` can connect, each with enough words to tell them apart.
      object: [...w.objects.filter(o=>o.kind!=="arrow" && o.text).map(o=>o.text), ...w.objects
        .filter((o) => o.kind !== "arrow")
        .map((o) => ({
          value: o.id.slice(0, 8),
          description: describeObject(o, w),
        }))],
      arrow: w.objects
        .filter((o) => o.kind === "arrow")
        .map((o) => ({
          value: o.id.slice(0, 8),
          description: `${o.from?.objectId.slice(0, 8) ?? "loose"} ${linkSymbol(lineEnds(o))} ${o.to?.objectId.slice(0, 8) ?? "loose"}${o.text ? ` "${o.text}"` : ""}`,
        })),
      drawing: drawingGroups(w).map((g) => ({
        value: g.id.slice(0, 8),
        description: `${g.name} (${g.strokes.length} strokes)`,
      })),
      file: [...(w.files??[]).map(f=>f.name), ...(w.files ?? []).map((f) => ({
        value: f.id.slice(0, 8),
        description: f.name,
      }))],
      folder: (w.folders ?? []).map((f) => ({
        value: folderName(w, f),
        description: folderPath(w, f.id),
      })),
      node: (w.nodes ?? []).map((n) => ({
        value: n.name,
        description: `${nodeProgress(w, n).percent}% of ${n.columns.join(" + ") || "no columns"}`,
      })),
      feature: (w.features ?? []).map((f) => ({
        value: f.name,
        description: STATE_NAMES[featureStatus(w, f).state].toLowerCase(),
      })),
      scene: (w.scenes ?? []).map((s) => ({
        value: s.name,
        description: `${s.objects.length} objects`,
      })),
      table: (w.tables ?? []).map((t) => ({
        value: t.name,
        description: t.columns.map((c) => c.name).join(", "),
      })),
      soundgroup: (w.sounds ?? []).map((g) => ({
        value: g.name,
        description: `${g.fileIds.length} sounds`,
      })),
      template: TEMPLATES.map((t) => ({ value: t.id, description: t.name })),
      texfile: [
        ...texProjects(w).map((p) => ({
          value: p.name,
          description: "document",
        })),
        ...texProjects(w).flatMap((p) =>
          projectFiles(w, p.folder)
            .filter(({ file }) => isTexSource(file.name))
            .map(({ file, path }) => ({
              value: file.id.slice(0, 8),
              description: `${p.name}/${path}`,
            }))
        ),
      ],
    }),
    [w]
  )
  const completion = useCompletion(
    command,
    setCommand,
    WorkspaceCommands,
    sources,
    !confirm
  )

  const promptContext = {
    user: user?.username?.trim().toLowerCase().replace(/\s+/g, "-") || "you",
    workspace: promptName,
    // Where the prompt says you are: the view last `cd`-ed to while it is
    // still open, or the view a terminal window is floating over.
    view:
      cwd && findView(layout, cwd)
        ? cwd
        : terminalOpen && view !== "terminal"
          ? view
          : "terminal",
  }
  const prompt = promptSegments(shell, promptContext)
  const print = (...entries: LogEntry[]) =>
    setLog((prev) => [...prev, ...entries].slice(-400))
  const chooseShell = (choice: ShellFlavor | "auto") => {
    setShellChoice(choice)
    try {
      if (choice === "auto") localStorage.removeItem(SHELL_STORAGE)
      else localStorage.setItem(SHELL_STORAGE, choice)
    } catch {
      // The choice still holds until the page is closed.
    }
  }

  const submitCommand = (event?: FormEvent, override?: string) => {
    event?.preventDefault()
    const input = (override ?? command).trim()
    setCommand("")
    // The line as it was typed, behind the prompt it was typed at.
    const echo: LogEntry = {
      kind: "command",
      prompt: confirm ? [{ text: confirmPrompt(shell) }] : prompt,
      text: input,
      plain: !!confirm,
    }
    const say = (text: string) => print(echo, { kind: "output", text })
    if (!input) return print(echo)
    try {
      if (confirm) {
        if (!/^[yn]$/i.test(input))
          throw new Error(
            "A review is pending. Enter Y to confirm or N to cancel."
          )
        if (input.toLowerCase() === "y") {
          // Others keep working in a shared workspace. That is fine: a merge
          // or restore is applied on top of what is there by now.
          if (!shared && reviewedState.current !== w) {
            setConfirm(undefined)
            throw new Error(
              "The workspace changed since review. Review the merge or restore again before confirming."
            )
          }
          commit(
            confirm.type === "merge"
              ? mergeProposal(live.current, confirm.id)
              : revert(live.current, confirm.id)
          )
        }
        setConfirm(undefined)
        return say(
          input.toLowerCase() === "y" ? "Applied. History updated." : "Cancelled."
        )
      }
      setCommands((prev) => remember(prev, input))
      const navigation = /^tab\s+(next|prev|close)(?:\s+(.+))?$/i.exec(input)
      if(navigation){
        const action=navigation[1].toLowerCase()
        const target=navigation[2]?resolveView(navigation[2].replace(/^"|"$/g,"")):view
        if(action==="close"){
          if(!target || !tabs.includes(target))return say("Choose an open tab.")
          closeTab(target)
        } else open(tabs[(tabs.indexOf(view)+tabs.length+(action==="next"?1:-1))%tabs.length])
        setTerminalOpen(false)
        return print(echo)
      }
      const own = builtin(input, {
        ...promptContext,
        flavor: shell,
        automatic: shellChoice === "auto",
        history: commands,
      })
      if (own?.exit) {
        if (terminalOpen) {setTerminalOpen(false); focusPane(focused.id)}
        else closeTab("terminal")
        setCwd(null)
        return print(echo)
      }
      if (own?.shell) {
        chooseShell(own.shell)
        // A new shell greets you the way that shell does.
        const next = own.shell === "auto" ? deviceShell : own.shell
        return say(
          banner(next, {
            version: VERSION,
            workspace: promptName,
            tasks: w.tasks.length,
            done: w.tasks.filter((t) => t.done).length,
            incoming: w.proposals.length,
          })
        )
      }
      if (own) return say(own.output ?? "")
      if (/^(undo|redo)$/i.test(input)) {
        const which = input.toLowerCase() as "undo" | "redo"
        return say(
          travel(which)
            ? which === "undo"
              ? "Undone. `redo` (Ctrl+Shift+Z) brings it back."
              : "Redone."
            : `Nothing to ${which}.`
        )
      }
      if (/^share$/i.test(input)) {
        setSharingOpen(true)
        return say("Sharing opened.")
      }
      const current = live.current
      const result = execute(current, input, boardCenter(), {
        scheme,
        activeFile: annotating,
        drafts,
      })
      if (result.workspace !== current) commit(result.workspace)
      if (result.scheme) chooseScheme(result.scheme)
      if (result.celebrate)
        confetti({ size: 2, accent: result.workspace.accent, force: true })
      if (result.explorer) setExplorerOpen(true)
      if (result.file) annotate(result.file)
      if (result.placeFile) placeOnWhiteboard(result.placeFile)
      if (result.show) choose(result.show.view)(result.show.id)
      if (result.save)
        download(result.save.name, result.save.content, result.save.type)
      if (result.download) {
        void downloadWorkspaceFile(result.download.fileId, result.download.format)
      }
      if (result.latex && "open" in result.latex) openLatex(result.latex.open)
      if (result.latex && "create" in result.latex) {
        const { name, template } = result.latex.create
        const chosen = TEMPLATES.find((t) => t.id === template)
        if (chosen)
          void createLatexProject(change, name, chosen).then(
            (made) => made && openLatex(made),
            () => setNotice("Could not make the document in this browser.")
          )
      }
      let said = result.output
      // From the workspace's own terminal the keyboard stays at the prompt; a
      // terminal window floats over the views, so there the view just opens.
      const here = !terminalOpen && focused.view === "terminal"
      if (result.view) {
        // `tab` asks to go there. Anything else (adding to the whiteboard, say)
        // only wants the view on screen, so it opens beside the terminal.
        if (here && !/^tab\b/i.test(input)) {
          showBeside(result.view)
        } else {
          if (/^tab\b/i.test(input)) setTerminalOpen(false)
          open(result.view)
        }
      }
      if (result.go) {
        if (result.go === "terminal") setCwd(null)
        else {
          if (here) showBeside(result.go)
          else if (!findView(layout, result.go)) open(result.go)
          setCwd(result.go)
        }
      }
      if (result.pane?.op === "split") {
        splitWith(result.pane.direction, result.pane.view, { keepFocus: here })
        said = result.pane.view
          ? `${names[result.pane.view]} opened ${result.pane.direction === "row" ? "beside" : "below"} this pane.`
          : "New pane: pick what to open."
      }
      if (result.pane?.op === "close") {
        const shown = findView(layout, result.pane.view)
        said = !shown
          ? `${names[result.pane.view]} is not open.`
          : closePaneById(shown.id)
            ? `Closed ${names[result.pane.view]}.`
            : "That is the only pane."
      }
      if (result.pane?.op === "only") {
        setLayout(onlyPane(layout, focused.id))
        said = panes.length > 1 ? "Closed the other panes." : "Already the only pane."
      }
      if (result.ticket) {
        setSelected(null)
        setSplitTask(result.ticket)
      }
      if (result.confirm) {
        if (shared && result.confirm.type === "revert")
          said = `This changes the workspace for everyone in it.\n${said}`
        setConfirm(result.confirm)
        reviewedState.current = w
      }
      if (result.clear) setLog([])
      else say(said)
    } catch (error) {
      print(echo, {
        kind: "error",
        text: error instanceof Error ? error.message : "Command failed.",
      })
    }
  }
  function formText(event: FormEvent<HTMLFormElement>, key: string) {
    return String(new FormData(event.currentTarget).get(key) ?? "").trim()
  }
  function exportBackup(workspace: WorkspaceData = w) {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(workspace, null, 2)], {
        type: "application/json",
      })
    )
    const a = document.createElement("a")
    a.href = url
    a.download = `iterationscli-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
  }
  /** Swaps in a workspace that was set aside, and sets the current one aside. */
  function openAside(item: SetAside) {
    try {
      writeAside([
        ...readAside().filter((other) => other.id !== item.id),
        {
          id: crypto.randomUUID(),
          date: new Date().toISOString(),
          workspace: w,
        },
      ])
    } catch {
      setNotice("Browser storage is full. Export this workspace first.")
      return
    }
    setAsideList(readAside())
    commit(normalizeWorkspace(item.workspace))
    setNotice("Opened. The workspace you had is kept in its place.")
  }
  function discardAside(item: SetAside) {
    if (!window.confirm("Delete this kept workspace? This cannot be undone."))
      return
    writeAside(readAside().filter((other) => other.id !== item.id))
    setAsideList(readAside())
  }
  async function importBackup(file: File) {
    try {
      const saved: unknown = JSON.parse(await file.text())
      if (!isWorkspace(saved))
        throw new Error("That file is not an IterationsCLI workspace export.")
      if (
        !window.confirm(
          shared
            ? "Replace this shared workspace, for everyone in it, with the backup?"
            : "Replace this workspace with the backup? Export the current workspace first if you may want it back."
        )
      )
        return
      commit(normalizeWorkspace(saved))
      setNotice("Backup restored.")
    } catch (error) {
      setNotice(
        error instanceof SyntaxError
          ? "That file is not valid JSON."
          : error instanceof Error
            ? error.message
            : "Could not read that file."
      )
    }
  }
  async function chooseFont(next: SavedFont | null) {
    setFontBusy(true)
    setFontMessage("")
    try {
      const remembered = await saveFont(next)
      setFont(next)
      setFontInput("")
      setFontMessage(
        !next
          ? "Back to JetBrains Mono."
          : remembered
            ? `Now using ${next.family} across the site.`
            : `Using ${next.family}, but the file is too large to remember in this browser. Try a .woff2 file.`
      )
    } catch (error) {
      // Put the previous font back; the failed one may have been half-applied.
      void applyFont(font).catch(() => {})
      setFontMessage(
        error instanceof Error
          ? error.message
          : "That font could not be loaded."
      )
    } finally {
      setFontBusy(false)
    }
  }
  function uploadFont(file: File) {
    if (!isFontFile(file.name))
      return setFontMessage("Choose a .woff2, .woff, .ttf or .otf file.")
    if (file.size > MAX_FONT_BYTES)
      return setFontMessage(
        "That font is larger than 1.5 MB. A .woff2 version is usually much smaller."
      )
    const reader = new FileReader()
    reader.onerror = () => setFontMessage("That file could not be read.")
    reader.onload = () =>
      void chooseFont({
        family: familyFromFile(file.name),
        source: "file",
        data: String(reader.result),
      })
    reader.readAsDataURL(file)
  }

  const chip = (label: Label, suffix = "") => (
    <span key={label.id} className={styles.label} style={labelStyle(label)}>
      {label.name}
      {suffix}
    </span>
  )

  function sidebar(inPopup = false) {
    return (
      <aside
        className={`${styles.sidebar} ${inPopup ? styles.popupSidebar : ""}`}
      >
        {!inPopup && (
          <>
            <Link href="/" className={styles.brand}>
              <span>i/</span> iterations
              <span className={styles.brandSuffix}>cli</span>
            </Link>
            <button
              className={styles.switcher}
              title="Workspaces"
              onClick={() => setSharingOpen(true)}
            >
              <span>{shared ? sharing?.name || "Shared" : "Personal"}</span>
              <Icon name="people" size={15} />
            </button>
          </>
        )}
        <nav
          aria-label={inPopup ? "Go to view" : "Workspace views"}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null))
              setDropAt(null)
          }}
        >
          {groups.map(({ name, views }) => {
            const hidden = name === HIDDEN
            // Hidden is always there to be dropped on while something is dragged.
            const wanted = hidden && !inPopup && dragView !== null
            if (!views.length && !wanted) return null
            const end = dropAt?.group === name && !dropAt.before
            return (
              <Fragment key={name}>
                {hidden ? (
                  <button
                    className={styles.navHidden}
                    aria-expanded={showHidden}
                    data-drop={end || undefined}
                    onClick={() => setShowHidden(!showHidden)}
                    {...(inPopup ? {} : dropProps(name))}
                  >
                    <Icon name={showHidden ? "down" : "right"} size={13} />
                    {wanted ? "Drop here to hide" : "Hidden"}
                    <small>{views.length || ""}</small>
                  </button>
                ) : (
                  <p
                    className={styles.navLabel}
                    {...(inPopup ? {} : dropProps(name, views[0]))}
                  >
                    {name}
                  </p>
                )}
                {(!hidden || showHidden) &&
                  views.map((tab, i) => (
                    <div
                      key={tab}
                      className={styles.navItem}
                      data-drop={
                        dropAt?.group === name && dropAt.before === tab
                          ? "before"
                          : end && !hidden && i === views.length - 1
                            ? "after"
                            : undefined
                      }
                      data-dragged={dragView === tab || undefined}
                      {...(inPopup ? {} : dropProps(name, tab, views[i + 1]))}
                    >
                      <button
                        data-view={tab}
                        className={view === tab ? styles.activeNav : ""}
                        aria-current={view === tab ? "page" : undefined}
                        aria-keyshortcuts={
                          inPopup ? undefined : "Alt+ArrowUp Alt+ArrowDown"
                        }
                        {...(inPopup ? {} : dragProps(tab))}
                        onKeyDown={(e) => {
                          if (inPopup || !e.altKey || !/^Arrow(Up|Down)$/.test(e.key))
                            return
                          e.preventDefault()
                          const next = stepView(
                            groups,
                            tab,
                            e.key === "ArrowUp" ? -1 : 1
                          )
                          arrange(next)
                          // Moved out of sight, the keyboard would lose it.
                          if (isHidden(next, tab)) setShowHidden(true)
                          const nav = e.currentTarget.closest("nav")
                          requestAnimationFrame(() =>
                            nav
                              ?.querySelector<HTMLElement>(`[data-view="${tab}"]`)
                              ?.focus()
                          )
                        }}
                        onClick={() => {
                          if (inPopup && tab === "files")
                            return setExplorerOpen(true)
                          open(tab)
                          if (inPopup) setTerminalOpen(false)
                        }}
                      >
                        <ViewIcon view={tab} />
                        {names[tab]}
                        {tab === "inbox" && w.proposals.length > 0 && (
                          <small>{w.proposals.length}</small>
                        )}
                        {!inPopup && (
                          <span className={styles.navPeople}>
                            {people
                              .filter((person) => person.view === tab)
                              .map((person) => (
                                <Avatar
                                  key={person.id}
                                  name={person.name}
                                  color={person.color}
                                  size="small"
                                />
                              ))}
                          </span>
                        )}
                      </button>
                      {!inPopup && (
                        <button
                          className={styles.navHide}
                          aria-label={`${hidden ? "Show" : "Hide"} ${names[tab]}`}
                          title={hidden ? "Show" : "Hide"}
                          onClick={() => arrange(toggleHidden(groups, tab))}
                        >
                          <Icon name={hidden ? "plus" : "minus"} size={13} />
                        </button>
                      )}
                    </div>
                  ))}
              </Fragment>
            )
          })}
        </nav>
        {!inPopup && (
          <div className={styles.sidebarBottom}>
            <Link
              href="/account"
            >
              {username ?? "Sign in"}
            </Link>
          </div>
        )}
      </aside>
    )
  }

  function terminal(popup = false) {
    return (
      <ShellTerminal
        flavor={shell}
        title={windowTitle(shell, promptContext)}
        status={
          sharing
            ? sharing.status === "offline"
              ? "OFFLINE"
              : "SHARED"
            : sync === "synced" || sync === "saving"
              ? "SYNCED"
              : "LOCAL"
        }
        prompt={prompt}
        entries={log}
        value={command}
        onChange={setCommand}
        onSubmit={(line) => submitCommand(undefined, line)}
        completion={completion}
        registry={WorkspaceCommands}
        history={commands}
        confirming={!!confirm}
        onClear={() => setLog([])}
        onCancel={() => {
          print({
            kind: "command",
            prompt: confirm ? [{ text: confirmPrompt(shell) }] : prompt,
            text: `${command}^C`,
          })
          setCommand("")
          setConfirm(undefined)
        }}
        onExit={() => submitCommand(undefined, "exit")}
        inputRef={popup ? popupPrompt : mainPrompt}
        inputId={popup ? "workspace-popup-command" : "alpha-command"}
        // A terminal window already has a title bar of its own.
        onFiles={() => setExplorerOpen(true)}
        chrome={!popup}
        autoFocus={!popup}
      />
    )
  }

  function ticket(task: Task, close: () => void) {
    // The ticket stays beside whatever is opened from it.
    const beside = (then: () => void) => {
      setSelected(null)
      setSplitTask(task.id)
      then()
    }
    return (
      <Ticket
        key={task.id}
        w={w}
        task={task}
        change={change}
        me={shared ? (username ?? undefined) : undefined}
        onClose={close}
        onOpenFile={(id) => beside(() => annotate(id))}
        onMoment={(moment) => beside(() => openMoment(moment))}
        onFeature={(id) => beside(() => show("features", id))}
        onLocate={(id) =>
          beside(() => {
            open("whiteboard")
            setWhiteboardFocus({ id, request: Date.now() })
          })
        }
        onAttach={(files) => void importFiles(files, { taskId: task.id })}
        onFolder={() =>
          beside(() => {
            setFilePlace({ type: "task", id: task.id })
            open("files")
          })
        }
      />
    )
  }

  function board() {
    return (
      <Board w={w} change={change} people={people} onOpen={setSelected} />
    )
  }
  function whiteboard() {
    return (
      <Whiteboard
        focusItem={whiteboardFocus}
        groups={w.groups ?? []}
        onConnect={(from, to) =>
          change((w) => linkItems(w, from, to), undefined)
        }
        onSelectionAction={(selected, action) =>
          change(
            (w) => applySelection(w, selected, action),
            undefined
          )
        }
        camera={boardCamera}
        setCamera={setBoardCamera}
        onSize={(size) => {
          boardSize.current = size
        }}
        objects={w.objects ?? []}
        tasks={w.tasks}
        columns={w.columns}
        files={(w.files ?? []).map((file) =>
          drafts[file.id] ? { ...file, annotation: drafts[file.id] } : file
        )}
        onOpenFile={annotate}
        onImportVideo={async (file) => {
          if (fileKind(file.type, file.name) !== "video") {
            setNotice("Choose a video file.")
            return
          }
          const [id] = await importFiles([file])
          if (id) placeOnWhiteboard(id)
        }}
        onObjectChange={(id, patch) =>
          change((w) => ({
            ...w,
            objects: w.objects.map((o) =>
              o.id === id ? { ...o, ...patch, id: o.id } : o
            ),
          }))
        }
        onObjectDelete={(id) =>
          change(
            (w) => ({
              ...checkpoint(w, "Before deleting whiteboard object"),
              objects: w.objects
                .filter((o) => o.id !== id)
                .map((o) => {
                  if (
                    o.kind !== "arrow" ||
                    (o.from?.objectId !== id && o.to?.objectId !== id)
                  )
                    return o
                  return {
                    ...resolveArrow(o, w.objects),
                    from: o.from?.objectId === id ? undefined : o.from,
                    to: o.to?.objectId === id ? undefined : o.to,
                  }
                }),
            }),
            undefined
          )
        }
        onFileDrop={placeOnWhiteboard}
        onObjectAdd={(kind,at) =>
          change((w) => addWhiteboardObject(w, kind, "", at ?? boardCenter(), !!at))
        }
        onLinkTicket={(id) =>
          change(
            (w) => linkObjectToTask(w, id),
            undefined
          )
        }
        onOpenTask={(id) => setSplitTask(id)}
        onBoardTask={(title, column) => change((w) => addTask(w, title, column))}
        onTaskChange={(id, patch) => change((w) => updateTask(w, id, patch))}
        strokes={w.strokes}
        notes={w.notes}
        color={penColor}
        palette={palette}
        penWidth={w.penWidth ?? 3}
        onPen={({ color, width }) =>
          change((w) => ({
            ...w,
            penColor: color ?? w.penColor,
            penWidth: width ?? w.penWidth,
          }))
        }
        onPaletteAdd={(color) => change((w) => addPaletteColor(w, color))}
        onPaletteRemove={(color) => change((w) => removePaletteColor(w, color))}
        onStroke={(stroke) =>
          change((w) => ({ ...w, strokes: [...w.strokes, stroke] }))
        }
        onUndo={() =>
          change((w) => ({ ...w, strokes: w.strokes.slice(0, -1) }))
        }
        onNotes={(notes) => change((w) => ({ ...w, notes }))}
        onTask={(text) =>
          change((w) => {
            const next = addTask(w, text)
            return updateTask(next, next.tasks.at(-1)!.id, {
              description: undefined,
            })
          }, "Ticket created.")
        }
      />
    )
  }
  function files(floating = false) {
    function navigate(action: () => void) {
      if (floating) {
        setExplorerOpen(false)
        setTerminalOpen(false)
      }
      action()
    }
    return (
      <FileExplorer
        w={w}
        change={change}
        place={filePlace}
        onPlace={setFilePlace}
        onImport={importFiles}
        onAnnotate={(id) => navigate(() => annotate(id))}
        onOpenAsset={(id) => navigate(() => openAsset(id))}
        onOpenTask={(id) => navigate(() => setSplitTask(id))}
        onWhiteboard={placeOnWhiteboard}
        links={links}
        notify={setNotice}
      />
    )
  }
  const floatingFiles = () => explorerOpen && (
    <FloatingFiles onClose={() => {
      setExplorerOpen(false)
      const prompt = terminalOpen ? popupPrompt : mainPrompt
      prompt.current?.focus()
    }}>{files(true)}</FloatingFiles>
  )
  function annotator() {
    return (
      <Annotator
        w={w}
        fileId={annotating}
        onPick={(id) => {
          const file = (w.files ?? []).find((f) => f.id === id)
          // Models are commented on in their own viewer.
          if (file && fileKind(file.mime, file.name) === "model")
            show("assets", file.id)
          else setAnnotating(id)
        }}
        drafts={drafts}
        onDraft={(id, annotation) =>
          setDrafts((prev) => {
            const next = { ...prev }
            if (annotation) next[id] = annotation
            else delete next[id]
            return next
          })
        }
        change={change}
        onImport={importFiles}
        onOpenTask={(id) => setSplitTask(id)}
        onPlace={placeOnWhiteboard}
        notify={setNotice}
      />
    )
  }
  function features() {
    return (
      <FeatureMap
        w={w}
        change={change}
        selected={showing.features ?? null}
        onSelect={choose("features")}
        onOpenTask={setSplitTask}
        onOpenFile={openAsset}
        notify={setNotice}
      />
    )
  }
  function scene() {
    return (
      <SceneView
        w={w}
        change={change}
        sceneId={showing.scene ?? null}
        onScene={choose("scene")}
        onOpenFile={openAsset}
        onKeep={(file) => importFiles([file])}
        notify={setNotice}
      />
    )
  }
  function assets() {
    return (
      <AssetView
        w={w}
        change={change}
        amend={amend}
        fileId={showing.assets ?? null}
        onOpen={choose("assets")}
        onImport={importFiles}
        onAnnotate={annotate}
        onOpenTask={setSplitTask}
        onOpenFeature={(id) => show("features", id)}
        onPlace={placeOnWhiteboard}
        onAddToScene={addToScene}
        links={links}
        notify={setNotice}
      />
    )
  }
  function balance() {
    return (
      <BalanceView
        w={w}
        change={change}
        tableId={showing.balance ?? null}
        onTable={choose("balance")}
        notify={setNotice}
      />
    )
  }
  function latex() {
    return (
      <LatexEditor
        w={w}
        change={change}
        amend={amend}
        open={latexOpen}
        onOpen={setLatexOpen}
        onImport={importFiles}
        onAnnotate={annotate}
        notify={setNotice}
        together={
          shared && awareness
            ? { room, awareness, editor: sharing?.role !== "viewer" }
            : undefined
        }
      />
    )
  }
  function stats() {
    const percent = w.tasks.length
      ? Math.round((completed / w.tasks.length) * 100)
      : 0
    const progress = (
      name: string,
      done: number,
      total: number,
      key: string
    ) => (
      <div className={styles.progressRow} key={key}>
        <span>{name}</span>
        <progress max={total || 1} value={done} />
        <span>
          {done}/{total}
        </span>
      </div>
    )
    return (
      <section className={styles.view}>
        <h1>Statistics</h1>
        <div className={styles.metrics}>
          {[
            [w.tasks.length, "Tickets"],
            [completed, "Completed"],
            [`${percent}%`, "Completion"],
            ...(pending.length ? [[pending.length, "Not submitted"]] : []),
          ].map(([value, label]) => (
            <div key={label}>
              <strong>{value}</strong>
              <span>{label}</span>
            </div>
          ))}
        </div>
        <TrendChart tasks={w.tasks} />
        <div className={styles.panelGrid}>
          <div className={styles.panel}>
            <h2>By column</h2>
            {w.columns.map((c) =>
              progress(
                c,
                w.tasks.filter((t) => t.column === c && t.done).length,
                w.tasks.filter((t) => t.column === c).length,
                c
              )
            )}
          </div>
          {w.labels.length > 0 && <div className={styles.panel}>
            <h2>By label</h2>
            {w.labels.map((l) => (
              <div className={styles.progressRow} key={l.id}>
                {chip(l)}
                <progress
                  max={
                    w.tasks.filter((t) => t.labels.includes(l.id)).length || 1
                  }
                  value={
                    w.tasks.filter((t) => t.labels.includes(l.id) && t.done)
                      .length
                  }
                />
                <span>
                  {
                    w.tasks.filter((t) => t.labels.includes(l.id) && t.done)
                      .length
                  }
                  /{w.tasks.filter((t) => t.labels.includes(l.id)).length}
                </span>
              </div>
            ))}
          </div>}
        </div>
      </section>
    )
  }
  function inbox() {
    return (
      <section className={styles.view}>
        <h1>Incoming</h1>
        {w.proposals.map((p) => {
          const old = w.tasks.find((t) => t.id === p.taskId)
          return (
            <div className={styles.panel} key={p.id}>
              <div className={styles.ticketTop}>
                <span>{p.source}</span>
                <code>{p.id}</code>
              </div>
              <h2>{p.title}</h2>
              <p className={styles.muted}>
                {old
                  ? `Changes “${old.title}”${p.done === undefined || p.done === old.done ? "" : p.done ? " and completes it" : " and reopens it"}`
                  : "New ticket"}
              </p>
              <div className={styles.actions}>
                <button
                  className={styles.primary}
                  onClick={() => {
                    open("terminal")
                    submitCommand(undefined, `merge "${p.id}"`)
                  }}
                >
                  Review
                </button>
                <button
                  onClick={() =>
                    change(
                      (w) => ({
                        ...w,
                        proposals: w.proposals.filter((x) => x.id !== p.id),
                      }),
                      "Proposal dismissed."
                    )
                  }
                >
                  Dismiss
                </button>
              </div>
            </div>
          )
        })}
        {!w.proposals.length && (
          <div className={styles.empty}>All caught up</div>
        )}
        <form
          className={styles.panel}
          onSubmit={(e) => {
            e.preventDefault()
            if (
              change(
                (w) => ({
                  ...w,
                  proposals: [
                    ...w.proposals,
                    ...parseProposals(pendingJson, w),
                  ],
                }),
                "Imported."
              )
            )
              setPendingJson("")
          }}
        >
          <h2>Import</h2>
          <textarea
            aria-label="Proposal JSON"
            required
            value={pendingJson}
            onChange={(e) => setPendingJson(e.target.value)}
            placeholder={
              '[{"id":"example-1","title":"Review the design","source":"Manual import"}]'
            }
          />
          <div className={styles.actions}>
            <button className={styles.primary}>Import</button>
            <button
              type="button"
              onClick={() =>
                setPendingJson(
                  JSON.stringify(
                    [
                      {
                        id: `example-${uid().slice(0, 6)}`,
                        title: "Review the design",
                        source: "Manual import",
                      },
                    ],
                    null,
                    2
                  )
                )
              }
            >
              Insert example
            </button>
          </div>
        </form>
      </section>
    )
  }
  function history() {
    return (
      <section className={styles.view}>
        <h1>History</h1>
        <form
          className={styles.inlineForm}
          onSubmit={(e) => {
            e.preventDefault()
            change(
              (w) => checkpoint(w, formText(e, "message")),
              "Checkpoint saved."
            )
            e.currentTarget.reset()
          }}
        >
          <input
            name="message"
            required
            placeholder="Checkpoint name"
            aria-label="Checkpoint description"
          />
          <button className={styles.primary}>Save checkpoint</button>
        </form>
        {w.commits.length > 0 && (
          <div className={styles.historyList}>
            {[...w.commits].reverse().map((c) => (
              <div className={styles.historyRow} key={c.id}>
                <code title={c.id}>{c.id.slice(0, 8)}</code>
                <div>
                  <strong>{c.message}</strong>
                  <span>
                    {new Date(c.date).toLocaleString()} ·{" "}
                    {c.snapshot.tasks.length} tickets
                  </span>
                </div>
                <button
                  onClick={() => {
                    open("terminal")
                    submitCommand(undefined, `revert ${c.id}`)
                  }}
                >
                  Restore
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    )
  }
  function settings() {
    return (
      <section className={styles.view}>
        <h1>Customize</h1>
        <div className={styles.panel}>
          <h2>Keyboard shortcuts</h2>
          <dl className={styles.keys}>
            {[
              ["Next tab or pane", "Ctrl Shift U"],
              ["Previous and next tab", "Ctrl [ ]"],
              ["Close tab", "Ctrl Shift X"],
              ["Cycle panes", "F6"],
              ["Split", "Ctrl \\"],
              ["Terminal", "Ctrl Y"],
              ["Undo", "Ctrl Z"],
            ].map(([what, how]) => (
              <div key={what}>
                <dt>{what}</dt>
                <dd>
                  {how.split(" ").map((key) => (
                    <kbd key={key}>{key}</kbd>
                  ))}
                </dd>
              </div>
            ))}
            {Object.entries(actions).map(([name,label])=>(
            <div key={name}>
              <dt>{label}</dt>
              <dd>
              <select aria-label={label} value={bindings[name]??"k"} onChange={e=>{
                const next={...bindings,[name]:e.target.value}
                setBindings(next)
                try {localStorage.setItem(shortcutStorage,JSON.stringify(next))}catch{/* Session only */}
              }}>
                <option value="">Off</option>
                {Array.from("abcdefgijklnopqrstvw").map(k=><option key={k} value={k}>Ctrl+Shift+{k.toUpperCase()}</option>)}
              </select>
              </dd>
            </div>
          ))}
          </dl>
        </div>
        <div className={styles.panel}>
          <h2>Sidebar</h2>
          <div className={styles.sidebarChoices}>
            {SIDEBAR.flatMap((group) => group.views).map((v) => (
              <label key={v}>
                <input
                  type="checkbox"
                  checked={!isHidden(groups, v)}
                  onChange={() => arrange(toggleHidden(groups, v))}
                />
                {names[v]}
              </label>
            ))}
          </div>
          <div className={styles.actions}>
            <button onClick={() => arrange(SIDEBAR)}>
              Reset order
            </button>
          </div>
        </div>
        <div className={styles.panel}>
          <h2>Theme</h2>
          <div className={styles.schemes}>
            <button
              className={styles.scheme}
              aria-pressed={scheme === DEFAULT_SCHEME}
              onClick={() => chooseScheme(DEFAULT_SCHEME)}
            >
              <span className={styles.schemeDefault} aria-hidden="true">
                <b>i/ iterations</b>
              </span>
              Default
            </button>
            {SCHEMES.map((s) => (
              <button
                key={s.id}
                className={styles.scheme}
                aria-pressed={scheme === s.id}
                onClick={() => chooseScheme(s.id)}
              >
                <span
                  className={styles.schemePreview}
                  aria-hidden="true"
                  style={{ background: s.background, color: s.foreground }}
                >
                  <b>
                    <span style={{ color: s.accent }}>&gt;_</span> theme
                  </b>
                  <span>
                    {[s.red, s.green, s.yellow, s.blue, s.purple, s.cyan].map(
                      (color, i) => (
                        <i key={i} style={{ background: color }} />
                      )
                    )}
                  </span>
                </span>
                {s.name}
              </button>
            ))}
          </div>
        </div>
        <div className={styles.panel}>
          <h2>Accent</h2>
          <div className={styles.swatches}>
            {Object.entries(THEMES).map(([name, color]) => (
              <button
                key={name}
                aria-pressed={w.theme === name}
                onClick={() =>
                  change((w) => ({ ...w, theme: name, accent: color }))
                }
              >
                <span style={{ background: color }} />
                {name}
              </button>
            ))}
            <label
              className={styles.customAccent}
              data-active={w.theme === "custom"}
            >
              <input
                type="color"
                value={w.accent}
                onChange={(e) =>
                  change((w) => ({
                    ...w,
                    accent: e.target.value,
                    theme: "custom",
                  }))
                }
              />
              Custom
            </label>
          </div>
          <div className={styles.actions}>
            <button
              disabled={scheme !== DEFAULT_SCHEME}
              title={
                scheme !== DEFAULT_SCHEME
                  ? "The site theme decides light or dark. Switch to Default to choose."
                  : undefined
              }
              onClick={() =>
                setTheme(resolvedTheme === "dark" ? "light" : "dark")
              }
            >
              Switch to {resolvedTheme === "dark" ? "light" : "dark"} mode
            </button>
            <label className={styles.check}>
              <input
                type="checkbox"
                checked={w.scanlines}
                onChange={(e) =>
                  change((w) => ({ ...w, scanlines: e.target.checked }))
                }
              />
              Scanlines
            </label>
            <label className={styles.check}>
              <input
                type="checkbox"
                checked={confettiOn(w)}
                onChange={(e) =>
                  change((w) => ({ ...w, confetti: e.target.checked }))
                }
              />
              Confetti
            </label>
          </div>
        </div>
        <div className={styles.panel}>
          <h2>Font</h2>
          <div className={styles.fontCurrent}>
            <div>
              <strong>{font?.family ?? "JetBrains Mono"}</strong>
              <small>
                {font
                  ? font.source === "google"
                    ? "Google Fonts"
                    : "Uploaded file"
                  : "Default"}
              </small>
            </div>
            <p aria-hidden="true">
              The quick brown fox jumps over the lazy dog. 0123456789 {"{ }"}{" "}
              =&gt; !=
            </p>
            {font && (
              <button disabled={fontBusy} onClick={() => void chooseFont(null)}>
                Reset to default
              </button>
            )}
          </div>
          <form
            className={styles.inlineForm}
            onSubmit={(e) => {
              e.preventDefault()
              try {
                void chooseFont({
                  ...parseGoogleFont(fontInput),
                  source: "google",
                })
              } catch (error) {
                setFontMessage(
                  error instanceof Error ? error.message : "Invalid font."
                )
              }
            }}
          >
            <input
              required
              value={fontInput}
              onChange={(e) => setFontInput(e.target.value)}
              aria-label="Google Fonts name or link"
              placeholder='Google Fonts name or link, e.g. "Fira Code"'
            />
            <button disabled={fontBusy}>
              {fontBusy ? "Loading…" : "Use font"}
            </button>
            <label className={styles.fileButton}>
              Upload font file…
              <input
                type="file"
                accept=".woff2,.woff,.ttf,.otf,font/*"
                disabled={fontBusy}
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file) uploadFont(file)
                  e.target.value = ""
                }}
              />
            </label>
          </form>
          {fontMessage && (
            <p className={styles.formMessage} role="status">
              {fontMessage}
            </p>
          )}
        </div>
        <div className={styles.panel}>
          <h2>Labels</h2>
          <form
            className={styles.inlineForm}
            onSubmit={(e) => {
              e.preventDefault()
              const data = new FormData(e.currentTarget)
              const name = String(data.get("name")).trim()
              if (!name || w.labels.some((l) => l.name === name)) {
                setNotice("Choose a unique label name.")
                return
              }
              change((w) => ({
                ...w,
                labels: [
                  ...w.labels,
                  {
                    id: uid(),
                    name,
                    scope: data.get("scope") as "global" | "local",
                    color: String(data.get("color")),
                  },
                ],
              }))
              e.currentTarget.reset()
            }}
          >
            <input
              name="color"
              type="color"
              defaultValue={isHexColor(w.accent) ? w.accent : "#60a5fa"}
              aria-label="Label color"
              title="Label color"
            />
            <input
              name="name"
              required
              placeholder="Label name"
              aria-label="Label name"
            />
            <select name="scope" aria-label="Label scope">
              <option value="global">Global</option>
              <option value="local">Local</option>
            </select>
            <button>Add label</button>
          </form>
          {w.labels.length > 0 && (
            <ul className={styles.labelList}>
              {w.labels.map((l) => (
                <li key={l.id}>
                  <input
                    type="color"
                    value={isHexColor(l.color) ? l.color : "#777777"}
                    aria-label={`Color of ${l.name}`}
                    title="Change color"
                    onChange={(e) =>
                      change((w) => setLabelColor(w, l.id, e.target.value))
                    }
                  />
                  {chip(l)}
                  <small>{l.scope}</small>
                  <small>
                    {w.tasks.filter((t) => t.labels.includes(l.id)).length}{" "}
                    tickets
                  </small>
                  <button
                    className={styles.iconButton}
                    aria-label={`Delete label ${l.name}`}
                    title="Delete label"
                    onClick={() =>
                      change(
                        (w) =>
                          deleteLabel(
                            checkpoint(w, `Before deleting label: ${l.name}`),
                            l.id
                          ),
                        undefined
                      )
                    }
                  >
                    <Icon name="close" size={14} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className={styles.panel}>
          <h2>Your data</h2>
          <div className={styles.actions}>
            <button onClick={() => exportBackup()}>Export</button>
            <Link href="/account">{username ? "Your account" : "Sign in"}</Link>
            <label className={styles.fileButton}>
              Restore backup
              <input
                type="file"
                accept="application/json,.json"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file) void importBackup(file)
                  e.target.value = ""
                }}
              />
            </label>
          </div>
          {!shared && aside.length > 0 && (
            <>
              <h3>Kept from this browser</h3>
              {aside.map((item) => (
                <div key={item.id} className={styles.actions}>
                  <span>
                    {new Date(item.date).toLocaleString()} ·{" "}
                    {item.workspace.tasks.length} tickets
                  </span>
                  <button onClick={() => openAside(item)}>Open</button>
                  <button onClick={() => exportBackup(item.workspace)}>
                    Export
                  </button>
                  <button onClick={() => discardAside(item)}>Delete</button>
                </div>
              ))}
            </>
          )}
        </div>
        <details className={styles.panel}>
          <summary>Command reference</summary>
          <pre className={styles.help}>{HELP}</pre>
        </details>
      </section>
    )
  }
  function terminalWindow() {
    return (
      <>
        <div
          className={`${styles.popupTitlebar} ${terminalMode === "floating" ? styles.dragTitlebar : ""}`}
          onPointerDown={(e) => {
            if (
              terminalMode !== "floating" ||
              e.button !== 0 ||
              (e.target as HTMLElement).closest("button,select")
            )
              return
            e.preventDefault()
            e.currentTarget.setPointerCapture(e.pointerId)
            terminalDrag.current = {
              x: e.clientX,
              y: e.clientY,
              left: terminalPosition.x,
              top: terminalPosition.y,
            }
          }}
          onPointerMove={(e) => {
            const drag = terminalDrag.current,
              rect = floatingTerminal.current?.getBoundingClientRect()
            if (!drag || !rect) return
            setTerminalPosition({
              x: Math.max(
                0,
                Math.min(
                  window.innerWidth - rect.width,
                  drag.left + e.clientX - drag.x
                )
              ),
              y: Math.max(
                0,
                Math.min(window.innerHeight - 48, drag.top + e.clientY - drag.y)
              ),
            })
          }}
          onPointerUp={() => {
            terminalDrag.current = null
          }}
          onPointerCancel={() => {
            terminalDrag.current = null
          }}
        >
          <h2 id="workspace-terminal-title">
            {SHELL_TITLES[shell]}
          </h2>
          <div className={styles.terminalWindowControls}>
            <button
              aria-label="Files"
              title="Files"
              onClick={() => setExplorerOpen(true)}
            >
              <Icon name="clip" size={15} />
            </button>
            <select
              aria-label="Terminal mode"
              value={terminalMode}
              onChange={(e) =>
                setTerminalMode(e.target.value as typeof terminalMode)
              }
            >
              <option value="modal">Centered</option>
              <option value="floating">Floating</option>
              <option value="split">Docked</option>
            </select>
            <button
              aria-label={sidebarHidden ? "Show sidebar" : "Hide sidebar"}
              onClick={() => setSidebarHidden((hidden) => !hidden)}
            >
              <Icon name="menu" size={15} />
            </button>
            <button
              className={styles.iconButton}
              aria-label="Close workspace terminal"
              onClick={() => setTerminalOpen(false)}
            >
              <Icon name="close" size={14} />
            </button>
          </div>
        </div>
        <div className={styles.popupBody} data-terminal-window>
          {terminalMode === "modal" && !sidebarHidden && sidebar(true)}
          {terminal(true)}
        </div>
      </>
    )
  }
  const render = (tab: View) =>
    ({
      terminal,
      board,
      whiteboard,
      features,
      scene,
      assets,
      balance,
      files,
      annotate: annotator,
      latex,
      stats,
      inbox,
      history,
      settings,
    })[tab]()
  const unopened = VIEWS.filter((v) => !tabs.includes(v))
  // A ticket or a docked terminal sits beside the panes, behind a divider.
  const docked = ready && terminalOpen && terminalMode === "split"
  const beside = ready && (!!paneTask || docked)
  return (
    <main
      className={`${styles.shell} ${w.scanlines ? styles.scanlines : ""}`}
      style={
        {
          "--alpha-accent":
            w.theme === "original" ? "var(--primary)" : w.accent,
        } as CSSProperties
      }
    >
      {!sidebarHidden && sidebar()}
      <div className={styles.main}>
        <header className={styles.topbar}>
          <button
            aria-label={sidebarHidden ? "Show sidebar" : "Hide sidebar"}
            aria-expanded={!sidebarHidden}
            onClick={() => setSidebarHidden((hidden) => !hidden)}
          >
            <Icon name="menu" size={17} />
          </button>
        <div className={styles.tabbar} role="tablist" aria-label="Open views">
          {tabs.map((v) => (
            <div
              key={v}
              ref={view === v ? showTab : undefined}
              className={`${styles.tab} ${view === v ? styles.activeTab : ""}`}
              {...dragProps(v)}
            >
              <button
                role="tab"
                aria-selected={view === v}
                onClick={() => open(v)}
              >
                <ViewIcon view={v} /> {names[v]}
              </button>
              {tabs.length > 1 && (
                <button
                  className={styles.tabClose}
                  aria-label={`Close ${names[v]} tab`}
                  title="Close"
                  onClick={() => closeTab(v)}
                >
                  <Icon name="close" size={14} />
                </button>
              )}
            </div>
          ))}
          {unopened.length > 0 && (
            <Menu
              label="Open another view"
              className={styles.tabAdd}
              align="start"
              items={unopened.map((v) => ({
                label: (
                  <>
                    <ViewIcon view={v} /> {names[v]}
                  </>
                ),
                onSelect: () => open(v),
              }))}
            >
              <Icon name="plus" size={15} />
            </Menu>
          )}
        </div>
          <div className={styles.topActions}>
            <People people={people} where={whereabouts} onGo={follow} />
            <button
              disabled={!ready}
              onClick={() => setTerminalOpen(true)}
              aria-keyshortcuts="Control+y"
              aria-label="Terminal"
              title="Terminal (Ctrl+Y)"
            >
              <RiTerminalLine size={17} aria-hidden="true" />
            </button>
            <button
              disabled={!ready}
              data-wide=""
              onClick={() => splitWith("row", null)}
              aria-keyshortcuts="Control+\"
              aria-label="Split side by side"
              title="Split side by side (Ctrl+\)"
            >
              <Icon name="columns" size={17} />
            </button>
            <button
              disabled={!ready}
              data-wide=""
              onClick={() => splitWith("column", null)}
              aria-label="Split top and bottom"
              title="Split top and bottom (Ctrl+Shift+\)"
            >
              <Icon name="rows" size={17} />
            </button>
          </div>
        </header>
        {storageError && (
          <div className={styles.warning} role="alert">
            {storageError}{" "}
            <button onClick={() => exportBackup()}>Export current workspace</button>
          </div>
        )}
        {notice && (
          <div className={styles.notice} role="status">
            {notice}
            <button
              className={styles.iconButton}
              aria-label="Dismiss notification"
              onClick={() => setNotice("")}
            >
              <Icon name="close" size={14} />
            </button>
          </div>
        )}
        <div className={`${styles.panes} ${beside ? styles.split : ""}`}>
          <div
            className={styles.paneArea}
            style={beside ? { flexGrow: sideRatio } : undefined}
          >
            {ready ? (
              <PaneTree
                layout={layout}
                focus={focused.id}
                multi={panes.length > 1}
                dragging={dragView !== null}
                title={(pane) =>
                  pane.view ? (
                    <>
                      <ViewIcon view={pane.view} />{" "}
                      {names[pane.view]}
                    </>
                  ) : (
                    "New pane"
                  )
                }
                renderLeaf={(pane) => (
                  <div
                    data-live={pane.view ? `view:${pane.view}` : undefined}
                    className={`${styles.pane} ${pane.view === "whiteboard" ? styles.whiteboardPane : ""} ${pane.view && FILLING.has(pane.view) ? styles.fillPane : ""}`}
                  >
                    {pane.view ? (
                      render(pane.view)
                    ) : (
                      <PaneChooser
                        options={VIEWS.filter(
                          (v) => !findView(layout, v)
                        ).map((v) => ({
                          view: v,
                          label: (
                            <>
                              <ViewIcon view={v} />{" "}
                              {names[v]}
                            </>
                          ),
                        }))}
                        autoFocus={pane.id === focused.id}
                        onPick={(v) => {
                          setLayout(setPaneView(layout, pane.id, v))
                          addTab(v)
                          focusPane(pane.id)
                        }}
                        onClose={() => closePaneById(pane.id)}
                      />
                    )}
                  </div>
                )}
                onFocus={setFocus}
                onResize={(id, ratio) =>
                  setLayout((current) => resizeSplit(current, id, ratio))
                }
                onDropView={dropView}
                onSplit={(id, direction) =>
                  splitWith(direction, null, { target: id })
                }
                onClose={closePaneById}
                onDragView={setDragView}
              />
            ) : (
              <div className={`${styles.pane} ${styles.empty} ${styles.loading}`}>
                {storageError ? (
                  "Workspace recovery needed."
                ) : sharing?.status === "signed-out" ? (
                  <Link
                    href="/auth/sign-in"
                    onClick={() => comeBackTo(sharedHref(shared!))}
                  >
                    Sign in to open this workspace
                  </Link>
                ) : sharing?.status === "gone" ? (
                  <>
                    This workspace was deleted, or you are not in it.{" "}
                    <Link href="/alpha">Open your own</Link>
                  </>
                ) : sharing?.status === "offline" ? (
                  sharing.problem ||
                  "Could not reach the server. Trying again…"
                ) : (
                  "Opening workspace…"
                )}
              </div>
            )}
          </div>
          {beside && (
            <Divider
              direction="row"
              ratio={sideRatio}
              onChange={(ratio) =>
                setSideRatio(Math.min(0.85, Math.max(0.2, ratio)))
              }
              label="Resize the side pane"
            />
          )}
          {beside && (
            <div
              className={styles.sideArea}
              style={{ flexGrow: 1 - sideRatio }}
            >
              {paneTask && (
                <div className={styles.pane} aria-label="Ticket" data-live-frame>
                  {ticket(paneTask, () => setSplitTask(null))}
                </div>
              )}
              {docked && (
                <div
                  className={`${styles.pane} ${styles.dockedTerminal}`}
                  role="region"
                  aria-label="Terminal split pane"
                >
                  {terminalWindow()}
                </div>
              )}
            </div>
          )}
        </div>
        <footer className={styles.statusbar}>
          <span>
            <span
              className={`${styles.onlineDot} ${storageError || sync === "error" || (sharing && !["synced", "saving", "opening"].includes(sharing.status)) ? styles.offlineDot : ""}`}
            />
            {storageError
              ? "Storage needs attention"
              : sharing
                ? sharing.problem ||
                  (sending > 0 && sharing.status === "synced"
                    ? `Uploading ${sending} ${sending === 1 ? "file" : "files"}`
                    : "") ||
                  (sharing.status === "synced" && sharing.role === "viewer"
                    ? "View only"
                    : sharedText[sharing.status])
                : ready && !shared
                  ? syncText[sync]
                  : "Loading"}
          </span>
        </footer>
      </div>
      {sharingOpen && (
        <Sharing
          shared={shared}
          name={sharing?.name ?? ""}
          current={w}
          online={new Set(people.map((person) => person.user))}
          onRenamed={() => void room.current?.look()}
          onClose={() => setSharingOpen(false)}
          onNotice={setNotice}
        />
      )}
      <dialog
        ref={terminalDialog}
        className={styles.terminalPopup}
        aria-labelledby="workspace-terminal-title"
        onCancel={() => setTerminalOpen(false)}
        onClick={(e) => {
          if (e.target === e.currentTarget) setTerminalOpen(false)
        }}
      >
        {terminalOpen && terminalMode === "modal" && <>{terminalWindow()}{floatingFiles()}</>}
      </dialog>
      {ready && !(terminalOpen && terminalMode === "modal") && floatingFiles()}
      {ready && terminalOpen && terminalMode === "floating" && (
        <div
          ref={floatingTerminal}
          className={styles.floatingTerminal}
          role="region"
          aria-label="Floating workspace terminal"
          style={{ left: terminalPosition.x, top: terminalPosition.y }}
        >
          {terminalWindow()}
        </div>
      )}
      {shared && <LiveCursors presence={presence} people={people} />}
      <dialog
        ref={dialog}
        className={`${styles.dialog} ${styles.ticketDialog}`}
        onCancel={() => setSelected(null)}
        onClick={(e) => {
          if (e.target === e.currentTarget) setSelected(null)
        }}
      >
        {task && ticket(task, () => setSelected(null))}
      </dialog>
    </main>
  )
}
