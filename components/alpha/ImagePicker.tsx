"use client"

// Choosing pictures for a LaTeX document: the ones already in Files, or new
// ones from this computer.
import { useEffect, useRef } from "react"
import { getBlob, mediaSize } from "@/lib/file-store"
import { fileKind, type FileEntry } from "@/lib/files"
import Icon from "./Icon"
import { FileThumb } from "./Shapes"
import shell from "./workspace.module.css"
import styles from "./image-picker.module.css"

/** A picture in Files (`blob`), or one that is not there yet (`file`). */
export type Picture = { name: string; blob?: string; file?: Blob }

/**
 * A picture as TeX can take it: PNG, JPEG and PDF stay as they are, anything
 * else becomes a PNG.
 */
export async function texPicture({ name, blob, file }: Picture) {
  // A path in the source must not need escaping.
  const clean = (ending: string) =>
    (name
      .replace(/\.[^.]+$/, "")
      .normalize("NFKD")
      .replace(/[^A-Za-z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "") || "image") + ending
  const contents = file ?? (blob ? await getBlob(blob) : undefined)
  if (!contents) throw new Error(`${name} has not arrived yet.`)
  const ending = /\.(png|jpe?g|pdf)$/i.exec(name)?.[0].toLowerCase()
  const size = await mediaSize(contents, "image")
  if (ending)
    return {
      name: clean(ending),
      mime: contents.type || (ending === ".pdf" ? "application/pdf" : "image/png"),
      size: contents.size,
      blob,
      file: contents,
      ...size,
    }
  const url = URL.createObjectURL(contents)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    // A drawing without a size of its own gets a sharp one.
    const width = image.naturalWidth || 1600
    const height = image.naturalHeight || 1200
    const scale = /svg/.test(contents.type) ? Math.max(1, 1600 / width) : 1
    const canvas = document.createElement("canvas")
    canvas.width = Math.round(width * scale)
    canvas.height = Math.round(height * scale)
    canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height)
    const png = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/png")
    )
    if (!png) throw new Error()
    return {
      name: clean(".png"),
      mime: "image/png",
      size: png.size,
      blob: undefined,
      file: png,
      width: canvas.width,
      height: canvas.height,
    }
  } catch {
    throw new Error(`${name} could not be read as a picture.`)
  } finally {
    URL.revokeObjectURL(url)
  }
}

export default function ImagePicker({
  files,
  onPick,
  onClose,
}: {
  files: FileEntry[]
  onPick: (pictures: Picture[]) => void
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  // The same picture used in two places is offered once.
  const pictures = [
    ...new Map(
      files
        .filter((f) => fileKind(f.mime, f.name) === "image")
        .map((f) => [f.blob, f])
    ).values(),
  ]
  return (
    <dialog
      ref={dialog}
      className={`${shell.dialog} ${styles.dialog}`}
      aria-label="Insert image"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className={styles.grid}>
        <label className={styles.upload}>
          <Icon name="upload" size={22} />
          Upload
          <input
            type="file"
            multiple
            accept="image/*,.pdf"
            aria-label="Upload image"
            onChange={(e) => {
              const picked = [...(e.target.files ?? [])]
              if (picked.length)
                onPick(picked.map((file) => ({ name: file.name, file })))
            }}
          />
        </label>
        {pictures.map((file) => (
          <button
            key={file.id}
            title={file.name}
            aria-label={`Insert ${file.name}`}
            onClick={() => onPick([{ name: file.name, blob: file.blob }])}
          >
            <FileThumb file={file} className={styles.thumb} />
            <span>{file.name}</span>
          </button>
        ))}
      </div>
    </dialog>
  )
}
