"use client"

// Plays sounds the way a game does: decoded up front, started at once, with
// gapless loops and a pitch and volume per play (Web Audio). An <audio>
// element leaves a gap where a loop goes round, which hides a bad one.
import { getBlob } from "./file-store"

let context: AudioContext | null = null
const audio = () => (context ??= new AudioContext())

const decoded = new Map<string, Promise<AudioBuffer | null>>()
/** Decoding holds the whole recording in memory, so only the last few are kept. */
const KEEP = 24

/** A stored sound, decoded; null when it is not here or cannot be read. */
export function decodeSound(key: string) {
  let buffer = decoded.get(key)
  if (!buffer) {
    buffer = getBlob(key)
      .then(async (blob) =>
        blob ? await audio().decodeAudioData(await blob.arrayBuffer()) : null
      )
      .catch(() => null)
      .then((result) => {
        // It may be readable later (a folder reconnected), so ask again then.
        if (!result) decoded.delete(key)
        return result
      })
    decoded.set(key, buffer)
    const oldest = decoded.keys().next().value
    if (decoded.size > KEEP && oldest) decoded.delete(oldest)
  }
  return buffer
}

export type Playing = {
  /** Where in the sound it is now, in seconds. */
  position: () => number
  stop: () => void
}

/** Starts a sound. `onEnd` is called when it runs out, not when it is stopped. */
export function playSound(
  buffer: AudioBuffer,
  {
    from = 0,
    rate = 1,
    gain = 1,
    loop,
    onEnd,
  }: {
    from?: number
    rate?: number
    gain?: number
    loop?: { start: number; end: number }
    onEnd?: () => void
  } = {}
): Playing {
  const ctx = audio()
  // Browsers hold sound back until the page is used; a press counts.
  void ctx.resume()
  const source = ctx.createBufferSource()
  source.buffer = buffer
  source.playbackRate.value = rate
  if (loop) {
    source.loop = true
    source.loopStart = loop.start
    source.loopEnd = loop.end
  }
  const volume = ctx.createGain()
  volume.gain.value = gain
  source.connect(volume).connect(ctx.destination)
  const started = ctx.currentTime
  let live = true
  source.onended = () => {
    if (live) onEnd?.()
    live = false
  }
  source.start(0, from)
  return {
    position: () => {
      const at = from + Math.max(0, ctx.currentTime - started) * rate
      if (!loop || at < loop.end) return Math.min(at, buffer.duration)
      return loop.start + ((at - loop.start) % (loop.end - loop.start))
    },
    stop: () => {
      if (!live) return
      live = false
      source.stop()
    },
  }
}

export const soundChannels = (buffer: AudioBuffer) =>
  Array.from({ length: buffer.numberOfChannels }, (_, i) =>
    buffer.getChannelData(i)
  )

/** The loudest moment in each of `count` slices, 0 to 1. */
export function soundPeaks(buffer: AudioBuffer, count: number) {
  const samples = buffer.getChannelData(0)
  const step = samples.length / count
  return Array.from({ length: count }, (_, i) => {
    let peak = 0
    const end = Math.min(samples.length, Math.ceil((i + 1) * step))
    for (let j = Math.floor(i * step); j < end; j++)
      peak = Math.max(peak, Math.abs(samples[j]))
    return peak
  })
}
