"use client"

// The model viewer: look around a 3D model, play its animations, see its
// wireframe, and pin comments to its surface. Loaded on demand, because it
// brings three.js with it.
import Icon from "./Icon"
import { useEffect, useEffectEvent, useRef, useState } from "react"
import * as THREE from "three"
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js"
import type { ModelFacts, ModelPoint, Vec3 } from "@/lib/assets"
import type { Workspace } from "@/lib/alpha"
import type { FileEntry } from "@/lib/files"
import {
  addLights,
  disposeObject,
  floorGrid,
  frameObject,
  loadModel,
  renderThumb,
  type LoadedModel,
} from "@/lib/three/load"
import { Choice } from "./game-parts"
import styles from "./game.module.css"

type Stage = {
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  controls: OrbitControls
  grid: THREE.LineSegments
  /** Draws a frame at the next opportunity. */
  wake: () => void
}

export default function ModelStage({
  w,
  file,
  points,
  activePoint,
  onActivePoint,
  onPoints,
  onLoaded,
}: {
  w: Workspace
  file: FileEntry
  points: ModelPoint[]
  activePoint: string | null
  onActivePoint: (id: string | null) => void
  onPoints: (points: ModelPoint[]) => void
  /** What the model turned out to hold, and a picture of it when it has none. */
  onLoaded: (facts: ModelFacts, thumb: Blob | null) => void
}) {
  const host = useRef<HTMLDivElement>(null)
  const stage = useRef<Stage | null>(null)
  const pins = useRef(new Map<string, HTMLButtonElement>())
  const [model, setModel] = useState<LoadedModel | null>(null)
  const [failed, setFailed] = useState("")
  const [tool, setTool] = useState<"look" | "comment">("look")
  const [wireframe, setWireframe] = useState(false)
  const [floor, setFloor] = useState(true)
  const [back, setBack] = useState<"theme" | "light" | "dark">("theme")
  const [clip, setClip] = useState(0)
  const [playing, setPlaying] = useState(true)
  const [speed, setSpeed] = useState(1)
  const mixer = useRef<THREE.AnimationMixer | null>(null)
  const scrub = useRef<HTMLInputElement>(null)

  /** Moves the numbered pins to where their spots are on screen. */
  const placePins = useEffectEvent(() => {
    const view = stage.current
    if (!view || !host.current) return
    const { clientWidth, clientHeight } = host.current
    for (const point of points) {
      const pin = pins.current.get(point.id)
      if (!pin) continue
      const at = new THREE.Vector3(...point.at).project(view.camera)
      pin.style.visibility = at.z > 1 ? "hidden" : ""
      pin.style.transform = `translate(${((at.x + 1) / 2) * clientWidth}px, ${((1 - at.y) / 2) * clientHeight}px)`
    }
  })
  /** Fades pins whose spot is behind the model. Only when the view settles. */
  const fadePins = useEffectEvent(() => {
    const view = stage.current
    if (!view || !model) return
    const ray = new THREE.Raycaster()
    for (const point of points) {
      const spot = new THREE.Vector3(...point.at)
      const distance = spot.distanceTo(view.camera.position)
      ray.set(
        view.camera.position,
        spot.clone().sub(view.camera.position).normalize()
      )
      const hit = ray.intersectObject(model.object, true)[0]
      pins.current
        .get(point.id)
        ?.toggleAttribute(
          "data-hidden",
          !!hit && hit.distance < distance * 0.985
        )
    }
  })
  const advance = useEffectEvent((seconds: number) => {
    if (!mixer.current || !playing) return false
    mixer.current.update(seconds * speed)
    const action = model?.animations[clip]
    if (scrub.current && action)
      scrub.current.value = String(mixer.current.time % action.duration)
    return true
  })

  // The stage itself: made once, whatever model is on it.
  useEffect(() => {
    const element = host.current
    if (!element) return
    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    } catch {
      const timer = setTimeout(
        () => setFailed("This browser could not start 3D graphics (WebGL)."),
        0
      )
      return () => clearTimeout(timer)
    }
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio))
    element.prepend(renderer.domElement)
    const scene = new THREE.Scene()
    addLights(scene)
    const grid = floorGrid(10, 0.35)
    scene.add(grid)
    const camera = new THREE.PerspectiveCamera(45, 1)
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    let dirty = true
    const wake = () => {
      dirty = true
    }
    controls.addEventListener("change", wake)
    controls.addEventListener("end", () => fadePins())
    const observer = new ResizeObserver(() => {
      const { clientWidth, clientHeight } = element
      if (!clientWidth || !clientHeight) return
      renderer.setSize(clientWidth, clientHeight, false)
      camera.aspect = clientWidth / clientHeight
      camera.updateProjectionMatrix()
      wake()
    })
    observer.observe(element)
    let last = performance.now()
    renderer.setAnimationLoop((now: number) => {
      const passed = Math.min(0.1, (now - last) / 1000)
      last = now
      controls.update()
      if (advance(passed)) dirty = true
      if (!dirty) return
      dirty = false
      renderer.render(scene, camera)
      placePins()
    })
    stage.current = { renderer, scene, camera, controls, grid, wake }
    return () => {
      stage.current = null
      observer.disconnect()
      controls.dispose()
      renderer.setAnimationLoop(null)
      disposeObject(grid)
      renderer.dispose()
      renderer.forceContextLoss()
      renderer.domElement.remove()
    }
  }, [])

  const look = () => {
    const view = stage.current
    if (!view || !model) return
    const { center, radius } = frameObject(view.camera, model.object)
    view.controls.target.copy(center)
    view.controls.minDistance = radius / 20
    view.controls.maxDistance = radius * 30
    view.controls.update()
    view.wake()
  }

  const load = useEffectEvent(() => loadModel(w, file))
  const report = useEffectEvent(async (loaded: LoadedModel) => {
    const thumb = file.thumb
      ? null
      : await renderThumb(loaded).catch(() => null)
    onLoaded(loaded.facts, thumb)
  })
  // The model: read again when its contents change (a re-export on disk).
  useEffect(() => {
    let current = true
    let loaded: LoadedModel | null = null
    load().then(
      (result) => {
        if (!current) return disposeObject(result.object)
        loaded = result
        setFailed("")
        setModel(result)
        void report(result)
      },
      (error: unknown) => {
        if (!current) return
        setModel(null)
        setFailed(
          error instanceof Error
            ? error.message
            : "This model could not be read."
        )
      }
    )
    return () => {
      current = false
      if (loaded) {
        loaded.object.removeFromParent()
        disposeObject(loaded.object)
      }
    }
  }, [file.blob])

  const lookAt = useEffectEvent(look)
  useEffect(() => {
    const view = stage.current
    if (!model || !view) return
    view.scene.add(model.object)
    // The grid lies under the model, in steps that suit its size.
    const box = new THREE.Box3().setFromObject(model.object)
    const width = Math.max(...box.getSize(new THREE.Vector3()).toArray()) || 1
    const step = 10 ** Math.floor(Math.log10(width))
    view.grid.scale.setScalar(step)
    view.grid.position.y = box.min.y
    lookAt()
    const frame = requestAnimationFrame(() => fadePins())
    return () => cancelAnimationFrame(frame)
  }, [model])

  useEffect(() => {
    if (!model) return
    const chosen = model.animations[clip]
    if (!chosen) return
    const player = new THREE.AnimationMixer(model.object)
    player.clipAction(chosen).play()
    mixer.current = player
    stage.current?.wake()
    return () => {
      player.stopAllAction()
      player.uncacheRoot(model.object)
      mixer.current = null
    }
  }, [model, clip])

  useEffect(() => {
    model?.object.traverse((child) => {
      const mesh = child as THREE.Mesh
      if (!mesh.isMesh) return
      for (const material of [mesh.material].flat())
        if ("wireframe" in material) material.wireframe = wireframe
    })
    if (stage.current) stage.current.grid.visible = floor
    stage.current?.wake()
  }, [model, wireframe, floor])
  useEffect(() => {
    stage.current?.wake()
    fadePins()
  }, [points])

  const press = useRef<{ x: number; y: number } | null>(null)
  const animation = model?.animations[clip]
  return (
    <>
      <div className={styles.bar} role="toolbar" aria-label="Model viewer">
        <Choice
          label="Pointer"
          value={tool}
          onChange={setTool}
          options={[
            {
              value: "look",
              label: "Look",
              title: "Drag to turn, right-drag to move, scroll to zoom",
            },
            {
              value: "comment",
              label: "Comment",
              title: "Click the model to pin a comment there",
            },
          ]}
        />
        <button onClick={look} disabled={!model} title="Show the whole model">
          Reset view
        </button>
        <button
          aria-pressed={wireframe}
          onClick={() => setWireframe(!wireframe)}
        >
          Wireframe
        </button>
        <button aria-pressed={floor} onClick={() => setFloor(!floor)}>
          Grid
        </button>
        <select
          aria-label="Background"
          value={back}
          onChange={(e) => setBack(e.target.value as typeof back)}
        >
          <option value="theme">Theme background</option>
          <option value="light">Light background</option>
          <option value="dark">Dark background</option>
        </select>
      </div>
      <div className={styles.stage} data-back={back}>
        <div
          ref={host}
          className={styles.three3d}
          data-tool={tool}
          onPointerDown={(e) => {
            press.current = { x: e.clientX, y: e.clientY }
          }}
          onPointerUp={(e) => {
            const from = press.current
            press.current = null
            const view = stage.current
            // A drag turns the model; only a click in place pins a comment.
            if (
              tool !== "comment" ||
              !from ||
              !view ||
              !model ||
              e.button !== 0 ||
              e.target !== view.renderer.domElement ||
              Math.hypot(e.clientX - from.x, e.clientY - from.y) > 4
            )
              return
            const rect = e.currentTarget.getBoundingClientRect()
            const ray = new THREE.Raycaster()
            ray.setFromCamera(
              new THREE.Vector2(
                ((e.clientX - rect.left) / rect.width) * 2 - 1,
                1 - ((e.clientY - rect.top) / rect.height) * 2
              ),
              view.camera
            )
            const hit = ray.intersectObject(model.object, true)[0]
            if (!hit) return
            const point: ModelPoint = {
              id: crypto.randomUUID(),
              at: hit.point.toArray().map((n) => Number(n.toFixed(4))) as Vec3,
              text: "",
            }
            onPoints([...points, point])
            onActivePoint(point.id)
          }}
        >
          {model &&
            points.map((point, i) => (
              <button
                key={point.id}
                ref={(element) => {
                  if (element) pins.current.set(point.id, element)
                  else pins.current.delete(point.id)
                }}
                className={styles.pin}
                data-active={activePoint === point.id ? "" : undefined}
                aria-label={`Comment ${i + 1}: ${point.text || "empty"}`}
                title={point.text}
                onClick={() => onActivePoint(point.id)}
              >
                {i + 1}
              </button>
            ))}
        </div>
        {failed ? (
          <p className={styles.message} role="alert">
            {failed}
          </p>
        ) : (
          !model && (
            <p className={styles.message} role="status">
              Opening model…
            </p>
          )
        )}
        {model && model.missing.length > 0 && (
          <span className={styles.float} role="status">
            Not found beside it: {model.missing.slice(0, 4).join(", ")}
            {model.missing.length > 4
              ? ` and ${model.missing.length - 4} more`
              : ""}
          </span>
        )}
      </div>
      {model && animation && (
        <div className={styles.bar} role="toolbar" aria-label="Animation">
          <button
            onClick={() => setPlaying(!playing)}
            aria-label={playing ? "Pause animation" : "Play animation"}
          >
            <Icon name={playing ? "pause" : "play"} size={13} />
          </button>
          <select
            aria-label="Animation"
            value={clip}
            onChange={(e) => setClip(Number(e.target.value))}
          >
            {model.facts.animations.map((name, i) => (
              <option key={i} value={i}>
                {name}
              </option>
            ))}
          </select>
          <input
            key={clip}
            ref={scrub}
            className={styles.grow}
            type="range"
            aria-label="Animation position"
            min={0}
            max={animation.duration}
            step="any"
            defaultValue={0}
            onChange={(e) => {
              setPlaying(false)
              mixer.current?.setTime(Number(e.target.value))
              stage.current?.wake()
            }}
          />
          <small>{animation.duration.toFixed(2)} s</small>
          <select
            aria-label="Speed"
            value={speed}
            onChange={(e) => setSpeed(Number(e.target.value))}
          >
            {[0.1, 0.25, 0.5, 1, 2].map((rate) => (
              <option key={rate} value={rate}>
                {rate}×
              </option>
            ))}
          </select>
        </div>
      )}
    </>
  )
}
