"use client"

// The LaTeX view: write a document on the left, see it typeset on the right.
// A document is a folder in Files (its main .tex file plus whatever that pulls
// in); it is compiled to PDF in this browser by lib/latex-engine.ts. Around
// the editor: the document's files, an outline, a package browser and a font
// picker, and the problems TeX reported in plain words.
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react"
import type { Awareness } from "y-protocols/awareness"
import type { Workspace } from "@/lib/alpha"
import {
  addFile,
  addProject,
  deleteFile,
  fileKind,
  folderPath,
  isTexFile,
  isTexSource,
  projectFiles,
  renameFile,
  texProjects,
  updateFile,
} from "@/lib/files"
import { download, getText, putBlob, useFilesVersion } from "@/lib/file-store"
import type { Room } from "@/lib/shared-room"
import {
  addPackage,
  analyze,
  completions,
  currentFont,
  findMainFile,
  FONTS,
  needsRerun,
  outline,
  PACKAGES,
  parseLog,
  renameReferences,
  setFont,
  TEMPLATES,
  wordCount,
  type Diagnostic,
  type Template,
} from "@/lib/latex"
import { cancelCompile, compileLatex, engineCached } from "@/lib/latex-engine"
import {
  createLatexProject,
  createProjectFile,
  readProject,
} from "@/lib/latex-project"
import Icon, { type IconName } from "./Icon"
import ImagePicker, { texPicture } from "./ImagePicker"
import LatexSource, { CARET, type SourceCommands } from "./LatexSource"
import Menu from "./Menu"
import { Divider } from "./Panes"
import PdfView from "./PdfView"
import TexPreview from "./TexPreview"
import styles from "./latex.module.css"

type Change = (
  fn: (current: Workspace) => Workspace,
  message?: string
) => boolean
/** The document being edited (its folder; undefined is loose top-level files) and the file shown. */
export type LatexOpen = { folder: string | undefined; file?: string } | null
type Props = {
  w: Workspace
  change: Change
  /** A change that is bookkeeping, not an undo step (a file's size after saving). */
  amend: (fn: (current: Workspace) => Workspace) => void
  open: LatexOpen
  onOpen: (open: LatexOpen) => void
  onImport: (
    files: File[],
    where?: { folder?: string; taskId?: string }
  ) => Promise<string[]>
  /** Opens a file that is not text (an image, the PDF) in Annotate. */
  onAnnotate: (fileId: string) => void
  notify: (message: string) => void
  /** Set in a shared workspace: its texts are typed in together. */
  together?: {
    room: RefObject<Room | null>
    awareness: Awareness
    editor: boolean
  }
}

/** What the document can be looked at as. */
const FORMATS = { page: "Formatted", pdf: "PDF", text: "Plain text" }
type Format = keyof typeof FORMATS
const FORMAT = "iterations:latex-format"
/** What the Insert menu puts in; CARET is where the caret, or the selection, goes. */
const INSERTS: [string, IconName, string][] = [
  ["Section", "text", `\\section{${CARET}}\n`],
  ["Subsection", "text", `\\subsection{${CARET}}\n`],
  ["Bold", "text", `\\textbf{${CARET}}`],
  ["Italic", "text", `\\emph{${CARET}}`],
  [
    "Bulleted list",
    "bullets",
    `\\begin{itemize}\n  \\item ${CARET}\n\\end{itemize}\n`,
  ],
  [
    "Numbered list",
    "checklist",
    `\\begin{enumerate}\n  \\item ${CARET}\n\\end{enumerate}\n`,
  ],
  ["Equation", "feature", `\\begin{equation}\n  ${CARET}\n\\end{equation}\n`],
  [
    "Table",
    "columns",
    `\\begin{table}[h]\n  \\centering\n  \\begin{tabular}{l l}\n    \\hline\n    ${CARET} &  \\\\\n    \\hline\n     &  \\\\\n    \\hline\n  \\end{tabular}\n  \\caption{}\n\\end{table}\n`,
  ],
  ["Link", "link", `\\href{https://}{${CARET}}`],
  ["Quote", "comment", `\\begin{quote}\n  ${CARET}\n\\end{quote}\n`],
]

const AUTO = "iterations:latex-auto"
const CATEGORIES: [Template["category"], string][] = [
  ["resume", "Resumes and CVs"],
  ["letter", "Letters"],
  ["article", "Articles"],
  ["report", "Reports"],
  ["slides", "Slides"],
  ["notes", "Notes"],
  ["other", "Other"],
]
const FONT_KINDS: [string, string][] = [
  ["serif", "Serif"],
  ["sans", "Sans serif"],
  ["mono", "Monospace"],
  ["math", "Maths"],
  ["icons", "Icons"],
]
/** "./chapters/a.tex" and "/main.tex", as TeX logs write them, as document paths. */
const logPath = (file: string) => file.replace(/^\.?\/+/, "")

export default function LatexEditor(props: Props) {
  const { w, open } = props
  // A document whose folder is gone (deleted, or undone away) cannot be shown.
  const exists =
    open &&
    (open.folder === undefined ||
      (w.folders ?? []).some((f) => f.id === open.folder))
  if (!open || !exists) return <Gallery {...props} />
  return <DocumentView key={open.folder ?? "loose"} {...props} open={open} />
}

// ---- Choosing or starting a document ---------------------------------------

function Gallery({ w, change, onOpen, onImport, notify }: Props) {
  const [busy, setBusy] = useState(false)
  const projects = texProjects(w)
  const start = async (template: Template) => {
    if (busy) return
    setBusy(true)
    try {
      const made = await createLatexProject(change, template.name, template)
      if (made) onOpen(made)
    } catch (error) {
      notify(
        error instanceof Error ? error.message : "Could not make the document."
      )
    } finally {
      setBusy(false)
    }
  }
  const bring = async (list: FileList | null) => {
    const picked = [...(list ?? [])]
    if (!picked.length) return
    setBusy(true)
    const name =
      picked.find((f) => isTexFile(f.name))?.name.replace(/\.[^.]+$/, "") ??
      "Imported document"
    let folder: string | undefined
    change((current) => {
      const made = addProject(current, name, [])
      folder = made.folder
      return made.workspace
    })
    const ids = await onImport(picked, { folder })
    setBusy(false)
    if (folder && ids.length) onOpen({ folder })
  }
  return (
    <section className={styles.gallery}>
      <header className={styles.galleryHead}>
        <h1>LaTeX</h1>
        <label className={styles.upload}>
          <Icon name="upload" size={15} />
          {busy ? "Working…" : "Import"}
          <input
            type="file"
            multiple
            disabled={busy}
            onChange={(e) => {
              void bring(e.target.files)
              e.target.value = ""
            }}
          />
        </label>
      </header>
      {projects.length > 0 && (
        <>
          <h2>Documents</h2>
          <div className={styles.cards}>
            {projects.map((project) => (
              <button
                key={project.folder ?? "loose"}
                className={styles.card}
                onClick={() => onOpen({ folder: project.folder })}
              >
                <Icon name="document" />
                <strong>{project.name}</strong>
              </button>
            ))}
          </div>
        </>
      )}
      {CATEGORIES.map(([category, title]) => {
        const templates = TEMPLATES.filter((t) => t.category === category)
        if (!templates.length) return null
        return (
          <div key={category}>
            <h2>{title}</h2>
            <div className={styles.cards}>
              {templates.map((template) => (
                <button
                  key={template.id}
                  className={styles.card}
                  disabled={busy}
                  onClick={() => void start(template)}
                  title={template.description}
                >
                  <Icon name="plus" />
                  <strong>{template.name}</strong>
                </button>
              ))}
            </div>
          </div>
        )
      })}
    </section>
  )
}

// ---- A document ------------------------------------------------------------

type Run = {
  status: "idle" | "running" | "done" | "failed"
  message: string
}
type Rail = "files" | "outline" | "packages" | "fonts"

function DocumentView({
  w,
  change,
  amend,
  open,
  onOpen,
  onImport,
  onAnnotate,
  notify,
  together,
}: Props & { open: NonNullable<LatexOpen> }) {
  const root = open.folder
  const entries = useMemo(() => projectFiles(w, root), [w, root])
  const sources = useMemo(
    () => entries.filter((entry) => isTexSource(entry.file.name)),
    [entries]
  )
  /** The text of each source file, by file id, as the editor has it now. */
  const [texts, setTexts] = useState<Record<string, string>>({})
  /** Files whose contents are in another browser. */
  const [absent, setAbsent] = useState<Set<string>>(new Set())
  const [pdf, setPdf] = useState<Uint8Array | null>(null)
  const [run, setRun] = useState<Run>({ status: "idle", message: "" })
  const [log, setLog] = useState("")
  const [problems, setProblems] = useState<Diagnostic[]>([])
  const [showProblems, setShowProblems] = useState(false)
  const [showLog, setShowLog] = useState(false)
  const [rail, setRail] = useState<Rail | null>("files")
  const [ratio, setRatio] = useState(0.5)
  const [narrow, setNarrow] = useState(false)
  const [showing, setShowing] = useState<"source" | "preview">("source")
  const [format, setFormat] = useState<Format>(() => {
    try {
      const kept = localStorage.getItem(FORMAT)
      return kept && kept in FORMATS ? (kept as Format) : "page"
    } catch {
      return "page"
    }
  })
  const chooseFormat = (next: Format) => {
    setFormat(next)
    try {
      localStorage.setItem(FORMAT, next)
    } catch {
      // Holds for now.
    }
  }
  const commands = useRef<SourceCommands | null>(null)
  const [picking, setPicking] = useState(false)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [goto, setGoto] = useState<{ line: number; request: number } | null>(
    null
  )
  const [cursorLine, setCursorLine] = useState(1)
  const [search, setSearch] = useState("")
  const [auto, setAuto] = useState(() => {
    try {
      return localStorage.getItem(AUTO) !== "0"
    } catch {
      return true
    }
  })
  // The first compile downloads the engine; after that compiling is automatic.
  const [engineReady, setEngineReady] = useState(engineCached)
  /** Counts the writer's edits, so a compile can follow each pause in typing. */
  const [edits, setEdits] = useState(0)
  /** The text completion is built from: the active file once typing pauses. */
  const [settled, setSettled] = useState("")
  const frame = useRef<HTMLElement>(null)

  // ---- Reading the document's files
  const asked = useRef(new Set<string>())
  const arrived = useFilesVersion()
  const room = together?.room
  /** The text others can type in too, when this file has one. */
  const sharedText = (blob: string) => room?.current?.shared.sources.get(blob)
  useEffect(() => {
    const shared = room?.current?.shared.sources
    if (!shared) return
    const names = new Map(sources.map(({ file }) => [file.blob, file.id]))
    const read = (keys: Iterable<string>) => {
      const found: Record<string, string> = {}
      for (const key of keys) {
        const id = names.get(key)
        const text = id && shared.get(key)
        if (id && text) {
          found[id] = text.toString()
          asked.current.add(id)
        }
      }
      const ids = Object.keys(found)
      if (!ids.length) return
      setAbsent((prev) =>
        ids.some((id) => prev.has(id))
          ? new Set([...prev].filter((id) => !(id in found)))
          : prev
      )
      setTexts((prev) =>
        ids.every((id) => prev[id] === found[id]) ? prev : { ...prev, ...found }
      )
      setEdits((n) => n + 1)
    }
    const onChange = (events: { path: (string | number)[] }[]) =>
      read(
        events.some((event) => !event.path.length)
          ? names.keys()
          : new Set(events.map((event) => String(event.path[0])))
      )
    read(names.keys())
    shared.observeDeep(onChange as never)
    return () => shared.unobserveDeep(onChange as never)
  }, [room, sources])
  useEffect(() => {
    for (const { file } of sources) {
      if (asked.current.has(file.id)) continue
      asked.current.add(file.id)
      void getText(file.blob).then((text) => {
        // Asked for again when something arrives.
        if (text === undefined) asked.current.delete(file.id)
        setAbsent((prev) => {
          if (prev.has(file.id) === (text === undefined)) return prev
          const next = new Set(prev)
          if (text === undefined) next.add(file.id)
          else next.delete(file.id)
          return next
        })
        setTexts((prev) =>
          prev[file.id] ? prev : { ...prev, [file.id]: text ?? "" }
        )
      })
    }
  }, [sources, arrived])
  const loaded = sources.every(({ file }) => file.id in texts)

  const main = useMemo(() => {
    const path = findMainFile(
      sources
        .filter(({ file }) => isTexFile(file.name) && file.id in texts)
        .map(({ file, path }) => ({ name: path, text: texts[file.id] }))
    )
    return sources.find((entry) => entry.path === path)
  }, [sources, texts])
  const active =
    sources.find((entry) => entry.file.id === open.file) ??
    main ??
    sources.find((entry) => isTexFile(entry.file.name)) ??
    sources[0]
  const activeText = active ? sharedText(active.file.blob) : undefined
  const typing = useMemo(
    () =>
      activeText && together
        ? { text: activeText, awareness: together.awareness }
        : undefined,
    [activeText, together]
  )
  const readOnly =
    !active ||
    !(active.file.id in texts) ||
    absent.has(active.file.id) ||
    (!!together && !together.editor)
  const text = active ? (texts[active.file.id] ?? "") : ""
  const mainText = main ? (texts[main.file.id] ?? "") : ""

  // ---- Saving: each change is written to this device shortly after typing stops
  const unsaved = useRef(new Map<string, string>())
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  // What work that finishes later (a save, a compile) must read as it is then.
  const latest = useRef({ entries, texts, main, root, w, edits, amend, notify, room })
  useEffect(() => {
    latest.current = { entries, texts, main, root, w, edits, amend, notify, room }
  })
  const flush = useCallback(() => {
    clearTimeout(saveTimer.current)
    const pending = [...unsaved.current]
    unsaved.current.clear()
    for (const [id, value] of pending) {
      const entry = latest.current.entries.find((e) => e.file.id === id)
      if (!entry) continue
      const blob = new Blob([value], { type: entry.file.mime })
      void putBlob(blob, entry.file.blob).then(
        () =>
          latest.current.amend((current) =>
            (current.files ?? []).some((f) => f.id === id)
              ? updateFile(current, id, { size: blob.size })
              : current
          ),
        () => latest.current.notify("This browser could not save the file.")
      )
    }
  }, [])
  useEffect(() => flush, [flush])
  const write = useCallback(
    (id: string, value: string) => {
      setTexts((prev) => (prev[id] === value ? prev : { ...prev, [id]: value }))
      setEdits((n) => n + 1)
      const entry = latest.current.entries.find((e) => e.file.id === id)
      const shared = latest.current.room?.current?.shared
      if (entry && shared?.sources.has(entry.file.blob)) {
        // hooks/use-shared-files keeps this device's copy.
        shared.writeSource(entry.file.blob, value)
        return
      }
      unsaved.current.set(id, value)
      clearTimeout(saveTimer.current)
      saveTimer.current = setTimeout(flush, 700)
    },
    [flush]
  )

  // ---- Compiling
  const running = useRef(false)
  const again = useRef(false)
  /** The edit count the last compile included; -1 before the first one. */
  const covered = useRef(-1)
  const compile = useCallback(async () => {
    if (running.current) {
      again.current = true
      return
    }
    running.current = true
    try {
      do {
        again.current = false
        const now = latest.current
        covered.current = now.edits
        if (!now.main) {
          setRun({
            status: "failed",
            message:
              "Nothing to compile: no .tex file here has \\documentclass and \\begin{document}.",
          })
          break
        }
        setRun({ status: "running", message: "Starting…" })
        const { files, missing } = await readProject(now.w, now.root, now.texts)
        const job = {
          files,
          main: now.main.path,
          onProgress: (message: string) =>
            setRun({ status: "running", message }),
        }
        let result = await compileLatex(job)
        // TeX sometimes needs one more run than the engine gave it (hyperref's
        // bookmarks, a table of contents that moved): give it up to two.
        for (
          let extra = 0;
          extra < 2 && result.ok && needsRerun(result.log) && !again.current;
          extra++
        ) {
          setRun({ status: "running", message: "Running once more…" })
          const next = await compileLatex(job)
          if (!next.ok) break
          result = {
            ...next,
            ms: result.ms + next.ms,
            passes: result.passes + next.passes,
          }
        }
        if (result.cancelled) {
          setRun({ status: "idle", message: "" })
          break
        }
        // Shell escape is always off in this compiler; graphicx remarks on
        // it in every document, and there is nothing to do about it.
        const found = parseLog(result.log, now.main.path).filter(
          (d) => !/Shell escape feature is not enabled/.test(d.message)
        )
        if (!result.ok && !found.some((d) => d.severity === "error"))
          found.unshift({
            severity: "error",
            message: result.timedOut
              ? "The compile took too long and was stopped."
              : (result.error ?? "The document could not be compiled."),
          })
        for (const path of missing)
          found.push({
            severity: "warning",
            message: `${path} was left out: it has not arrived yet.`,
          })
        setProblems(found)
        setLog(result.log)
        if (result.ok && result.pdf) {
          setPdf(result.pdf)
          setEngineReady(true)
        } else setShowProblems(true)
        const seconds = (result.ms / 1000).toFixed(1)
        setRun({
          status: result.ok ? "done" : "failed",
          message: result.ok
            ? `Compiled in ${seconds} s${result.passes > 1 ? ` (${result.passes} passes)` : ""}`
            : "Could not compile",
        })
      } while (again.current)
    } finally {
      running.current = false
    }
  }, [])
  // After each pause in typing, and when the document first opens.
  useEffect(() => {
    if (
      format !== "pdf" ||
      !auto ||
      !engineReady ||
      !loaded ||
      covered.current === edits
    )
      return
    const timer = setTimeout(() => void compile(), edits ? 1200 : 0)
    return () => clearTimeout(timer)
  }, [edits, auto, engineReady, loaded, compile, format])
  useEffect(() => {
    const timer = setTimeout(() => setSettled(text), 600)
    return () => clearTimeout(timer)
  }, [text])
  useEffect(() => {
    const element = frame.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) =>
      setNarrow(entry.contentRect.width < 860)
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  // ---- What the editor is told
  const paths = useMemo(() => entries.map((entry) => entry.path), [entries])
  const bibs = useMemo(
    () =>
      sources
        .filter(({ file }) => /\.bib$/i.test(file.name))
        .map(({ file }) => texts[file.id] ?? ""),
    [sources, texts]
  )
  const offered = useMemo(
    () => completions(settled, { bib: bibs, files: paths }),
    [settled, bibs, paths]
  )
  const marks = useMemo(
    () =>
      active
        ? problems
            // Only what points at a line is marked in the text; the rest is
            // in the problems list. An error without one is marked at the top.
            .filter(
              (d) =>
                (d.line !== undefined || d.severity === "error") &&
                (d.file
                  ? logPath(d.file) === active.path
                  : active.file.id === main?.file.id)
            )
            .map(({ severity, message, line, hint }) => ({
              severity,
              message,
              line,
              hint,
            }))
        : [],
    [problems, active, main]
  )
  const byPath = useMemo(
    () =>
      Object.fromEntries(
        sources.map(({ file, path }) => [path, texts[file.id] ?? ""])
      ),
    [sources, texts]
  )
  const headings = useMemo(() => outline(text), [text])
  const here = [...headings].reverse().find((h) => h.line <= cursorLine)
  // Counted over the whole document: files the main one pulls in with
  // \input or \include are read in its place (one level is enough here).
  const counted = useMemo(() => {
    return wordCount(
      mainText.replace(
        /\\(?:input|include|subfile)\s*\{([^}]+)\}/g,
        (whole, name: string) =>
          byPath[name.trim()] ?? byPath[`${name.trim()}.tex`] ?? whole
      )
    )
  }, [mainText, byPath])
  const loadedPackages = useMemo(
    () => new Set(analyze(mainText).packages.map((p) => p.name)),
    [mainText]
  )
  const needs = useMemo(() => analyze(mainText), [mainText])
  const chosenFont = currentFont(mainText)
  const errors = problems.filter((d) => d.severity === "error").length
  const warnings = problems.filter((d) => d.severity === "warning").length

  /** Rewrites the main file (adding a package, setting the font). */
  const edit = (fn: (source: string) => string) => {
    if (!main) return notify("This document has no main .tex file.")
    if (together && !together.editor) return
    try {
      // In the editor it can be undone like anything typed.
      if (active?.file.id === main.file.id && commands.current)
        commands.current.rewrite(fn)
      else {
        const next = fn(mainText)
        if (next !== mainText) write(main.file.id, next)
      }
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not change it.")
    }
  }
  const show = (path: string | undefined, line?: number) => {
    const entry = path
      ? sources.find((e) => e.path === logPath(path))
      : (main ?? active)
    if (!entry) return
    if (entry.file.id !== active?.file.id)
      onOpen({ folder: root, file: entry.file.id })
    if (line) setGoto((prev) => ({ line, request: (prev?.request ?? 0) + 1 }))
    setShowing("source")
  }
  const savePdf = async () => {
    if (!pdf || !main) return
    const name = main.file.name.replace(/\.[^.]+$/, "") + ".pdf"
    const blob = new Blob([pdf.slice()], { type: "application/pdf" })
    const existing = entries.find(
      (e) =>
        e.file.name === name &&
        e.file.folder === main.file.folder &&
        e.file.mime === "application/pdf"
    )
    try {
      // Under a key of its own: what others already have is never rewritten.
      const key = await putBlob(blob)
      if (existing)
        amend((current) => ({
          ...current,
          files: (current.files ?? []).map((f) =>
            f.id === existing.file.id ? { ...f, blob: key, size: blob.size } : f
          ),
        }))
      else {
        change(
          (current) =>
            addFile(current, {
              name,
              mime: "application/pdf",
              size: blob.size,
              blob: key,
              folder: main.file.folder,
            }).workspace
        )
      }
      notify(`${name} saved in Files.`)
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not save the PDF.")
    }
  }
  /** Puts pictures into the text, and into the document when they are not in it. */
  const addPictures = async (
    pictures: { name: string; blob?: string; file?: Blob }[]
  ) => {
    if (readOnly) return
    for (const picture of pictures) {
      try {
        const made = await texPicture(picture)
        const known = latest.current.entries.find(
          (e) => made.blob && e.file.blob === made.blob
        )
        let path = known?.path
        if (!known) {
          const blob = made.blob ?? (await putBlob(made.file!))
          let id = ""
          let after: Workspace | undefined
          const added = change((current) => {
            const next = addFile(current, {
              name: made.name,
              mime: made.mime,
              size: made.size,
              blob,
              folder: root,
              ...(made.width ? { width: made.width, height: made.height } : {}),
            })
            id = next.id
            after = next.workspace
            return next.workspace
          })
          if (!added || !after) return
          path = projectFiles(after, root).find((e) => e.file.id === id)?.path
        }
        commands.current?.insert(
          `\\begin{figure}[h]\n  \\centering\n  \\includegraphics[width=0.8\\linewidth]{${path}}\n  \\caption{${CARET}}\n\\end{figure}\n`
        )
      } catch (error) {
        notify(error instanceof Error ? error.message : "Could not add it.")
      }
    }
    edit((source) => addPackage(source, "graphicx"))
  }
  /** Gives a file another name, and says so wherever the document uses it. */
  const rename = (id: string, name: string) => {
    setRenaming(null)
    const before = entries.find((e) => e.file.id === id)
    if (!before || !name.trim() || name.trim() === before.file.name) return
    let after: Workspace | undefined
    const done = change((current) => (after = renameFile(current, id, name)))
    const path =
      after && projectFiles(after, root).find((e) => e.file.id === id)?.path
    if (!done || !path) return
    for (const { file } of sources) {
      const was = texts[file.id] ?? ""
      const now = renameReferences(was, before.path, path)
      if (now !== was) write(file.id, now)
    }
  }
  const title =
    root === undefined ? "Loose files" : folderPath(w, root) || "Document"
  const matches = search.trim().toLowerCase()
  const packages = PACKAGES.filter(
    (p) =>
      !matches ||
      `${p.name} ${p.summary} ${p.category}`.toLowerCase().includes(matches)
  )

  const railTab = (name: Rail, label: string, icon: IconName) => (
    <button
      role="tab"
      aria-selected={rail === name}
      aria-label={label}
      title={label}
      onClick={() => setRail(rail === name ? null : name)}
    >
      <Icon name={icon} size={16} />
    </button>
  )
  let panel: ReactNode = null
  if (rail === "files")
    panel = (
      <>
        <ul className={styles.files}>
          {entries.map(({ file, path }) => {
            const editable = isTexSource(file.name)
            return (
              <li
                key={file.id}
                data-active={file.id === active?.file.id ? "" : undefined}
              >
                {renaming === file.id ? (
                  <input
                    autoFocus
                    className={styles.rename}
                    defaultValue={file.name}
                    aria-label={`Rename ${path}`}
                    onFocus={(e) =>
                      e.currentTarget.setSelectionRange(
                        0,
                        file.name.replace(/\.[^.]+$/, "").length
                      )
                    }
                    onBlur={(e) => rename(file.id, e.currentTarget.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") e.currentTarget.blur()
                      if (e.key !== "Escape") return
                      e.currentTarget.value = file.name
                      e.currentTarget.blur()
                    }}
                  />
                ) : (
                  <button
                    className={styles.fileName}
                    title={path}
                    onDoubleClick={() => setRenaming(file.id)}
                    onClick={() =>
                      editable
                        ? onOpen({ folder: root, file: file.id })
                        : onAnnotate(file.id)
                    }
                  >
                    <Icon
                      name={
                        fileKind(file.mime, file.name) === "image"
                          ? "image"
                          : "document"
                      }
                      size={14}
                    />
                    <span>{path}</span>
                    {absent.has(file.id) && (
                      <small title="Whoever added it needs to open the workspace once">
                        not here yet
                      </small>
                    )}
                  </button>
                )}
                <Menu
                  label={`${path} options`}
                  className={styles.remove}
                  items={[
                    {
                      label: "Rename",
                      icon: "rename",
                      onSelect: () => setRenaming(file.id),
                    },
                    ...(fileKind(file.mime, file.name) === "image"
                      ? [
                          {
                            label: "Insert",
                            icon: "image" as const,
                            onSelect: () =>
                              void addPictures([
                                { name: file.name, blob: file.blob },
                              ]),
                          },
                        ]
                      : []),
                    {
                      label: "Delete",
                      icon: "delete",
                      danger: true,
                      onSelect: () =>
                        void change(
                          (current) => deleteFile(current, file.id),
                          `${path} deleted.`
                        ),
                    },
                  ]}
                >
                  <Icon name="more" size={14} />
                </Menu>
              </li>
            )
          })}
        </ul>
        <form
          className={styles.row}
          onSubmit={(e) => {
            e.preventDefault()
            const form = e.currentTarget
            const path = String(new FormData(form).get("path") ?? "").trim()
            if (!path) return
            void createProjectFile(
              change,
              root,
              /\.[a-z0-9]+$/i.test(path) ? path : `${path}.tex`
            ).then((id) => {
              if (!id) return
              form.reset()
              onOpen({ folder: root, file: id })
            })
          }}
        >
          <input
            name="path"
            aria-label="New file path"
            autoComplete="off"
            placeholder="New file"
          />
        </form>
        <label className={styles.upload}>
          <Icon name="upload" size={14} /> Upload
          <input
            type="file"
            multiple
            onChange={(e) => {
              const picked = [...(e.target.files ?? [])]
              if (picked.length) void onImport(picked, { folder: root })
              e.target.value = ""
            }}
          />
        </label>
      </>
    )
  if (rail === "outline")
    panel = headings.length ? (
      <ul className={styles.outline}>
        {headings.map((heading) => (
          <li key={`${heading.line}-${heading.title}`}>
            <button
              data-active={heading === here ? "" : undefined}
              style={{ paddingLeft: 8 + Math.max(0, heading.level - 2) * 12 }}
              onClick={() => show(active?.path, heading.line)}
              title={`Line ${heading.line}`}
            >
              {heading.title || `(${heading.kind})`}
            </button>
          </li>
        ))}
      </ul>
    ) : (
      <p className={styles.hint}>No headings yet</p>
    )
  if (rail === "packages")
    panel = (
      <>
        <input
          aria-label="Search packages"
          placeholder="Search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <ul className={styles.packages}>
          {packages.map((p) => (
            <li key={p.name}>
              <code title={p.summary}>{p.name}</code>
              <button
                disabled={loadedPackages.has(p.name)}
                onClick={() => edit((source) => addPackage(source, p.name))}
              >
                {loadedPackages.has(p.name) ? "In use" : "Add"}
              </button>
            </li>
          ))}
        </ul>
      </>
    )
  if (rail === "fonts")
    panel = (
      <>
        <button
          className={styles.font}
          aria-pressed={!chosenFont}
          onClick={() => edit((source) => setFont(source, "default"))}
        >
          <strong>Default</strong>
        </button>
        {FONT_KINDS.map(([kind, label]) => {
          // XeLaTeX fonts are left out: this compiler has only pdfLaTeX.
          const fonts = FONTS.filter(
            (f) => f.kind === kind && f.engine !== "xelatex"
          )
          if (!fonts.length) return null
          return (
            <div key={kind}>
              <p className={styles.caption}>{label}</p>
              {fonts.map((font) => (
                <button
                  key={font.id}
                  className={styles.font}
                  title={font.description}
                  aria-pressed={chosenFont === font.id}
                  onClick={() => edit((source) => setFont(source, font.id))}
                >
                  <strong>{font.name}</strong>
                </button>
              ))}
            </div>
          )
        })}
      </>
    )

  const source = (
    <div className={styles.source} data-live={`tex:${active?.file.id ?? ""}`}>
      {active && !readOnly && (
        <div className={styles.tools} role="toolbar" aria-label="Insert">
          <Menu
            label="Insert"
            align="start"
            items={INSERTS.map(([label, icon, text]) => ({
              label,
              icon,
              onSelect: () => commands.current?.insert(text),
            }))}
          >
            <Icon name="plus" size={15} /> Insert
          </Menu>
          <button onClick={() => setPicking(true)}>
            <Icon name="image" size={15} /> Image
          </button>
        </div>
      )}
      {active ? (
        <LatexSource
          value={text}
          onChange={(value) => write(active.file.id, value)}
          fileKey={active.file.id}
          completions={offered}
          diagnostics={marks}
          onCompile={() => void compile()}
          goto={goto}
          onCursorLine={setCursorLine}
          readOnly={readOnly}
          shared={typing}
          commands={commands}
          onFiles={(files) => {
            const pictures = files.filter((f) =>
              ["image", "pdf"].includes(fileKind(f.type, f.name))
            )
            void addPictures(
              pictures.map((file) => ({ name: file.name, file }))
            )
          }}
          ariaLabel={`LaTeX source of ${active.path}`}
        />
      ) : (
        <div className={styles.placeholder}>No text file yet</div>
      )}
      {showProblems && (
        <div className={styles.problems} role="region" aria-label="Problems">
          <div className={styles.problemsHead}>
            <strong>
              {problems.length
                ? `${errors} error${errors === 1 ? "" : "s"}, ${warnings} warning${warnings === 1 ? "" : "s"}`
                : "No problems"}
            </strong>
            <button
              aria-pressed={showLog}
              disabled={!log}
              onClick={() => setShowLog(!showLog)}
            >
              Log
            </button>
            <button
              className={styles.remove}
              aria-label="Close problems"
              onClick={() => setShowProblems(false)}
            >
              <Icon name="close" size={14} />
            </button>
          </div>
          {showLog ? (
            <pre className={styles.log}>{log}</pre>
          ) : (
            <ul>
              {problems.map((problem, i) => (
                <li key={i} data-severity={problem.severity}>
                  <button onClick={() => show(problem.file, problem.line)}>
                    <b>{problem.severity}</b>
                    <span>
                      {problem.message}
                      {problem.hint && <em>{problem.hint}</em>}
                    </span>
                    <small>
                      {problem.file ? logPath(problem.file) : ""}
                      {problem.line ? `:${problem.line}` : ""}
                    </small>
                  </button>
                </li>
              ))}
              {!problems.length && (
                <li className={styles.hint}>
                  {run.status === "done" ? "All good" : "Not compiled yet"}
                </li>
              )}
            </ul>
          )}
        </div>
      )}
    </div>
  )
  const preview = (
    <div className={styles.preview}>
      {format !== "pdf" ? (
        <TexPreview
          files={byPath}
          main={main?.path ?? active?.path ?? ""}
          entries={entries}
          plain={format === "text"}
        />
      ) : (
        <PdfView
          data={pdf}
          busy={run.status === "running"}
          name={
            (main?.file.name ?? "document.tex").replace(/\.[^.]+$/, "") + ".pdf"
          }
          empty={
            <div className={styles.placeholder}>
              {run.status === "running" ? (
                <>
                  Compiling…<span>{run.message}</span>
                </>
              ) : run.status === "failed" ? (
                <>
                  Could not compile
                  <button onClick={() => setShowProblems(true)}>
                    Show problems
                  </button>
                </>
              ) : (
                <>
                  <button
                    className={styles.primary}
                    disabled={!loaded}
                    onClick={() => void compile()}
                  >
                    Compile
                  </button>
                  {!engineReady && <span>50 MB download, once</span>}
                </>
              )}
            </div>
          }
        />
      )}
    </div>
  )

  return (
    <section className={styles.latex} ref={frame}>
      <header className={styles.head}>
        <button
          className={styles.icon}
          aria-label="All documents"
          title="All documents"
          onClick={() => onOpen(null)}
        >
          <Icon name="back" size={16} />
        </button>
        <div className={styles.name}>
          <strong title={title}>{title}</strong>
        </div>
        <span
          className={styles.status}
          data-status={run.status}
          role="status"
          title={run.message}
        >
          {run.message}
        </span>
        {narrow && (
          <span className={styles.switch} role="tablist" aria-label="Show">
            <button
              role="tab"
              aria-selected={showing === "source"}
              onClick={() => setShowing("source")}
            >
              Source
            </button>
            <button
              role="tab"
              aria-selected={showing === "preview"}
              onClick={() => setShowing("preview")}
            >
              Preview
            </button>
          </span>
        )}
        <select
          aria-label="View as"
          value={format}
          onChange={(e) => chooseFormat(e.target.value as Format)}
        >
          {Object.entries(FORMATS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        {run.status === "running" ? (
          <button onClick={cancelCompile}>Stop</button>
        ) : (
          <button
            className={format === "pdf" ? styles.primary : undefined}
            disabled={!loaded}
            onClick={() => {
              chooseFormat("pdf")
              void compile()
            }}
            data-primary=""
            title="Compile the PDF (Ctrl+Enter)"
          >
            Compile
          </button>
        )}
        <Menu
          label="Document options"
          className={styles.icon}
          items={[
            {
              label: "Compile while typing",
              icon: "play",
              checked: auto,
              onSelect: () => {
                setAuto(!auto)
                try {
                  localStorage.setItem(AUTO, auto ? "0" : "1")
                } catch {
                  // It still holds until the page is closed.
                }
              },
            },
            {
              label: "Save PDF to Files",
              icon: "document",
              disabled: !pdf,
              onSelect: () => void savePdf(),
            },
            {
              label: "Download source",
              icon: "download",
              disabled: !active,
              onSelect: () => active && download(active.file.name, text),
            },
          ]}
        >
          <Icon name="more" size={16} />
        </Menu>
      </header>
      {format === "pdf" && needs.engine && needs.engine !== "pdflatex" && (
        <p className={styles.notice} role="alert">
          {needs.engine === "xelatex" ? "XeLaTeX" : "LuaLaTeX"} documents cannot
          be compiled here. Choose a font under Fonts instead of fontspec.
        </p>
      )}
      {format === "pdf" && needs.bibTool === "biber" && (
        <p className={styles.notice} role="alert">
          Use \usepackage[backend=bibtex]{"{"}biblatex{"}"}: Biber is not
          available here.
        </p>
      )}
      <div className={styles.body}>
        <aside className={styles.rail} data-open={rail ? "" : undefined}>
          <div
            className={styles.tabs}
            role="tablist"
            aria-label="Document tools"
          >
            {railTab("files", "Files", "document")}
            {railTab("outline", "Outline", "lines")}
            {railTab("packages", "Packages", "cube")}
            {railTab("fonts", "Fonts", "text")}
          </div>
          {rail && <div className={styles.panel}>{panel}</div>}
        </aside>
        <div className={styles.split}>
          {(!narrow || showing === "source") && (
            <div
              className={styles.half}
              style={narrow ? undefined : { flexGrow: ratio }}
            >
              {source}
            </div>
          )}
          {!narrow && (
            <Divider
              direction="row"
              ratio={ratio}
              onChange={(next) => setRatio(Math.min(0.8, Math.max(0.2, next)))}
              label="Resize source and preview"
            />
          )}
          {(!narrow || showing === "preview") && (
            <div
              className={styles.half}
              style={narrow ? undefined : { flexGrow: 1 - ratio }}
            >
              {preview}
            </div>
          )}
        </div>
      </div>
      <footer className={styles.foot}>
        {problems.length > 0 && (
          <button
            aria-pressed={showProblems}
            data-errors={errors ? "" : undefined}
            onClick={() => setShowProblems(!showProblems)}
          >
            {errors
              ? `${errors} error${errors === 1 ? "" : "s"}`
              : `${warnings} warning${warnings === 1 ? "" : "s"}`}
          </button>
        )}
        <span>{counted.words} words</span>
      </footer>
      {picking && (
        <ImagePicker
          files={w.files ?? []}
          onClose={() => setPicking(false)}
          onPick={(pictures) => {
            setPicking(false)
            void addPictures(pictures)
          }}
        />
      )}
    </section>
  )
}
