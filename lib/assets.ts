// Game assets: what a file is to a game (a model, a sprite sheet, a texture,
// a sound) and what the Assets view works out about it. The settings live on
// the file itself (`FileEntry.asset`), so they follow it everywhere. Pure, so
// it runs under `node --test`.
import type { Workspace } from "./alpha.ts"
import { fileKind, folderFiles, folderName, type FileEntry } from "./files.ts"

export type AssetType = "model" | "sprite" | "texture" | "sound"
export const ASSET_TYPES: AssetType[] = ["model", "sprite", "texture", "sound"]
export type Vec3 = [number, number, number]

export type ClipLoop = "loop" | "pingpong" | "once"
/** A named animation: a run of frames on a sprite sheet. */
export type SpriteClip = {
  id: string
  name: string
  /** First and last frame, counted from 0. `to` before `from` plays backwards. */
  from: number
  to: number
  fps: number
  loop: ClipLoop
}
/** How a picture is cut into frames, in pixels. */
export type SpriteSheet = {
  frameWidth: number
  frameHeight: number
  /** Empty pixels around the whole sheet. */
  margin?: number
  /** Empty pixels between frames. */
  spacing?: number
  clips?: SpriteClip[]
}
/** A comment pinned to a spot on a model's surface, in the model's own space. */
export type ModelPoint = { id: string; at: Vec3; text: string }
/** What opening a model found in it. */
export type ModelFacts = {
  triangles: number
  vertices: number
  materials: number
  /** Width, height and depth in the model's units. */
  size: Vec3
  animations: string[]
}
export type AssetInfo = {
  /** What an image is used as, when its name does not give it away. */
  role?: "sprite" | "texture"
  sprite?: SpriteSheet
  /** The part of a sound that repeats, in seconds. */
  loop?: { start: number; end: number }
  points?: ModelPoint[]
  model?: ModelFacts
}

/** Several sounds a game picks from at random, so a repeat never sounds the same. */
export type SoundGroup = {
  id: string
  name: string
  fileIds: string[]
  /** Random pitch shift, up to this many semitones either way. */
  pitch: number
  /** Random drop in volume, up to this many decibels. */
  volume: number
}

const newId = () => crypto.randomUUID()
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

// ---- What kind of asset a file is ------------------------------------------

const SPRITE_WORDS =
  /^(sprites?|spritesheets?|sheets?|atlas(es)?|tilesets?|tilemaps?|tiles?|anims?|animations?|idle|walk|run|jump|attack|icons?)$/
const TEXTURE_WORDS =
  /^(textures?|tex|materials?|albedo|diffuse|basecolou?r|colou?r|normals?|nrm|nor|roughness|rough|metallic|metalness|metal|ao|occlusion|orm|arm|height|displacement|bump|emissive|emission|mask|trim|seamless|tileable)$/

/** "StoneWall_Normal-2k.png" → stone, wall, normal, 2k, png. */
const words = (name: string) =>
  name
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)

function roleFrom(name: string): "sprite" | "texture" | undefined {
  const found = words(name)
  if (found.some((word) => SPRITE_WORDS.test(word))) return "sprite"
  if (found.some((word) => TEXTURE_WORDS.test(word))) return "texture"
}

/** A frame size in a name, "hero_32x48.png", when the picture holds several. */
function frameInName(name: string, width: number, height: number) {
  const size = /(\d{1,4})\s*[x×]\s*(\d{1,4})/i.exec(name)
  const [w, h] = [Number(size?.[1]), Number(size?.[2])]
  if (
    w &&
    h &&
    width % w === 0 &&
    height % h === 0 &&
    (w < width || h < height)
  )
    return { w, h }
}

/**
 * What a file is to a game, or undefined when it is not an asset (a PDF) or an
 * image nobody has said is a sprite or a texture. The file's own name counts
 * first, then the folders around it from the inside out.
 */
export function assetType(
  w: Pick<Workspace, "folders" | "tasks">,
  file: FileEntry
): AssetType | undefined {
  const kind = fileKind(file.mime, file.name)
  if (kind === "model") return "model"
  if (kind === "audio") return "sound"
  if (kind !== "image") return
  if (file.asset?.role) return file.asset.role
  const own = roleFrom(file.name)
  if (own) return own
  if (frameInName(file.name, file.width ?? 0, file.height ?? 0)) return "sprite"
  const seen = new Set<string>()
  let folder = (w.folders ?? []).find((f) => f.id === file.folder)
  while (folder && !seen.has(folder.id)) {
    seen.add(folder.id)
    const role = roleFrom(folderName(w, folder))
    if (role) return role
    folder = (w.folders ?? []).find((f) => f.id === folder!.parent)
  }
}

/** Every file the Assets view can open: models, images and sounds. */
export const assetFiles = (w: Pick<Workspace, "files">) =>
  (w.files ?? []).filter((file) =>
    ["model", "image", "audio"].includes(fileKind(file.mime, file.name))
  )

/** Changes what is known about a file as an asset. `undefined` clears a field. */
export function updateAsset(
  w: Workspace,
  fileId: string,
  patch: Partial<AssetInfo>
): Workspace {
  const file = (w.files ?? []).find((f) => f.id === fileId)
  if (!file) throw new Error("File not found.")
  const asset = Object.fromEntries(
    Object.entries({ ...file.asset, ...patch }).filter(
      ([, value]) => value !== undefined
    )
  ) as AssetInfo
  return {
    ...w,
    files: (w.files ?? []).map((f) => (f.id === fileId ? { ...f, asset } : f)),
  }
}

// ---- Sprite sheets ---------------------------------------------------------

export type Frame = { x: number; y: number; width: number; height: number }
const MAX_FRAMES = 4096

/**
 * The smallest grid whose lines cut through no drawing and leaves most frames
 * with something in them; undefined for a picture without gaps.
 */
function gridFromPixels(
  rgba: ArrayLike<number>,
  width: number,
  height: number
) {
  const filled = (x: number, y: number) => rgba[(y * width + x) * 4 + 3] > 16
  const sizes = (
    length: number,
    across: number,
    at: (cut: number, i: number) => boolean
  ) =>
    [8, 12, 16, 20, 24, 32, 40, 48, 64, 80, 96, 128, 160, 192, 256, 512].filter(
      (size) => {
        if (size >= length || length % size) return false
        for (let cut = size; cut < length; cut += size)
          for (let i = 0; i < across; i++) if (at(cut, i)) return false
        return true
      }
    )
  const widths = [
    ...sizes(width, height, (x, y) => filled(x - 1, y) && filled(x, y)),
    width,
  ]
  const heights = [
    ...sizes(height, width, (y, x) => filled(x, y - 1) && filled(x, y)),
    height,
  ]
  const used = (w: number, h: number) => {
    const cells = new Set<number>()
    const columns = width / w
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++)
        if (filled(x, y))
          cells.add(Math.floor(y / h) * columns + Math.floor(x / w))
    return cells.size
  }
  const grids = widths
    .flatMap((w) => heights.map((h) => ({ w, h })))
    .filter(({ w, h }) => w < width || h < height)
    // Square frames are the usual ones.
    .sort(
      (a, b) =>
        Number(a.w !== a.h) - Number(b.w !== b.h) || a.w * a.h - b.w * b.h
    )
  return grids.find(({ w, h }) => {
    const count = used(w, h)
    return count > 1 && count >= (width / w) * (height / h) * 0.6
  })
}

/**
 * A first guess at the frames: a size in the name ("hero_32x48.png"), the gaps
 * between the drawings when its pixels are given, a strip of squares, or the
 * whole picture as one frame.
 */
export function guessSheet(
  name: string,
  width: number,
  height: number,
  rgba?: ArrayLike<number>
): SpriteSheet {
  const named = frameInName(name, width, height)
  if (named) return { frameWidth: named.w, frameHeight: named.h }
  const grid = rgba && gridFromPixels(rgba, width, height)
  if (grid) return { frameWidth: grid.w, frameHeight: grid.h }
  if (width > height && height && width % height === 0)
    return { frameWidth: height, frameHeight: height }
  if (height > width && width && height % width === 0)
    return { frameWidth: width, frameHeight: width }
  return { frameWidth: width, frameHeight: height }
}

/** Every whole frame on the sheet, row by row. */
export function sheetFrames(
  sheet: SpriteSheet,
  width: number,
  height: number
): Frame[] {
  const w = Math.floor(sheet.frameWidth)
  const h = Math.floor(sheet.frameHeight)
  const margin = Math.max(0, Math.floor(sheet.margin ?? 0))
  const spacing = Math.max(0, Math.floor(sheet.spacing ?? 0))
  const frames: Frame[] = []
  if (!(w > 0 && h > 0)) return frames
  for (let y = margin; y + h <= height - margin; y += h + spacing)
    for (let x = margin; x + w <= width - margin; x += w + spacing) {
      frames.push({ x, y, width: w, height: h })
      if (frames.length >= MAX_FRAMES) return frames
    }
  return frames
}

/** The frame numbers a clip shows, in order, for one pass. */
export function clipFrames(
  clip: Pick<SpriteClip, "from" | "to" | "loop">
): number[] {
  const step = clip.to < clip.from ? -1 : 1
  const run = Array.from(
    { length: Math.abs(clip.to - clip.from) + 1 },
    (_, i) => clip.from + i * step
  )
  // There and back, without showing either end twice.
  return clip.loop === "pingpong"
    ? [...run, ...run.slice(1, -1).reverse()]
    : run
}

/** The frame a clip shows after playing for this long. */
export function clipFrameAt(
  clip: Omit<SpriteClip, "id" | "name">,
  seconds: number
) {
  const frames = clipFrames(clip)
  const step = Math.floor(Math.max(0, seconds) * Math.max(0, clip.fps) + 1e-6)
  return clip.loop === "once"
    ? frames[Math.min(step, frames.length - 1)]
    : frames[step % frames.length]
}

/**
 * The sheet as the JSON Aseprite exports (array form), which Unity, Godot,
 * Phaser and others have importers for.
 */
export function spriteJson(
  name: string,
  sheet: SpriteSheet,
  width: number,
  height: number
) {
  const base = name.replace(/\.[^.]+$/, "")
  const clips = sheet.clips ?? []
  const rate = (index: number) =>
    clips.find(
      (c) => index >= Math.min(c.from, c.to) && index <= Math.max(c.from, c.to)
    )?.fps || 12
  return JSON.stringify(
    {
      frames: sheetFrames(sheet, width, height).map((f, i) => ({
        filename: `${base} ${i}`,
        frame: { x: f.x, y: f.y, w: f.width, h: f.height },
        rotated: false,
        trimmed: false,
        spriteSourceSize: { x: 0, y: 0, w: f.width, h: f.height },
        sourceSize: { w: f.width, h: f.height },
        duration: Math.round(1000 / rate(i)),
      })),
      meta: {
        app: "iterations",
        version: "1.0",
        image: name,
        format: "RGBA8888",
        size: { w: width, h: height },
        scale: "1",
        frameTags: clips.map((c) => ({
          name: c.name,
          from: Math.min(c.from, c.to),
          to: Math.max(c.from, c.to),
          direction:
            c.loop === "pingpong"
              ? "pingpong"
              : c.to < c.from
                ? "reverse"
                : "forward",
          ...(c.loop === "once" ? { repeat: "1" } : {}),
        })),
      },
    },
    null,
    2
  )
}

// ---- Textures --------------------------------------------------------------

const powerOfTwo = (n: number) => n > 0 && (n & (n - 1)) === 0

/** What an engine will think of a texture this size. */
export function textureReport(width: number, height: number) {
  const warnings: string[] = []
  if (!powerOfTwo(width) || !powerOfTwo(height))
    warnings.push(
      "Not a power of two. Some engines rescale it or leave out its mipmaps."
    )
  if (width % 4 || height % 4)
    warnings.push(
      "Its sides are not multiples of 4, so it cannot be block-compressed (BC, ASTC 4×4)."
    )
  if (Math.max(width, height) > 4096)
    warnings.push(
      "Larger than 4096 px. Many phones and consoles will not load it."
    )
  // A full mip chain adds about a third.
  const withMips = (width * height * 4) / 3
  return {
    warnings,
    /** Bytes in video memory: 4 bytes a pixel raw, 1 as BC7. */
    raw: Math.round(withMips * 4),
    compressed: Math.round(withMips),
  }
}

// ---- Sounds ----------------------------------------------------------------

const decibels = (value: number) =>
  value > 0 ? Math.max(-96, 20 * Math.log10(value)) : -96

/** How loud a recording is, and how much silence it starts and ends with. */
export function soundStats(channels: Float32Array[], sampleRate: number) {
  const length = channels[0]?.length ?? 0
  let peak = 0
  let sum = 0
  let clipped = 0
  let first = length
  let last = -1
  for (const samples of channels)
    for (let i = 0; i < length; i++) {
      const level = Math.abs(samples[i])
      if (level > peak) peak = level
      if (level >= 0.999) clipped++
      sum += level * level
      // About -60 dB: quieter than anyone will hear in a game.
      if (level > 0.001) {
        if (i < first) first = i
        if (i > last) last = i
      }
    }
  const silent = last < 0
  return {
    peak: decibels(peak),
    rms: decibels(Math.sqrt(sum / Math.max(1, length * channels.length))),
    clipped,
    leading: silent ? length / sampleRate : first / sampleRate,
    trailing: silent ? 0 : (length - 1 - last) / sampleRate,
  }
}

/** How far the wave jumps where a loop goes round, 0 to 2. Over about 0.05 clicks. */
export function loopJump(samples: Float32Array, start: number, end: number) {
  const at = (i: number) =>
    samples[Math.max(0, Math.min(samples.length - 1, i))] ?? 0
  return Math.abs(at(end - 1) - at(start))
}

/** The nearest sample where the wave rises through zero, so a cut there is silent. */
export function zeroCrossing(
  samples: Float32Array,
  index: number,
  reach = 2000
) {
  const crosses = (i: number) =>
    i > 0 && i < samples.length && samples[i - 1] <= 0 && samples[i] >= 0
  for (let offset = 0; offset <= reach; offset++) {
    if (crosses(index - offset)) return index - offset
    if (crosses(index + offset)) return index + offset
  }
  return index
}

// ---- Sound groups ----------------------------------------------------------

const audioIds = (w: Pick<Workspace, "files">, ids: string[]) => {
  const sounds = new Set(
    (w.files ?? [])
      .filter((f) => fileKind(f.mime, f.name) === "audio")
      .map((f) => f.id)
  )
  return [...new Set(ids)].filter((id) => sounds.has(id))
}

export function addSoundGroup(
  w: Workspace,
  name: string,
  fileIds: string[] = []
): { workspace: Workspace; id: string } {
  const value = name.trim()
  if (!value) throw new Error("A sound group needs a name.")
  if ((w.sounds ?? []).some((g) => same(g.name, value)))
    throw new Error("A sound group with that name already exists.")
  const group: SoundGroup = {
    id: newId(),
    name: value,
    fileIds: audioIds(w, fileIds),
    pitch: 1,
    volume: 2,
  }
  return {
    id: group.id,
    workspace: { ...w, sounds: [...(w.sounds ?? []), group] },
  }
}

/** A group named after a folder, holding the sounds in it. */
export function soundGroupFromFolder(w: Workspace, folderId: string) {
  const folder = (w.folders ?? []).find((f) => f.id === folderId)
  if (!folder) throw new Error("Folder not found.")
  const ids = audioIds(
    w,
    folderFiles(w, folderId).map((f) => f.id)
  )
  if (!ids.length) throw new Error("There are no sounds in that folder.")
  return addSoundGroup(w, folderName(w, folder), ids)
}

export function updateSoundGroup(
  w: Workspace,
  id: string,
  patch: Partial<Omit<SoundGroup, "id">>
): Workspace {
  const group = (w.sounds ?? []).find((g) => g.id === id)
  if (!group) throw new Error("Sound group not found.")
  const next = { ...group, ...patch }
  if (patch.name !== undefined) {
    next.name = patch.name.trim()
    if (!next.name) throw new Error("A sound group needs a name.")
    if ((w.sounds ?? []).some((g) => g.id !== id && same(g.name, next.name)))
      throw new Error("A sound group with that name already exists.")
  }
  if (patch.fileIds) next.fileIds = audioIds(w, patch.fileIds)
  next.pitch = Math.min(12, Math.max(0, Number(next.pitch) || 0))
  next.volume = Math.min(24, Math.max(0, Number(next.volume) || 0))
  return { ...w, sounds: (w.sounds ?? []).map((g) => (g.id === id ? next : g)) }
}

export const deleteSoundGroup = (w: Workspace, id: string): Workspace => ({
  ...w,
  sounds: (w.sounds ?? []).filter((g) => g.id !== id),
})

/**
 * The next sound a game would play from a group: any but the last one, shifted
 * in pitch and volume by a random amount within the group's limits.
 */
export function pickVariation(
  group: Pick<SoundGroup, "fileIds" | "pitch" | "volume">,
  last?: string,
  random: () => number = Math.random
) {
  const choices =
    group.fileIds.length > 1
      ? group.fileIds.filter((id) => id !== last)
      : group.fileIds
  if (!choices.length) return
  const semitones = (random() * 2 - 1) * group.pitch
  return {
    fileId:
      choices[
        Math.min(choices.length - 1, Math.floor(random() * choices.length))
      ],
    semitones,
    rate: 2 ** (semitones / 12),
    gain: 10 ** ((-random() * group.volume) / 20),
  }
}

export const normalizeSounds = (saved: unknown): SoundGroup[] =>
  Array.isArray(saved)
    ? saved
        .filter(
          (g) =>
            typeof g?.id === "string" &&
            typeof g?.name === "string" &&
            Array.isArray(g?.fileIds)
        )
        .map((g) => ({
          id: g.id,
          name: g.name,
          fileIds: g.fileIds.filter((id: unknown) => typeof id === "string"),
          pitch: Number(g.pitch) || 0,
          volume: Number(g.volume) || 0,
        }))
    : []
