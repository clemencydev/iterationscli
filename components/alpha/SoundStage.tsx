"use client"

// The sound viewer: play a sound as a game would, set the part that loops and
// hear whether it goes round cleanly, and see how loud it is. Also the sound
// groups, which play a different sound each time.
import {
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"
import type { Workspace } from "@/lib/alpha"
import { clock } from "@/lib/annotations"
import {
  addSoundGroup,
  deleteSoundGroup,
  loopJump,
  pickVariation,
  soundGroupFromFolder,
  soundStats,
  updateSoundGroup,
  zeroCrossing,
  type SoundGroup,
} from "@/lib/assets"
import {
  decodeSound,
  playSound,
  soundChannels,
  soundPeaks,
  type Playing,
} from "@/lib/audio"
import { fileKind, folderFiles, folderPath, type FileEntry } from "@/lib/files"
import {
  NumberField,
  PLAY,
  Section,
  TextField,
  useBox,
  type Change,
} from "./game-parts"
import styles from "./game.module.css"

type Loop = { start: number; end: number }
const level = (value: number) =>
  value <= -96 ? "silent" : `${value.toFixed(1)} dB`

export default function SoundStage({
  file,
  onLoop,
  onLength,
  panel,
}: {
  file: FileEntry
  onLoop: (loop: Loop | undefined) => void
  /** How long it turned out to be, in seconds. */
  onLength: (seconds: number) => void
  /** The rest of the side panel. */
  panel: ReactNode
}) {
  // undefined while decoding, null when it cannot be.
  const [buffer, setBuffer] = useState<AudioBuffer | null | undefined>()
  const [playing, setPlaying] = useState(false)
  const [looping, setLooping] = useState(!!file.asset?.loop)
  const [semitones, setSemitones] = useState(0)
  const [at, setAt] = useState(0)
  /** Loop points while one is being dragged. */
  const [draft, setDraft] = useState<Loop | null>(null)
  const player = useRef<Playing | null>(null)
  const seeking = useRef(false)
  const [waveRef, box, wave] = useBox<HTMLDivElement>()
  const canvas = useRef<HTMLCanvasElement>(null)

  const measured = useEffectEvent(onLength)
  useEffect(() => {
    let current = true
    void decodeSound(file.blob).then((result) => {
      if (!current) return
      setBuffer(result)
      if (result) measured(result.duration)
    })
    return () => {
      current = false
      player.current?.stop()
      player.current = null
    }
  }, [file.blob])

  const length = buffer?.duration ?? 0
  const whole = { start: 0, end: length }
  const loop = draft ?? file.asset?.loop ?? whole
  const stats = useMemo(
    () => buffer && soundStats(soundChannels(buffer), buffer.sampleRate),
    [buffer]
  )
  const jump =
    buffer && looping
      ? loopJump(
          buffer.getChannelData(0),
          Math.round(loop.start * buffer.sampleRate),
          Math.round(loop.end * buffer.sampleRate)
        )
      : 0

  const start = (
    from: number,
    options: { loop?: Loop | null; pitch?: number } = {}
  ) => {
    if (!buffer) return
    player.current?.stop()
    const around =
      options.loop === undefined ? (looping ? loop : null) : options.loop
    player.current = playSound(buffer, {
      // Started after the loop it would never go round, so begin with it.
      from:
        around && from >= around.end ? around.start : from >= length ? 0 : from,
      rate: 2 ** ((options.pitch ?? semitones) / 12),
      ...(around ? { loop: around } : {}),
      onEnd: () => {
        player.current = null
        setPlaying(false)
        setAt(0)
      },
    })
    setPlaying(true)
  }
  const stop = () => {
    if (player.current) setAt(player.current.position())
    player.current?.stop()
    player.current = null
    setPlaying(false)
  }
  /** Carries on from the same place with something about it changed. */
  const restart = (options: { loop?: Loop | null; pitch?: number }) => {
    if (player.current) start(player.current.position(), options)
  }
  useEffect(() => {
    if (!playing) return
    let request = 0
    const tick = () => {
      if (player.current) setAt(player.current.position())
      request = requestAnimationFrame(tick)
    }
    request = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(request)
  }, [playing])

  const bars = Math.max(1, Math.floor(box.width / 3))
  const peaks = useMemo(
    () => buffer && soundPeaks(buffer, bars),
    [buffer, bars]
  )
  const played = length ? at / length : 0
  useEffect(() => {
    const element = canvas.current
    const c = element?.getContext("2d")
    if (!element || !c || !peaks) return
    const ratio = window.devicePixelRatio || 1
    element.width = box.width * ratio
    element.height = box.height * ratio
    c.scale(ratio, ratio)
    const style = getComputedStyle(element)
    const [on, off] = ["--played", "--unplayed"].map((name) =>
      style.getPropertyValue(name)
    )
    peaks.forEach((peak, i) => {
      c.fillStyle = i / peaks.length < played ? on : off
      const h = Math.max(1, peak * box.height)
      c.fillRect(i * 3, (box.height - h) / 2, 2, h)
    })
  }, [peaks, played, box.width, box.height])

  const timeUnder = (e: React.PointerEvent<HTMLElement>) => {
    const rect = wave.current!.getBoundingClientRect()
    return (
      Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)) * length
    )
  }
  const moved = (edge: "start" | "end", time: number): Loop =>
    edge === "start"
      ? { ...loop, start: Math.max(0, Math.min(time, loop.end - 0.01)) }
      : { ...loop, end: Math.min(length, Math.max(time, loop.start + 0.01)) }
  const saveLoop = (next: Loop) => {
    const full = next.start <= 0 && next.end >= length
    onLoop(full ? undefined : next)
    restart({ loop: next })
  }
  const clean = () => {
    if (!buffer) return
    const samples = buffer.getChannelData(0)
    const near = (time: number) =>
      zeroCrossing(samples, Math.round(time * buffer.sampleRate)) /
      buffer.sampleRate
    const next = { start: near(loop.start), end: near(loop.end) }
    if (next.end > next.start) saveLoop(next)
  }

  if (!buffer)
    return (
      <>
        <div className={styles.main}>
          <p
            className={styles.message}
            style={{ margin: "auto" }}
            role="status"
          >
            {buffer === undefined
              ? "Opening sound…"
              : "This sound could not be opened. It may be on another device, in a project folder that needs reconnecting in Files, or in a format this browser does not play."}
          </p>
        </div>
        <aside className={styles.side}>{panel}</aside>
      </>
    )
  const percent = (time: number) => `${(time / length) * 100}%`
  return (
    <>
      <div
        className={styles.main}
        onKeyDown={(e) => {
          if (
            e.key !== " " ||
            (e.target as HTMLElement).closest("button,input,select")
          )
            return
          e.preventDefault()
          if (playing) stop()
          else start(at)
        }}
      >
        <div className={styles.bar} role="toolbar" aria-label="Sound player">
          <button
            className={styles.primary}
            onClick={() => (playing ? stop() : start(at))}
            aria-label={playing ? "Stop" : "Play"}
            title="Play or stop (Space)"
          >
            {playing ? "❚❚" : PLAY}
          </button>
          <button
            onClick={() => {
              setAt(0)
              start(0)
            }}
          >
            From the start
          </button>
          <code>
            {clock(at)} / {clock(length)}
          </code>
          <button
            aria-pressed={looping}
            onClick={() => {
              setLooping(!looping)
              restart({ loop: looping ? null : loop })
            }}
          >
            Loop
          </button>
          <label className={styles.slider}>
            Pitch
            <input
              type="range"
              min={-12}
              max={12}
              step={1}
              value={semitones}
              onChange={(e) => {
                const pitch = Number(e.target.value)
                setSemitones(pitch)
                restart({ pitch })
              }}
            />
            <output>
              {semitones > 0 ? "+" : ""}
              {semitones}
            </output>
          </label>
        </div>
        <div className={styles.stage}>
          <div
            ref={waveRef}
            className={styles.wave}
            tabIndex={0}
            role="slider"
            aria-label="Position"
            aria-valuemin={0}
            aria-valuemax={Math.round(length * 100) / 100}
            aria-valuenow={Math.round(at * 100) / 100}
            aria-valuetext={clock(at)}
            onPointerDown={(e) => {
              if (e.button !== 0) return
              e.currentTarget.setPointerCapture(e.pointerId)
              seeking.current = true
              player.current?.stop()
              setAt(timeUnder(e))
            }}
            onPointerMove={(e) => {
              if (seeking.current) setAt(timeUnder(e))
            }}
            onPointerUp={(e) => {
              if (!seeking.current) return
              seeking.current = false
              if (playing) start(timeUnder(e))
            }}
            onKeyDown={(e) => {
              const step =
                e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0
              if (!step) return
              e.preventDefault()
              const to = Math.min(
                length,
                Math.max(0, at + (step * length) / 50)
              )
              setAt(to)
              if (playing) start(to)
            }}
          >
            <canvas ref={canvas} aria-hidden="true" />
            {looping && (
              <div
                className={styles.loop}
                style={{
                  left: percent(loop.start),
                  width: percent(loop.end - loop.start),
                }}
              >
                <LoopEdge
                  title="Drag to move where the loop starts"
                  onDrag={(e) => setDraft(moved("start", timeUnder(e)))}
                  onDone={(keep) => {
                    if (keep && draft) saveLoop(draft)
                    setDraft(null)
                  }}
                />
                <LoopEdge
                  title="Drag to move where the loop ends"
                  onDrag={(e) => setDraft(moved("end", timeUnder(e)))}
                  onDone={(keep) => {
                    if (keep && draft) saveLoop(draft)
                    setDraft(null)
                  }}
                />
              </div>
            )}
            <div className={styles.head} style={{ left: percent(at) }} />
          </div>
        </div>
      </div>
      <aside className={styles.side}>
        {looping && (
          <Section title="Loop">
            <div className={styles.fields}>
              <NumberField
                label="Starts (s)"
                min={0}
                max={Math.max(0, loop.end - 0.01)}
                step={0.01}
                value={Number(loop.start.toFixed(3))}
                onChange={(value) => saveLoop(moved("start", value))}
              />
              <NumberField
                label="Ends (s)"
                min={loop.start + 0.01}
                max={length}
                step={0.01}
                value={Number(loop.end.toFixed(3))}
                onChange={(value) => saveLoop(moved("end", value))}
              />
            </div>
            <p className={jump > 0.05 ? styles.warn : styles.ok}>
              {jump > 0.05
                ? "The wave jumps where the loop goes round, so it will probably click."
                : "The ends meet cleanly."}
            </p>
            <div className={styles.row}>
              <button
                onClick={() => start(Math.max(loop.start, loop.end - 1.5))}
                title="Plays the last moments before the loop goes round"
              >
                Hear the join
              </button>
              <button
                onClick={clean}
                title="Moves both ends to the nearest place where the wave crosses zero"
              >
                Tidy the ends
              </button>
              {file.asset?.loop && (
                <button onClick={() => saveLoop(whole)}>Whole sound</button>
              )}
            </div>
          </Section>
        )}
        {stats && (
          <Section title="Sound">
            <dl>
              <dt>Length</dt>
              <dd>{length.toFixed(2)} s</dd>
              <dt>Channels</dt>
              <dd>
                {buffer.numberOfChannels === 1
                  ? "Mono"
                  : buffer.numberOfChannels === 2
                    ? "Stereo"
                    : buffer.numberOfChannels}
              </dd>
              <dt>Loudest</dt>
              <dd>{level(stats.peak)}</dd>
              <dt>Average</dt>
              <dd>{level(stats.rms)}</dd>
            </dl>
            {stats.clipped > 2 && (
              <p className={styles.warn}>
                It hits the limit {stats.clipped.toLocaleString()} times, which
                can sound distorted.
              </p>
            )}
            {stats.leading > 0.05 && stats.leading < length && (
              <p className={styles.warn}>
                It starts with {Math.round(stats.leading * 1000)} ms of silence.
                As a sound effect it will feel late.
              </p>
            )}
            {buffer.numberOfChannels > 1 && length < 5 && (
              <p>
                Most engines can only place mono sounds in the world. Export a
                mono version if it should come from somewhere.
              </p>
            )}
          </Section>
        )}
        {panel}
      </aside>
    </>
  )
}

/** One end of the loop, dragged along the wave. */
function LoopEdge({
  title,
  onDrag,
  onDone,
}: {
  title: string
  onDrag: (e: React.PointerEvent<HTMLElement>) => void
  onDone: (keep: boolean) => void
}) {
  const held = useRef(false)
  return (
    <i
      title={title}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        // The wave underneath would seek.
        e.stopPropagation()
        e.currentTarget.setPointerCapture(e.pointerId)
        held.current = true
      }}
      onPointerMove={(e) => {
        if (held.current) onDrag(e)
      }}
      onPointerUp={() => {
        if (held.current) onDone(true)
        held.current = false
      }}
      onPointerCancel={() => {
        if (held.current) onDone(false)
        held.current = false
      }}
    />
  )
}

// ---- Sound groups ----------------------------------------------------------

export function SoundGroups({
  w,
  change,
  onOpen,
}: {
  w: Workspace
  change: Change
  onOpen: (fileId: string) => void
}) {
  const groups = w.sounds ?? []
  const isSound = (file: FileEntry) =>
    fileKind(file.mime, file.name) === "audio"
  const folders = (w.folders ?? []).filter((f) =>
    folderFiles(w, f.id).some(isSound)
  )
  return (
    <div className={styles.groups}>
      <div className={styles.row}>
        <h2 className={styles.grow} style={{ margin: 0 }}>
          Sound groups <small>{groups.length}</small>
        </h2>
        <select
          aria-label="Make a sound group from a folder"
          value=""
          disabled={!folders.length}
          onChange={(e) =>
            e.target.value &&
            change(
              (current) =>
                soundGroupFromFolder(current, e.target.value).workspace
            )
          }
        >
          <option value="">
            {folders.length ? "From a folder…" : "No folders with sounds"}
          </option>
          {folders.map((f) => (
            <option key={f.id} value={f.id}>
              {folderPath(w, f.id)}
            </option>
          ))}
        </select>
        <button
          onClick={() =>
            change((current) => {
              const taken = (current.sounds ?? []).map((g) =>
                g.name.toLowerCase()
              )
              let name = "New group"
              for (let n = 2; taken.includes(name.toLowerCase()); n++)
                name = `New group ${n}`
              return addSoundGroup(current, name).workspace
            })
          }
        >
          + Group
        </button>
      </div>
      {groups.map((group) => (
        <Group key={group.id} {...{ w, change, onOpen, group }} />
      ))}
      {!groups.length && (
        <p className={styles.muted}>
          A group plays a different sound each time, shifted a little in pitch
          and volume, so footsteps and hits do not sound like a recording.
        </p>
      )}
    </div>
  )
}

function Group({
  w,
  change,
  onOpen,
  group,
}: {
  w: Workspace
  change: Change
  onOpen: (fileId: string) => void
  group: SoundGroup
}) {
  const last = useRef<string | undefined>(undefined)
  const [playing, setPlaying] = useState<{ id: string; note: string } | null>(
    null
  )
  const files = group.fileIds
    .map((id) => (w.files ?? []).find((f) => f.id === id))
    .filter((f): f is FileEntry => !!f)
  const others = (w.files ?? []).filter(
    (f) => fileKind(f.mime, f.name) === "audio" && !group.fileIds.includes(f.id)
  )
  const update = (patch: Partial<SoundGroup>) =>
    change((current) => updateSoundGroup(current, group.id, patch))
  const play = async () => {
    const picked = pickVariation(
      { ...group, fileIds: files.map((f) => f.id) },
      last.current
    )
    const file = picked && files.find((f) => f.id === picked.fileId)
    if (!picked || !file) return
    last.current = file.id
    const buffer = await decodeSound(file.blob)
    if (!buffer)
      return setPlaying({
        id: file.id,
        note: `${file.name} could not be opened`,
      })
    setPlaying({
      id: file.id,
      note: `${file.name} · ${picked.semitones >= 0 ? "+" : ""}${picked.semitones.toFixed(1)} semitones · ${(20 * Math.log10(picked.gain)).toFixed(1)} dB`,
    })
    // Not stopped by the next press: in a game they overlap.
    playSound(buffer, { rate: picked.rate, gain: picked.gain })
  }
  return (
    <div className={styles.group}>
      <div className={styles.groupHead}>
        <button
          className={styles.play}
          disabled={!files.length}
          aria-label={`Play ${group.name}`}
          title="Play one at random. Press it again and again."
          onClick={() => void play()}
        >
          {PLAY}
        </button>
        <TextField
          label="Group name"
          required
          value={group.name}
          onSave={(name) => update({ name })}
        />
        <label className={styles.slider}>
          Pitch ±
          <input
            type="range"
            min={0}
            max={6}
            step={0.5}
            value={group.pitch}
            onChange={(e) => update({ pitch: Number(e.target.value) })}
          />
          <output>{group.pitch} st</output>
        </label>
        <label className={styles.slider}>
          Volume −
          <input
            type="range"
            min={0}
            max={12}
            step={0.5}
            value={group.volume}
            onChange={(e) => update({ volume: Number(e.target.value) })}
          />
          <output>{group.volume} dB</output>
        </label>
        <button
          className={styles.remove}
          aria-label={`Delete group ${group.name}`}
          title="Delete the group. Its files stay."
          onClick={() =>
            change((current) => deleteSoundGroup(current, group.id))
          }
        >
          ×
        </button>
      </div>
      <div className={styles.chips}>
        {files.map((file) => (
          <span
            key={file.id}
            className={styles.chip}
            data-playing={playing?.id === file.id ? "" : undefined}
          >
            <button onClick={() => onOpen(file.id)} title={`Open ${file.name}`}>
              {file.name}
            </button>
            <button
              className={styles.remove}
              aria-label={`Take ${file.name} out of the group`}
              title="Take out of the group"
              onClick={() =>
                update({
                  fileIds: group.fileIds.filter((id) => id !== file.id),
                })
              }
            >
              ×
            </button>
          </span>
        ))}
        <select
          aria-label={`Add a sound to ${group.name}`}
          value=""
          disabled={!others.length}
          onChange={(e) =>
            e.target.value &&
            update({ fileIds: [...group.fileIds, e.target.value] })
          }
        >
          <option value="">
            {others.length ? "+ Sound…" : "No other sounds in Files"}
          </option>
          {others.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </select>
      </div>
      {playing && <small role="status">{playing.note}</small>}
    </div>
  )
}
