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
  addColumn,
  addPaletteColor,
  addTask,
  addWhiteboardObject,
  resolveArrow,
  resolveView,
  deleteLabel,
  deleteTask,
  deleteColumn,
  checkpoint,
  DEFAULT_PALETTE,
  boardNeighbour,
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
  ticketWhiteboardItems,
  mergeProposal,
  normalizeWorkspace,
  parseProposals,
  removePaletteColor,
  renameColumn,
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
import Whiteboard from "./Whiteboard"
import { applySelection } from "@/lib/whiteboard-selection"
import Menu from "./Menu"
import TrendChart from "./TrendChart"
import ShellTerminal, { type LogEntry } from "./ShellTerminal"
import { Divider, PaneChooser, PaneTree, STACKED, VIEW_DRAG } from "./Panes"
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
  addChecklistItem,
  addNode,
  columnProgress,
  connectNode,
  deleteNode,
  nodeColumns,
  nodeProgress,
  removeChecklistItem,
  setColumnColor,
  completions,
  taskProgress,
  updateChecklistItem,
  updateNode,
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
  ticketFiles,
  usedBlobs,
} from "@/lib/files"
import { download, getBlob, keepStorage, mediaSize, pruneBlobs, putBlob } from "@/lib/file-store"
import {
  clock,
  editsCsv,
  editsEdl,
  editsSrt,
  videoSources,
  type Annotation,
} from "@/lib/annotations"
import { assetType } from "@/lib/assets"
import {
  featureStatus,
  linkFeatureTask,
  STATE_NAMES,
  taskFeatures,
} from "@/lib/features"
import { addScene, addSceneObject } from "@/lib/scene"
import { writePlayhead } from "@/lib/video-playhead"
import { useLinkedFolders } from "@/hooks/use-linked-folders"
import AssetView from "./AssetView"
import BalanceView from "./BalanceView"
import FeatureMap from "./FeatureMap"
import { PLAY } from "./game-parts"
import { DEFAULT_SCHEME, SCHEMES } from "@/lib/themes"
import { useSiteScheme } from "@/lib/theme-client"
import Annotator from "./Annotator"
import LatexEditor, { type LatexOpen } from "./LatexEditor"
import { createLatexProject } from "@/lib/latex-project"
import { TEMPLATES } from "@/lib/latex"
import FloatingFiles from "./FloatingFiles"
import Sharing from "./Sharing"
import { useSharedWorkspace } from "@/hooks/use-shared-workspace"
import { comeBackTo, sharedBlobs, sharedHref } from "@/lib/shared-client"
import { LOCAL, personal, QUIET } from "@/lib/shared-doc"
import type { RoomStatus } from "@/lib/shared-room"
import FileExplorer, { type Place } from "./FileExplorer"
import { FileThumb } from "./Shapes"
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
  terminal:"Clear terminal", board:"Focus new task", ticket:"Focus ticket title",
  whiteboard:"Add sticky note", annotate:"Play or pause media", latex:"Compile document"
}
const shortcutStorage = "iterations.focus-shortcuts.v1"
const names: Record<View, string> = {
  terminal: "Terminal",
  board: "Task board",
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
  "features",
  "scene",
  "assets",
  "balance",
  "files",
  "annotate",
  "latex",
])
const syncText: Record<SyncStatus, string> = {
  checking: "Autosave enabled · checking account sync…",
  local: "Autosave enabled · local workspace",
  "signed-out": "Autosave enabled · local workspace · sign in to sync",
  synced: "Autosave enabled · synced to your account",
  saving: "Saving to your account…",
  error: "Saved in this browser · account sync is unavailable right now",
}
const sharedText: Record<RoomStatus, string> = {
  opening: "Opening the shared workspace…",
  synced: "Shared · up to date",
  saving: "Shared · saving…",
  offline: "Offline · changes are kept here and sent when you are back",
  "signed-out": "Signed out · sign in to keep sharing",
  gone: "You are no longer in this workspace",
  reset: "Opening the shared workspace…",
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
  const [renamingNode, setRenamingNode] = useState<string | null>(null)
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
  /** The ticket the arrow keys are on, on the task board. */
  const [boardCursor, setBoardCursor] = useState<string | null>(null)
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
  const cycleTerminalMode = () => {
    setTerminalMode((mode) =>
      mode === "modal" ? "floating" : mode === "floating" ? "split" : "modal"
    )
    setTerminalOpen(true)
  }
  const terminalDialog = useRef<HTMLDialogElement>(null)
  const mainPrompt = useRef<HTMLInputElement>(null)
  const popupPrompt = useRef<HTMLInputElement>(null)
  const [notice, setNotice] = useState("")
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
  const [query, setQuery] = useState("")
  const [labelFilter, setLabelFilter] = useState("")
  const [needsSubmission, setNeedsSubmission] = useState(false)
  const [renaming, setRenaming] = useState<string | null>(null)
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
  const { state: sharing, room } = useSharedWorkspace(
    settled ? shared : undefined,
    (contents, first) => {
      const next = { ...live.current, ...contents }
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
    }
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
      "Opened the workspace from your account. What was in this browser is kept under Customize → Your data."
    )
  })
  const [username, setUsername] = useState<string | null>(null)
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
  /**
   * Confetti for whatever an edit finished: a ticket checked off, or a
   * column, node or the whole board reaching 100%.
   */
  const celebrate = (before: WorkspaceData, after: WorkspaceData) => {
    if (!confettiOn(after)) return
    const finished = completions(before, after)
    if (!finished.length) return
    const big = finished.filter((c) => c.kind !== "task").length
    confetti({ size: 1 + big, accent: after.accent })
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
    setNotice(done ? "Undone. Ctrl+Shift+Z redoes." : "Nothing to undo.")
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
      if (!blob) return setNotice("This file's contents are not on this device.")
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
    }, "Placed on the whiteboard.")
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
              title="Switch workspace, or share this one"
              onClick={() => setSharingOpen(true)}
            >
              <span>{shared ? sharing?.name || "Shared" : "Personal"}</span>
              <small>{shared ? "Shared" : "Share"}</small>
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
                    title="Views you put away. They still open from here and with cd."
                    onClick={() => setShowHidden(!showHidden)}
                    {...(inPopup ? {} : dropProps(name))}
                  >
                    <span aria-hidden="true">{showHidden ? "▾" : "▸"}</span>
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
                        title={
                          inPopup
                            ? undefined
                            : "Drag to reorder (or Alt+↑/↓) · drag onto a pane to split"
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
                      </button>
                      {!inPopup && (
                        <button
                          className={styles.navHide}
                          aria-label={`${hidden ? "Show" : "Hide"} ${names[tab]}`}
                          title={hidden ? "Show in the sidebar" : "Hide from the sidebar"}
                          onClick={() => arrange(toggleHidden(groups, tab))}
                        >
                          {hidden ? "+" : "−"}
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
              title={username ? "Your account" : "Sign in or make an account"}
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

  function ticket(task: Task, close: () => void, pane = false) {
    return (
      <div data-scope="ticket" className={`${styles.ticketPanel} ${pane ? styles.ticketPane : ""}`}>
        <div className={styles.ticketHead}>
          <div>
            <p className={styles.eyebrow}>TICKET</p>
            <code title={task.id}>{task.id.slice(0, 8)}</code>
          </div>
          <button
            className={styles.iconButton}
            aria-label="Close ticket"
            title="Close"
            onClick={close}
          >
            ×
          </button>
        </div>
        <label className={styles.field}>
          Title
          <input
            data-primary="" value={task.title}
            onChange={(e) =>
              change((w) => updateTask(w, task.id, { title: e.target.value }))
            }
          />
        </label>
        <div className={styles.fieldRow}>
          <label className={styles.field}>
            Column
            <select
              value={task.column}
              onChange={(e) =>
                change((w) =>
                  updateTask(w, task.id, { column: e.target.value })
                )
              }
            >
              {w.columns.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label className={styles.field}>
            Submission
            <select
              value={task.submission}
              onChange={(e) =>
                change((w) =>
                  updateTask(w, task.id, {
                    submission: e.target.value as Task["submission"],
                  })
                )
              }
            >
              <option value="none">Not applicable</option>
              <option value="pending">Not submitted</option>
              <option value="submitted">Submitted</option>
            </select>
          </label>
        </div>
        <label className={styles.check}>
          <input
            type="checkbox"
            checked={task.done}
            onChange={(e) =>
              change((w) => updateTask(w, task.id, { done: e.target.checked }))
            }
          />
          Completed
        </label>
        {task.moment && (
          <button
            className={styles.moment}
            onClick={() => {
              setSplitTask(task.id)
              openMoment(task.moment!)
            }}
          >
            {PLAY} Watch it happen at {clock(task.moment.at)}
          </button>
        )}
        {(w.features ?? []).length > 0 && (
          <>
            <h2>Feature</h2>
            <div className={styles.ticketFeatures}>
              {taskFeatures(w, task.id).map((f) => (
                <span key={f.id}>
                  <button
                    onClick={() => {
                      setSplitTask(task.id)
                      show("features", f.id)
                    }}
                  >
                    ◆ {f.name}
                  </button>
                  <button
                    className={styles.iconButton}
                    aria-label={`Take off ${f.name}`}
                    title="Take off this feature"
                    onClick={() =>
                      change((w) => linkFeatureTask(w, f.id, task.id, false))
                    }
                  >
                    ×
                  </button>
                </span>
              ))}
              <select
                aria-label="Add this ticket to a feature"
                value=""
                onChange={(e) =>
                  e.target.value &&
                  change((w) => linkFeatureTask(w, e.target.value, task.id))
                }
              >
                <option value="">Part of a feature…</option>
                {(w.features ?? [])
                  .filter((f) => !f.taskIds.includes(task.id))
                  .map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
              </select>
            </div>
          </>
        )}
        <h2>Labels</h2>
        {w.labels.length ? (
          <div className={styles.badges}>
            {w.labels.map((l) => (
              <label
                key={l.id}
                className={`${styles.label} ${styles.labelToggle}`}
                style={labelStyle(l)}
              >
                <input
                  type="checkbox"
                  checked={task.labels.includes(l.id)}
                  onChange={(e) =>
                    change((w) =>
                      updateTask(w, task.id, {
                        labels: e.target.checked
                          ? [...task.labels, l.id]
                          : task.labels.filter((id) => id !== l.id),
                      })
                    )
                  }
                />
                {l.name}
              </label>
            ))}
          </div>
        ) : (
          <p className={styles.hint}>
            Create labels in Customize or with label new.
          </p>
        )}
        <h2>
          Checklist{" "}
          <small>
            {(task.checklist ?? []).filter((item) => item.done).length}/
            {(task.checklist ?? []).length}
          </small>
        </h2>
        <div
          className={styles.taskProgress}
          role="img"
          aria-label={`${Math.round(taskProgress(task) * 100)}% complete`}
        >
          <i style={{ width: `${taskProgress(task) * 100}%` }} />
          <span>{Math.round(taskProgress(task) * 100)}%</span>
        </div>
        {(task.checklist ?? []).map((item) => (
          <div className={styles.checkItem} key={item.id}>
            <input
              type="checkbox"
              checked={item.done}
              aria-label={`Done: ${item.text}`}
              onChange={(e) =>
                change((w) =>
                  updateChecklistItem(w, task.id, item.id, {
                    done: e.target.checked,
                  })
                )
              }
            />
            <input
              value={item.text}
              aria-label="Checklist step"
              className={item.done ? styles.done : ""}
              onChange={(e) =>
                change((w) =>
                  updateChecklistItem(w, task.id, item.id, {
                    text: e.target.value,
                  })
                )
              }
            />
            <button
              className={styles.iconButton}
              aria-label={`Remove step: ${item.text}`}
              title="Remove step"
              onClick={() =>
                change((w) => removeChecklistItem(w, task.id, item.id))
              }
            >
              ×
            </button>
          </div>
        ))}
        <form
          className={styles.checkForm}
          onSubmit={(e) => {
            e.preventDefault()
            const text = formText(e, "step")
            if (text) {
              change((w) => addChecklistItem(w, task.id, text))
              e.currentTarget.reset()
            }
          }}
        >
          <input
            name="step"
            aria-label="New checklist step"
            placeholder="Add a step…"
          />
          <button>Add step</button>
        </form>
        <p className={styles.hint}>
          Ticked steps move this ticket&apos;s percentage, which feeds its
          column&apos;s bar. Completing the ticket counts as 100%.
        </p>
        <h2>
          Files <small>{ticketFiles(w, task.id).length}</small>
        </h2>
        {ticketFiles(w, task.id).length > 0 && (
          <div className={styles.ticketFiles}>
            {ticketFiles(w, task.id).map((file) => (
              <button
                key={file.id}
                title={`Open ${file.name}`}
                onClick={() => {
                  setSplitTask(task.id)
                  annotate(file.id)
                }}
              >
                <FileThumb file={file} className={styles.ticketFileThumb} />
                <span>{file.name}</span>
              </button>
            ))}
          </div>
        )}
        <div className={styles.actions}>
          <label className={styles.fileButton}>
            Attach files…
            <input
              type="file"
              multiple
              onChange={(e) => {
                const list = [...(e.target.files ?? [])]
                if (list.length) void importFiles(list, { taskId: task.id })
                e.target.value = ""
              }}
            />
          </label>
          <button
            onClick={() => {
              setSelected(null)
              setSplitTask(task.id)
              setFilePlace({ type: "task", id: task.id })
              open("files")
            }}
          >
            Open folder ↗
          </button>
        </div>
        <h2>
          Linked whiteboard items{" "}
          <small>{ticketWhiteboardItems(w, task.id).length}</small>
        </h2>
        <div className={styles.whiteboardLinks}>
          {ticketWhiteboardItems(w, task.id).map((item) => (
            <button
              key={item.id}
              onClick={() => {
                setSelected(null)
                open("whiteboard")
                setSplitTask(task.id)
                setWhiteboardFocus({ id: item.id, request: Date.now() })
              }}
            >
              <span>{item.kind}</span>
              <strong>{item.title}</strong>
              <span>Locate ↗</span>
            </button>
          ))}
          {!ticketWhiteboardItems(w, task.id).length && (
            <p className={styles.hint}>
              Link a whiteboard item to this ticket to see it here automatically.
            </p>
          )}
        </div>
        <h2>
          Comments <small>{task.comments.length}</small>
        </h2>
        <p className={styles.hint}>Discussion and feedback on this ticket.</p>
        {task.comments.map((c, i) => (
          <p className={styles.comment} key={i}>
            <span className={styles.commentLabel}>◌ Comment {i + 1}</span>
            {c}
          </p>
        ))}
        <form
          onSubmit={(e) => {
            e.preventDefault()
            const text = formText(e, "comment")
            if (text) {
              change((w) =>
                updateTask(w, task.id, {
                  comments: [...task.comments, text],
                })
              )
              e.currentTarget.reset()
            }
          }}
        >
          <textarea
            name="comment"
            required
            aria-label="Comment"
            placeholder="Add context or a note…"
          />
          <button>Add comment</button>
        </form>
        <div className={styles.ticketFoot}>
          <span>Created {new Date(task.created).toLocaleDateString()}</span>
          <button
            className={styles.danger}
            onClick={() => {
              close()
              change(
                (w) => deleteTask(w, task.id),
                "Task deleted. Restore its checkpoint in History to undo."
              )
            }}
          >
            Delete task
          </button>
        </div>
      </div>
    )
  }

  function board() {
    const visible = w.tasks.filter(
      (t) =>
        t.title.toLowerCase().includes(query.toLowerCase()) &&
        (!labelFilter || t.labels.includes(labelFilter)) &&
        (!needsSubmission || (t.done && t.submission === "pending"))
    )
    const cursorTask = visible.find((t) => t.id === boardCursor)
    return (
      <section
        className={styles.view}
        tabIndex={-1}
        data-keys
        // The arrow keys walk from ticket to ticket instead of scrolling:
        // Enter opens one, Space completes it, Shift+←/→ moves it a column.
        onKeyDown={(e) => {
          if (
            e.ctrlKey ||
            e.metaKey ||
            e.altKey ||
            (e.target as HTMLElement).closest(
              "input,textarea,select,[contenteditable=true],[role=menu]"
            )
          )
            return
          const step = {
            ArrowLeft: "left",
            ArrowRight: "right",
            ArrowUp: "up",
            ArrowDown: "down",
          }[e.key] as "left" | "right" | "up" | "down" | undefined
          if (step) {
            e.preventDefault()
            if (e.shiftKey && cursorTask && (step === "left" || step === "right")) {
              const to =
                w.columns[
                  w.columns.indexOf(cursorTask.column) +
                    (step === "left" ? -1 : 1)
                ]
              if (to) change((w) => updateTask(w, cursorTask.id, { column: to }))
              return
            }
            const next = boardNeighbour(w.columns, visible, cursorTask?.id, step)
            if (!next) return
            setBoardCursor(next)
            document
              .querySelector(`[data-ticket="${next}"]`)
              ?.scrollIntoView({ block: "nearest", inline: "nearest" })
          } else if (e.key === "Enter" && cursorTask) {
            if ((e.target as HTMLElement).closest("button,a")) return
            e.preventDefault()
            setSelected(cursorTask.id)
          } else if (e.key === " " && cursorTask) {
            if ((e.target as HTMLElement).closest("button,a")) return
            e.preventDefault()
            change((w) =>
              updateTask(w, cursorTask.id, { done: !cursorTask.done })
            )
          }
        }}
      >
        <div className={styles.viewTitle}>
          <div>
            <p className={styles.eyebrow}>A PLACE FOR EVERY NEXT STEP</p>
            <h1>
              Task board <small>{w.tasks.length}</small>
            </h1>
          </div>
          <button
            onClick={() => {
              open("terminal")
              setCommand('task new ""')
            }}
          >
            Use terminal ↗
          </button>
        </div>
        <div className={styles.toolbar}>
          <input
            aria-label="Search tasks"
            placeholder="Search tasks…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <select
            aria-label="Filter by label"
            value={labelFilter}
            onChange={(e) => setLabelFilter(e.target.value)}
          >
            <option value="">All labels</option>
            {w.labels.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
          <button
            aria-pressed={needsSubmission}
            onClick={() => setNeedsSubmission(!needsSubmission)}
          >
            Needs submission ({pending.length})
          </button>
        </div>
        <div className={styles.board}>
          {w.columns.map((column) => {
            const fallback = w.columns.find((c) => c !== column)
            const progress = columnProgress(w, column)
            const barColor = w.columnColors?.[column]
            return (
              <div
                className={styles.column}
                key={column}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault()
                  const id = e.dataTransfer.getData("text/plain")
                  if (w.tasks.some((t) => t.id === id))
                    change((w) => updateTask(w, id, { column }))
                }}
              >
                <div className={styles.columnHead}>
                  <span className={styles.columnDot} />
                  {renaming === column ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault()
                        if (
                          change((w) =>
                            renameColumn(w, column, formText(e, "name"))
                          )
                        )
                          setRenaming(null)
                      }}
                    >
                      <input
                        name="name"
                        required
                        autoFocus
                        defaultValue={column}
                        aria-label={`Rename ${column}`}
                        onFocus={(e) => e.currentTarget.select()}
                        onBlur={() => setRenaming(null)}
                        onKeyDown={(e) => {
                          if (e.key === "Escape") setRenaming(null)
                        }}
                      />
                    </form>
                  ) : (
                    <h2 onDoubleClick={() => setRenaming(column)}>{column}</h2>
                  )}
                  <small>
                    {visible.filter((t) => t.column === column).length}
                  </small>
                  <Menu
                    label={`${column} column options`}
                    className={styles.moreButton}
                    items={[
                      {
                        label: "Rename",
                        onSelect: () => setRenaming(column),
                      },
                      ...(barColor
                        ? [
                            {
                              label: "Reset bar color",
                              onSelect: () =>
                                void change((w) =>
                                  setColumnColor(w, column, undefined)
                                ),
                            },
                          ]
                        : []),
                      ...(w.nodes ?? []).map((node) => {
                        const connected = node.columns.includes(column)
                        return {
                          label: `${connected ? "Disconnect from" : "Connect to"} node: ${node.name}`,
                          onSelect: () =>
                            void change((w) =>
                              connectNode(w, node.id, column, !connected)
                            ),
                        }
                      }),
                      {
                        label: "Delete column",
                        danger: true,
                        disabled: !fallback,
                        title: fallback
                          ? `Tasks move to ${fallback}. A restore checkpoint is saved.`
                          : "Keep at least one column.",
                        onSelect: () =>
                          change(
                            (w) => deleteColumn(w, column),
                            `Column deleted. Tasks moved to ${fallback}. Undo in History.`
                          ),
                      },
                    ]}
                  >
                    ⋯
                  </Menu>
                </div>
                <div
                  className={styles.columnTasks}
                  role="region"
                  aria-label={`Tasks in ${column}`}
                  tabIndex={0}
                >
                  {visible
                    .filter((t) => t.column === column)
                    .map((t) => (
                      <article
                        key={t.id}
                        className={styles.ticket}
                        data-ticket={t.id}
                        data-cursor={t.id === boardCursor ? "" : undefined}
                        onPointerDown={() => setBoardCursor(t.id)}
                        draggable
                        onDragStart={(e) =>
                          e.dataTransfer.setData("text/plain", t.id)
                        }
                      >
                        <div className={styles.ticketTop}>
                          <span>{t.id.slice(0, 8)}</span>
                          <input
                            type="checkbox"
                            checked={t.done}
                            aria-label={`Complete ${t.title}`}
                            onChange={(e) =>
                              change((w) =>
                                updateTask(w, t.id, { done: e.target.checked })
                              )
                            }
                          />
                        </div>
                        <button
                          className={`${styles.ticketTitle} ${t.done ? styles.done : ""}`}
                          onClick={() => setSelected(t.id)}
                        >
                          {t.title}
                        </button>
                        {!!t.checklist?.length && (
                          <div
                            className={styles.ticketSteps}
                            title={`${t.checklist.filter((item) => item.done).length} of ${t.checklist.length} steps · ${Math.round(taskProgress(t) * 100)}%`}
                          >
                            <i style={{ width: `${taskProgress(t) * 100}%` }} />
                          </div>
                        )}
                        {(t.labels.length > 0 || t.submission !== "none") && (
                          <div className={styles.badges}>
                            {t.labels.map((id) => {
                              const label = w.labels.find((l) => l.id === id)
                              return label ? chip(label) : null
                            })}
                            {t.submission !== "none" && (
                              <span className={styles.badge}>
                                {t.submission === "pending"
                                  ? "Not submitted"
                                  : "Submitted"}
                              </span>
                            )}
                          </div>
                        )}
                        <div className={styles.ticketFoot}>
                          <span>
                            {!!t.checklist?.length &&
                              `${t.checklist.filter((item) => item.done).length}/${t.checklist.length} steps · `}
                            {t.comments.length}{" "}
                            {t.comments.length === 1 ? "comment" : "comments"}
                          </span>
                          <button onClick={() => setSelected(t.id)}>
                            Details ↗
                          </button>
                        </div>
                      </article>
                    ))}
                  {!visible.some((t) => t.column === column) && (
                    <div className={styles.emptyColumn}>
                      Room for your next step.
                    </div>
                  )}
                </div>
                {/* Completion of every ticket in the column: one segment a
                    ticket, each filled as far as that ticket has come. */}
                <div
                  className={styles.columnFoot}
                  style={
                    {
                      "--bar": barColor ?? "var(--alpha-accent)",
                    } as CSSProperties
                  }
                >
                  <div
                    className={styles.segments}
                    role="img"
                    aria-label={`${column}: ${progress.percent}% complete, ${progress.done} of ${progress.total} tickets done`}
                  >
                    {progress.tasks.map((t) => (
                      <i
                        key={t.id}
                        title={`${t.title}: ${Math.round(t.progress * 100)}%`}
                      >
                        <b style={{ width: `${t.progress * 100}%` }} />
                      </i>
                    ))}
                  </div>
                  <strong>{progress.percent}%</strong>
                  <small>
                    {progress.done}/{progress.total}
                  </small>
                  <input
                    type="color"
                    aria-label={`Bar color of ${column}`}
                    title={`Bar color (or: column color "${column}" #hex)`}
                    value={
                      barColor ?? (isHexColor(w.accent) ? w.accent : "#777777")
                    }
                    onChange={(e) =>
                      change((w) => setColumnColor(w, column, e.target.value))
                    }
                  />
                </div>
                {(w.nodes ?? []).some((n) => n.columns.includes(column)) && (
                  <div className={styles.nodeChips}>
                    {(w.nodes ?? [])
                      .filter((n) => n.columns.includes(column))
                      .map((n) => (
                        <span key={n.id} title={`Counts toward the node "${n.name}"`}>
                          → {n.name}
                        </span>
                      ))}
                  </div>
                )}
                <form
                  className={styles.inlineForm}
                  onSubmit={(e) => {
                    e.preventDefault()
                    const title = formText(e, "title")
                    if (title && change((w) => addTask(w, title, column), "Task created.")) {
                      e.currentTarget.reset()
                    }
                  }}
                >
                  <input
                    name="title"
                    required
                    data-primary="" aria-label={`New task title in ${column}`}
                    placeholder="What needs doing?"
                  />
                  <button className={styles.primary} aria-label={`Add task to ${column}`}>+ Add task</button>
                </form>
              </div>
            )
          })}
          <form
            className={styles.newColumn}
            onSubmit={(e) => {
              e.preventDefault()
              const form = e.currentTarget
              if (change((w) => addColumn(w, formText(e, "column"))))
                form.reset()
            }}
          >
            <input
              name="column"
              required
              aria-label="New column name"
              placeholder="Column name"
            />
            <button>+ Add column</button>
          </form>
        </div>
        <div className={styles.nodes}>
          <div className={styles.nodesHead}>
            <h2>
              Progress nodes <small>{(w.nodes ?? []).length}</small>
            </h2>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const form = e.currentTarget
                if (change((w) => addNode(w, formText(e, "node")))) form.reset()
              }}
            >
              <input
                name="node"
                required
                aria-label="New node name"
                placeholder="Node name, e.g. Release"
              />
              <button>+ Node</button>
            </form>
          </div>
          {(w.nodes ?? []).map((node) => {
            const combined = nodeProgress(w, node)
            const connected = nodeColumns(w, node)
            return (
              <div
                className={styles.node}
                key={node.id}
                style={
                  {
                    "--bar": node.color ?? "var(--alpha-accent)",
                  } as CSSProperties
                }
              >
                <div className={styles.nodeTop}>
                  <span className={styles.nodeMark} aria-hidden="true" />
                  {renamingNode === node.id ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault()
                        if (
                          change((w) =>
                            updateNode(w, node.id, { name: formText(e, "name") })
                          )
                        )
                          setRenamingNode(null)
                      }}
                    >
                      <input
                        name="name"
                        required
                        autoFocus
                        defaultValue={node.name}
                        aria-label={`Rename ${node.name}`}
                        onFocus={(e) => e.currentTarget.select()}
                        onBlur={() => setRenamingNode(null)}
                        onKeyDown={(e) => {
                          if (e.key === "Escape") setRenamingNode(null)
                        }}
                      />
                    </form>
                  ) : (
                    <h3 onDoubleClick={() => setRenamingNode(node.id)}>
                      {node.name}
                    </h3>
                  )}
                  <strong>{combined.percent}%</strong>
                  <small>
                    {combined.done}/{combined.total} done
                  </small>
                  <input
                    type="color"
                    aria-label={`Color of ${node.name}`}
                    title={`Node color (or: node color "${node.name}" #hex)`}
                    value={
                      node.color ?? (isHexColor(w.accent) ? w.accent : "#777777")
                    }
                    onChange={(e) =>
                      change((w) =>
                        updateNode(w, node.id, { color: e.target.value })
                      )
                    }
                  />
                  <Menu
                    label={`${node.name} node options`}
                    className={styles.moreButton}
                    items={[
                      {
                        label: "Rename",
                        onSelect: () => setRenamingNode(node.id),
                      },
                      ...(node.color
                        ? [
                            {
                              label: "Reset color",
                              onSelect: () =>
                                void change((w) =>
                                  updateNode(w, node.id, { color: undefined })
                                ),
                            },
                          ]
                        : []),
                      {
                        label: "Delete node",
                        danger: true,
                        onSelect: () =>
                          void change(
                            (w) => deleteNode(w, node.id),
                            "Node deleted. Ctrl+Z brings it back."
                          ),
                      },
                    ]}
                  >
                    ⋯
                  </Menu>
                </div>
                {/* Each connected column takes room for its tickets and is
                    filled as far as that column has come. */}
                <div
                  className={styles.nodeBar}
                  role="img"
                  aria-label={`${node.name}: ${combined.percent}% of ${connected.join(", ") || "no columns"} complete`}
                >
                  {connected.map((column) => {
                    const part = columnProgress(w, column)
                    if (!part.total) return null
                    return (
                      <i
                        key={column}
                        title={`${column}: ${part.percent}% of ${part.total} ticket${part.total === 1 ? "" : "s"}`}
                        style={
                          {
                            flexGrow: part.total,
                            ...(w.columnColors?.[column]
                              ? { "--bar": w.columnColors[column] }
                              : {}),
                          } as CSSProperties
                        }
                      >
                        <b style={{ width: `${part.percent}%` }} />
                      </i>
                    )
                  })}
                </div>
                <div className={styles.nodeColumns}>
                  <small>Connected to</small>
                  {w.columns.map((column) => {
                    const on = node.columns.includes(column)
                    return (
                      <button
                        key={column}
                        aria-pressed={on}
                        title={
                          on
                            ? `Disconnect ${column}`
                            : `Connect ${column}`
                        }
                        onClick={() =>
                          change((w) => connectNode(w, node.id, column, !on))
                        }
                      >
                        {on ? "● " : "○ "}
                        {column}
                      </button>
                    )
                  })}
                </div>
              </div>
            )
          })}
          {!(w.nodes ?? []).length && (
            <p className={styles.hint}>
              A node connects to several columns and shows their completion
              combined into one percentage. Create one here, or with node new
              &quot;Release&quot; &quot;Backlog&quot; &quot;Done&quot;.
            </p>
          )}
        </div>
        <p className={styles.hint}>
          Drag tickets between columns, or move them in Details. Use ⋯ on a
          column to rename or delete it. The bar under a column shows every
          ticket&apos;s completion; pick its color beside it or with column
          color. Completion is separate from column and submission status.
        </p>
      </section>
    )
  }
  function whiteboard() {
    return (
      <Whiteboard
        focusItem={whiteboardFocus}
        groups={w.groups ?? []}
        onConnect={(from, to) =>
          change((w) => linkItems(w, from, to), "Connected. Select the arrow to change its ends.")
        }
        onSelectionAction={(selected, action) =>
          change(
            (w) => applySelection(w, selected, action),
            `Whiteboard ${action.type} saved. Restore in History if needed.`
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
            "Object deleted. Undo in History."
          )
        }
        onFileDrop={placeOnWhiteboard}
        onObjectAdd={(kind,at) =>
          change((w) => addWhiteboardObject(w, kind, "", at ?? boardCenter(), !!at))
        }
        onLinkTicket={(id) =>
          change(
            (w) => linkObjectToTask(w, id),
            "Ticket link added. Choose its ticket on the new node."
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
              comments: ["Created from Whiteboard notes: " + text],
            })
          }, "Task created from your selection.")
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
        <p className={styles.eyebrow}>SMALL STEPS. VISIBLE PROGRESS.</p>
        <h1>Your statistics</h1>
        <div className={styles.metrics}>
          {[
            [w.tasks.length, "Total tasks"],
            [completed, "Completed"],
            [`${percent}%`, "Completion"],
            [pending.length, "Needs submission"],
          ].map(([value, label]) => (
            <div key={label}>
              <strong>{value}</strong>
              <span>{label}</span>
            </div>
          ))}
        </div>
        {!w.tasks.length && (
          <div className={styles.empty}>
            Nothing to measure yet.
            <span>
              Create a task on the board or with task new, and your progress
              shows up here.
            </span>
          </div>
        )}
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
          <div className={styles.panel}>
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
            {!w.labels.length && (
              <p className={styles.hint}>
                No labels yet. Create them in Customize.
              </p>
            )}
          </div>
        </div>
      </section>
    )
  }
  function inbox() {
    return (
      <section className={styles.view}>
        <p className={styles.eyebrow}>YOU DECIDE WHAT COMES IN</p>
        <h1>
          Incoming changes <small>{w.proposals.length}</small>
        </h1>
        <p className={styles.muted}>
          Review proposed changes before they reach your board. This alpha
          accepts manual JSON imports; external connectors are planned.
        </p>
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
                  ? `Update: “${old.title}” → “${p.title}”${p.done !== undefined ? ` · Completed: ${old.done ? "yes" : "no"} → ${p.done ? "yes" : "no"}` : ""}`
                  : "Create a new task in the first column"}
              </p>
              <div className={styles.actions}>
                <button
                  className={styles.primary}
                  onClick={() => {
                    open("terminal")
                    submitCommand(undefined, `merge "${p.id}"`)
                  }}
                >
                  Review merge →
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
          <div className={styles.empty}>
            All caught up.
            <span>Imported proposals will appear here for review.</span>
          </div>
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
                "Proposals imported. Review before merging."
              )
            )
              setPendingJson("")
          }}
        >
          <h2>Import proposals</h2>
          <p className={styles.hint}>
            Required: id, title, source. Optional for updates: taskId (full ID),
            done (boolean).
          </p>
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
            <button className={styles.primary}>Import for review</button>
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
        <p className={styles.eyebrow}>MOVE FORWARD. KEEP A WAY BACK.</p>
        <h1>
          Workspace history <small>{w.commits.length}</small>
        </h1>
        <p className={styles.muted}>
          Named checkpoints save tasks, columns, labels, whiteboard items,
          drawings, and notes. Restoring preserves the history and saves the
          current state first.
        </p>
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
            placeholder="Describe this checkpoint"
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
                    {c.snapshot.tasks.length} tasks ·{" "}
                    {(c.snapshot.objects ?? []).length} whiteboard items
                  </span>
                </div>
                <button
                  onClick={() => {
                    open("terminal")
                    submitCommand(undefined, `revert ${c.id}`)
                  }}
                >
                  Restore…
                </button>
              </div>
            ))}
          </div>
        )}
        {!w.commits.length && (
          <div className={styles.empty}>
            Your story starts here.
            <span>Save a checkpoint before a big change.</span>
          </div>
        )}
      </section>
    )
  }
  function settings() {
    return (
      <section className={styles.view}>
        <p className={styles.eyebrow}>MAKE YOURSELF AT HOME</p>
        <h1>Customize your space</h1>
        <div className={styles.panel}>
          <h2>Keyboard shortcuts</h2>
          <p>Ctrl+Shift+U moves the keyboard to the next open tab, or the next pane on a split screen. Ctrl+[ and Ctrl+] step back and forward. Ctrl+Shift+X closes the focused tab. F6 cycles panes.</p>
          <p>Choose a Ctrl+Shift shortcut for each focused tool on this device.</p>
          {Object.entries(actions).map(([name,label])=>(
            <label key={name} className={styles.fieldRow}>{label}
              <select value={bindings[name]??"k"} onChange={e=>{
                const next={...bindings,[name]:e.target.value}
                setBindings(next)
                try {localStorage.setItem(shortcutStorage,JSON.stringify(next))}catch{/* Session only */}
              }}>
                <option value="">Off</option>
                {Array.from("abcdefgijklnopqrstvw").map(k=><option key={k} value={k}>Ctrl+Shift+{k.toUpperCase()}</option>)}
              </select>
            </label>
          ))}
        </div>
        <div className={styles.panel}>
          <h2>Sidebar</h2>
          <p className={styles.muted}>
            Drag the views in the sidebar into any order. Untick what you do not
            use and it moves under Hidden at the bottom. Kept on this device.
          </p>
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
              Back to the usual order
            </button>
          </div>
        </div>
        <div className={styles.panel}>
          <h2>Site theme</h2>
          <p className={styles.muted}>
            Choose colors for your workspace and terminal. This device remembers
            your choice. You can also use theme list and theme &lt;name&gt;.
          </p>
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
          <h2>Accent color</h2>
          <p className={styles.muted}>
            Original uses the theme&apos;s own accent. The other palettes change
            only the accent color, on top of whichever site theme is active.
          </p>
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
              Custom accent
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
              Subtle retro scanlines
            </label>
            <label className={styles.check}>
              <input
                type="checkbox"
                checked={confettiOn(w)}
                onChange={(e) =>
                  change((w) => ({ ...w, confetti: e.target.checked }))
                }
              />
              Confetti when a ticket or anything reaches 100%
            </label>
          </div>
        </div>
        <div className={styles.panel}>
          <h2>Typography</h2>
          <p className={styles.muted}>
            Change the font used across the site. It is remembered in this
            browser.
          </p>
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
          <p className={styles.hint}>
            Google fonts load from fonts.googleapis.com. Uploads accept .woff2,
            .woff, .ttf and .otf up to 1.5 MB and stay on this device. Animation
            respects reduced-motion preferences.
          </p>
        </div>
        <div className={styles.panel}>
          <h2>
            Labels <small>{w.labels.length}</small>
          </h2>
          <p className={styles.muted}>
            Global labels are available workspace-wide; local labels belong to
            this board. This alpha has one board.
          </p>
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
                    tasks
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
                        "Label deleted. Undo in History."
                      )
                    }
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className={styles.panel}>
          <h2>Your data</h2>
          <p className={styles.muted}>
            {shared
              ? "Shared with everyone in this workspace, and kept in this browser for when you are offline. Your accent, pen and terminal settings are your own. File contents stay on the device they were imported on."
              : sync === "synced" || sync === "saving" || sync === "error"
              ? "Saved in this browser and synced to your account. Sign in on another device to pick up where you left off."
              : sync === "signed-out"
                ? "Stored in this browser on this device. Sign in to sync this workspace to your account."
                : "Stored in this browser on this device. No account or cloud sync is required. Export backups before clearing browser data."}
          </p>
          <div className={styles.actions}>
            <button onClick={() => exportBackup()}>Export workspace JSON ↓</button>
            <Link href="/account">{username ? "Your account" : "Sign in"}</Link>
            <label className={styles.fileButton}>
              Restore from backup…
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
              <p className={styles.muted}>
                Work that was here when a different workspace was opened.
              </p>
              {aside.map((item) => (
                <div key={item.id} className={styles.actions}>
                  <span>
                    {new Date(item.date).toLocaleString()} ·{" "}
                    {item.workspace.tasks.length} tasks
                  </span>
                  <button onClick={() => openAside(item)}>Open</button>
                  <button onClick={() => exportBackup(item.workspace)}>
                    Export ↓
                  </button>
                  <button onClick={() => discardAside(item)}>Delete</button>
                </div>
              ))}
            </>
          )}
          <p className={styles.hint}>
            Alpha {VERSION} · Under active rework and testing.
          </p>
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
            &gt;_ {SHELL_TITLES[shell]} · workspace terminal
          </h2>
          <div className={styles.terminalWindowControls}>
            <button onClick={() => setExplorerOpen(true)}>Files</button>
            <button
              title="Cycle terminal mode (M outside text fields)"
              onClick={cycleTerminalMode}
            >
              M
            </button>
            <select
              aria-label="Terminal mode"
              value={terminalMode}
              onChange={(e) =>
                setTerminalMode(e.target.value as typeof terminalMode)
              }
            >
              <option value="modal">Active modal</option>
              <option value="floating">Floating window</option>
              <option value="split">Split pane</option>
            </select>
            <button
              aria-label={sidebarHidden ? "Show sidebar" : "Hide sidebar"}
              onClick={() => setSidebarHidden((hidden) => !hidden)}
            >
              ☰
            </button>
            <button
              className={styles.iconButton}
              aria-label="Close workspace terminal"
              onClick={() => setTerminalOpen(false)}
            >
              ×
            </button>
          </div>
        </div>
        <div className={styles.popupBody} data-terminal-window>
          {terminalMode === "modal" && !sidebarHidden && sidebar(true)}
          {terminal(true)}
        </div>
        <div className={styles.popupHint}>
          Tab complete · ↑↓ history · Ctrl+R search · Esc or Ctrl+Y close · M
          mode (outside the prompt)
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
            ☰
          </button>
          <span>
            Workspace <span className={styles.muted}>/</span>{" "}
            <b>{names[view]}</b>
          </span>
          <div>
            <span className={styles.alphaBadge}>ALPHA 01</span>
            <button
              disabled={!ready}
              onClick={() => setTerminalOpen(true)}
              aria-keyshortcuts="Control+y"
            >
              &gt;_ Terminal <small>Ctrl+Y</small>
            </button>
            <button
              disabled={!ready}
              onClick={() => splitWith("row", null)}
              aria-keyshortcuts="Control+\"
              title="Split side by side and choose what to open (Ctrl+\ or V)"
            >
              ◫ Split <small>Ctrl+\</small>
            </button>
            <button
              disabled={!ready}
              onClick={() => splitWith("column", null)}
              aria-label="Split top and bottom"
              title="Split top and bottom and choose what to open (Ctrl+Shift+\ or H)"
            >
              {STACKED}
            </button>
          </div>
        </header>
        <div className={styles.tabbar} role="tablist" aria-label="Open views">
          {tabs.map((v) => (
            <div
              key={v}
              className={`${styles.tab} ${view === v ? styles.activeTab : ""}`}
              title="Ctrl+Shift+U next tab, Ctrl+[ previous tab. Drag onto a pane to split."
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
                  title="Close tab (Ctrl+Shift+X)"
                  onClick={() => closeTab(v)}
                >
                  ×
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
              ＋
            </Menu>
          )}
        </div>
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
              ×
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
                <div className={styles.pane} aria-label="Ticket">
                  {ticket(paneTask, () => setSplitTask(null), true)}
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
                  (sharing.status === "synced" && sharing.role === "viewer"
                    ? "Shared · view only"
                    : sharedText[sharing.status])
                : ready && !shared
                  ? syncText[sync]
                  : "Loading"}
          </span>
          <span>
            {completed}/{w.tasks.length} complete{" "}
            <span className={styles.muted}>/</span> {VERSION}
          </span>
        </footer>
      </div>
      {sharingOpen && (
        <Sharing
          shared={shared}
          name={sharing?.name ?? ""}
          current={w}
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
      <dialog
        ref={dialog}
        className={styles.dialog}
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
