// Playtest recordings become work: a comment at a moment of a video turns into
// a ticket that shows the frame and can jump back to it. Pure, so it runs
// under `node --test`.
import { addTask, updateTask, type Workspace } from "./alpha.ts"
import { clock } from "./annotations.ts"
import { addFile, ensureTicketFolder, fileKind, tieFile } from "./files.ts"

export type Still = {
  blob: string
  mime: string
  size: number
  width: number
  height: number
}

/** A ticket for what was seen at a moment of a recording. */
export function ticketFromMoment(
  w: Workspace,
  moment: { fileId: string; at: number; text: string; still?: Still | null }
): { workspace: Workspace; id: string } {
  const file = (w.files ?? []).find((f) => f.id === moment.fileId)
  if (!file) throw new Error("File not found.")
  const when = clock(moment.at)
  const said = moment.text.trim()
  const line = said.split("\n")[0]
  const added = addTask(
    w,
    line.length > 120
      ? `${line.slice(0, 119)}…`
      : line || `${file.name} at ${when}`
  )
  const { id } = added.tasks.at(-1)!
  let next = updateTask(added, id, {
    comments: [
      `Seen in ${file.name} at ${when}.${said !== line || line.length > 120 ? `\n${said}` : ""}`,
    ],
    // Only the video player can be sent to a moment.
    ...(fileKind(file.mime, file.name) === "video"
      ? { moment: { fileId: file.id, at: moment.at } }
      : {}),
  })
  next = tieFile(next, file.id, id)
  if (moment.still) {
    const folder = ensureTicketFolder(next, id)
    next = addFile(folder.workspace, {
      ...moment.still,
      name: `${file.name.replace(/\.[^.]+$/, "")} ${when.replace(/:/g, "-")}.webp`,
      folder: folder.id,
    }).workspace
  }
  return { workspace: next, id }
}
