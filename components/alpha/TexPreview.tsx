"use client"

// A document as it reads, straight from its source: no TeX engine to download
// and nothing to wait for. lib/tex-html.ts does the reading, KaTeX the maths.
import { useDeferredValue, useEffect, useMemo, useState } from "react"
import "katex/dist/katex.min.css"
import { blobUrl, useFilesVersion } from "@/lib/file-store"
import { fileKind, type FileEntry } from "@/lib/files"
import { escapeHtml, texToHtml } from "@/lib/tex-html"
import styles from "./tex-preview.module.css"

type Katex = (typeof import("katex"))["default"]
type Entry = { file: FileEntry; path: string }

/** Addresses of the document's pictures, by path. */
function usePictures(entries: Entry[]) {
  const [urls, setUrls] = useState<Record<string, string>>({})
  const arrived = useFilesVersion()
  useEffect(() => {
    let current = true
    const pictures = entries.filter(
      ({ file }) => fileKind(file.mime, file.name) === "image"
    )
    void Promise.all(
      pictures.map(async ({ file, path }) => [path, await blobUrl(file.blob)])
    ).then((found) => {
      if (current)
        setUrls(Object.fromEntries(found.filter(([, url]) => url)))
    })
    return () => {
      current = false
    }
  }, [entries, arrived])
  return urls
}

/** The picture a path in the source means: the ending may be left out. */
function findPicture(urls: Record<string, string>, path: string) {
  const clean = path.replace(/^\.\//, "")
  if (urls[clean]) return urls[clean]
  const match = Object.keys(urls).find((known) => {
    const bare = known.replace(/\.[^./]+$/, "")
    return (
      bare === clean || known.endsWith(`/${clean}`) || bare.endsWith(`/${clean}`)
    )
  })
  return match ? urls[match] : null
}

export default function TexPreview({
  files,
  main,
  entries,
  plain = false,
}: {
  /** The document's texts by path. */
  files: Record<string, string>
  main: string
  entries: Entry[]
  /** Only the words. */
  plain?: boolean
}) {
  const urls = usePictures(entries)
  const [katex, setKatex] = useState<Katex | null>(null)
  useEffect(() => {
    let current = true
    void import("katex").then((loaded) => {
      if (current) setKatex(() => loaded.default)
    })
    return () => {
      current = false
    }
  }, [])
  // Typing must not wait for the page to be laid out.
  const texts = useDeferredValue(files)
  const html = useMemo(() => {
    try {
      return texToHtml({
        files: texts,
        main,
        image: (path) => (plain ? null : findPicture(urls, path)),
        math: (tex, display, macros) => {
          if (plain || !katex) return `<code>${escapeHtml(tex.trim())}</code>`
          return katex.renderToString(tex, {
            displayMode: display,
            throwOnError: false,
            strict: "ignore",
            trust: false,
            maxExpand: 500,
            macros: { ...macros },
          })
        },
      })
    } catch {
      // Half-typed source can be anything.
      return null
    }
  }, [texts, main, urls, katex, plain])
  const words = useMemo(() => {
    if (!plain || !html) return ""
    const page = new DOMParser().parseFromString(
      html.replace(/<br>|<\/(p|h\d|li|dt|dd|tr|pre|figcaption|div)>/g, "$&\n"),
      "text/html"
    )
    return (page.body.textContent ?? "").replace(/\n{3,}/g, "\n\n").trim()
  }, [plain, html])

  if (html === null)
    return <div className={styles.sheet}>{files[main]}</div>
  if (plain)
    return (
      <div className={styles.scroll} data-live="tex-preview">
        <pre className={styles.words}>{words}</pre>
      </div>
    )
  return (
    <div className={styles.scroll} data-live="tex-preview">
      <article
        className={styles.sheet}
        // Everything from the source is escaped by texToHtml.
        dangerouslySetInnerHTML={{ __html: html }}
        onClick={(e) => {
          // Links inside the document move this page, not the browser's address.
          const link = (e.target as HTMLElement).closest("a")
          const to = link?.getAttribute("href")
          if (!to?.startsWith("#")) return
          e.preventDefault()
          e.currentTarget
            .querySelector(`[id="${CSS.escape(to.slice(1))}"]`)
            ?.scrollIntoView({ behavior: "smooth", block: "start" })
        }}
      />
    </div>
  )
}
