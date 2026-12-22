"use client"

// The scene builder: block out a level with simple shapes, your own models and
// pictures, and named markers, next to a figure the size of the player. The
// result goes to the engine as a .glb. Loaded on demand with three.js.
import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type CSSProperties,
} from "react"
import * as THREE from "three"
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js"
import {
  TransformControls,
  type TransformControlsMode,
} from "three/examples/jsm/controls/TransformControls.js"
import type { Workspace } from "@/lib/alpha"
import type { Vec3 } from "@/lib/assets"
import { fileKind, type FileEntry } from "@/lib/files"
import { download } from "@/lib/file-store"
import {
  addScene,
  addSceneObject,
  BASIC_SHAPES,
  deleteScene,
  deleteSceneObject,
  duplicateSceneObject,
  sceneJson,
  SHAPE_NAMES,
  snapTo,
  updateScene,
  updateSceneObject,
  type Scene,
  type SceneObject,
  type SceneShape,
} from "@/lib/scene"
import { disposeObject, floorGrid } from "@/lib/three/load"
import { placement, playerFigure, SceneStage } from "@/lib/three/scene"
import {
  Choice,
  NumberField,
  Section,
  TextField,
  type Change,
} from "./game-parts"
import Menu from "./Menu"
import styles from "./game.module.css"

/** Stands for the player figure where an object's ID is expected. */
const PLAYER = "player"
/** Metres from top to bottom in a flat view before zooming. */
const FLAT_HEIGHT = 24

type Angle = "free" | "top" | "front" | "side"
const AWAY: Record<Exclude<Angle, "free">, Vec3> = {
  // A hair off straight down, so that -z is up on screen.
  top: [0, 500, 0.001],
  front: [0, 0, 500],
  side: [500, 0, 0],
}

type Engine = {
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  perspective: THREE.PerspectiveCamera
  flat: THREE.OrthographicCamera
  camera: THREE.PerspectiveCamera | THREE.OrthographicCamera
  /** From the target to the perspective camera, kept while a flat view is on. */
  offset: THREE.Vector3
  orbit: OrbitControls
  gizmo: TransformControls
  outline: THREE.BoxHelper
  grid: THREE.LineSegments
  light: THREE.DirectionalLight
  stage: SceneStage
  player: THREE.Group
  wake: () => void
}

type Props = {
  w: Workspace
  change: Change
  /** The scene being built; the first one when it is not there. */
  sceneId: string | null
  onScene: (id: string | null) => void
  onOpenFile: (id: string) => void
  /** Puts a file made here into Files. */
  onKeep: (file: File) => Promise<string[]>
  notify: (message: string) => void
}

export default function SceneView(props: Props) {
  const { w, change, sceneId, onScene } = props
  const scenes = w.scenes ?? []
  const scene = scenes.find((s) => s.id === sceneId) ?? scenes[0]
  const create = () => {
    const taken = scenes.map((s) => s.name.toLowerCase())
    let n = scenes.length + 1
    while (taken.includes(`level ${n}`)) n++
    let id = ""
    if (
      change((current) => {
        const made = addScene(current, `Level ${n}`)
        id = made.id
        return made.workspace
      })
    )
      onScene(id)
  }
  if (!scene)
    return (
      <section className={styles.view}>
        <div className={styles.empty}>
          <h1>Block out a level</h1>
          <span>
            Put boxes, ramps, your own models and named markers next to a figure
            the size of your player, and see whether the jump is too far before
            anyone makes art for it. Exports as a .glb for Unity, Unreal, Godot
            or Blender.
          </span>
          <button className={styles.primary} onClick={create}>
            New scene
          </button>
        </div>
      </section>
    )
  return <Builder {...props} scene={scene} onCreate={create} />
}

function Builder({
  w,
  change,
  scene,
  onScene,
  onCreate,
  onOpenFile,
  onKeep,
  notify,
}: Props & { scene: Scene; onCreate: () => void }) {
  const host = useRef<HTMLDivElement>(null)
  const engine = useRef<Engine | null>(null)
  const labels = useRef(new Map<string, HTMLSpanElement>())
  const readout = useRef<HTMLSpanElement>(null)
  const [failed, setFailed] = useState(false)
  const [chosen, setSelected] = useState<string | null>(null)
  const [mode, setMode] = useState<TransformControlsMode>("translate")
  const [angle, setAngle] = useState<Angle>("free")
  const [busy, setBusy] = useState(false)
  const object = scene.objects.find((o) => o.id === chosen)
  const selected =
    object || (chosen === PLAYER && scene.player.shown) ? chosen : null
  const markers = scene.objects.filter((o) => o.shape === "marker")

  /** Moves the markers' names to where the markers are on screen. */
  const placeLabels = useEffectEvent(() => {
    const e = engine.current
    if (!e || !host.current) return
    const { clientWidth, clientHeight } = host.current
    for (const marker of markers) {
      const label = labels.current.get(marker.id)
      const node = e.stage.node(marker.id)
      if (!label || !node) continue
      const at = node.position.clone()
      at.y += 0.5 * node.scale.y
      at.project(e.camera)
      label.style.visibility = Math.abs(at.z) > 1 ? "hidden" : ""
      label.style.transform = `translate(${((at.x + 1) / 2) * clientWidth}px, ${((1 - at.y) / 2) * clientHeight}px) translate(-50%, -100%)`
    }
  })
  const held = useRef(false)
  /** Writes where the gizmo has moved something to. */
  const dropped = useEffectEvent(() => {
    const node = engine.current?.gizmo.object
    if (readout.current) readout.current.textContent = ""
    if (!node || !held.current) return
    held.current = false
    const now = placement(node)
    if (selected === PLAYER)
      change((current) =>
        updateScene(current, scene.id, {
          player: { ...scene.player, position: now.position },
        })
      )
    else if (selected)
      change((current) =>
        updateSceneObject(
          current,
          scene.id,
          selected,
          // Only what was dragged, so turning never nudges the position.
          mode === "translate"
            ? { position: now.position }
            : mode === "rotate"
              ? { rotation: now.rotation }
              : { scale: now.scale }
        )
      )
  })
  const dragged = useEffectEvent(() => {
    const node = engine.current?.gizmo.object
    if (!node) return
    held.current = true
    if (!readout.current) return
    const now = placement(node)
    const [values, unit] =
      mode === "rotate" && selected !== PLAYER
        ? [now.rotation, "°"]
        : mode === "scale" && selected !== PLAYER
          ? [now.scale, " m"]
          : [now.position, " m"]
    readout.current.textContent = values
      .map((n, i) => `${"xyz"[i]} ${Number(n.toFixed(2))}${unit}`)
      .join("   ")
  })

  // Made once, whichever scene is shown on it.
  useEffect(() => {
    const element = host.current
    if (!element) return
    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    } catch {
      const timer = setTimeout(() => setFailed(true), 0)
      return () => clearTimeout(timer)
    }
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio))
    renderer.shadowMap.enabled = true
    element.prepend(renderer.domElement)
    let dirty = true
    const wake = () => {
      dirty = true
    }
    const scene = new THREE.Scene()
    scene.add(new THREE.HemisphereLight("#ffffff", "#7b8190", 2))
    const light = new THREE.DirectionalLight("#ffffff", 2.2)
    light.castShadow = true
    light.shadow.mapSize.set(2048, 2048)
    light.shadow.bias = -0.0005
    light.shadow.normalBias = 0.03
    Object.assign(light.shadow.camera, {
      left: -40,
      right: 40,
      top: 40,
      bottom: -40,
      far: 160,
    })
    scene.add(light, light.target)
    const grid = floorGrid(100, 0.28)
    // Shadows fall on the empty floor too.
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(400, 400).rotateX(-Math.PI / 2),
      // Only tints what is there: it must never hide the grid on top of it.
      new THREE.ShadowMaterial({ opacity: 0.18, depthWrite: false })
    )
    ground.position.y = -0.005
    ground.receiveShadow = true
    ground.renderOrder = -1
    const stage = new SceneStage(wake)
    const player = playerFigure()
    const outline = new THREE.BoxHelper(new THREE.Object3D(), "#f59e0b")
    outline.visible = false
    scene.add(grid, ground, stage.root, player, outline)

    const perspective = new THREE.PerspectiveCamera(50, 1, 0.1, 2000)
    perspective.position.set(9, 7, 12)
    const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 2000)
    const orbit = new OrbitControls<
      THREE.PerspectiveCamera | THREE.OrthographicCamera
    >(perspective, renderer.domElement)
    orbit.enableDamping = true
    orbit.addEventListener("change", wake)
    const gizmo = new TransformControls(perspective, renderer.domElement)
    gizmo.setSize(0.85)
    gizmo.addEventListener("change", wake)
    gizmo.addEventListener("dragging-changed", (event) => {
      orbit.enabled = !event.value
    })
    gizmo.addEventListener("objectChange", () => dragged())
    gizmo.addEventListener("mouseUp", () => dropped())
    scene.add(gizmo.getHelper())

    const made: Engine = {
      renderer,
      scene,
      perspective,
      flat,
      camera: perspective,
      offset: new THREE.Vector3(),
      orbit: orbit as OrbitControls,
      gizmo,
      outline,
      grid,
      light,
      stage,
      player,
      wake,
    }
    const observer = new ResizeObserver(() => {
      const { clientWidth, clientHeight } = element
      if (!clientWidth || !clientHeight) return
      renderer.setSize(clientWidth, clientHeight, false)
      const aspect = clientWidth / clientHeight
      perspective.aspect = aspect
      perspective.updateProjectionMatrix()
      flat.top = FLAT_HEIGHT / 2
      flat.bottom = -flat.top
      flat.right = flat.top * aspect
      flat.left = -flat.right
      flat.updateProjectionMatrix()
      wake()
    })
    observer.observe(element)
    renderer.setAnimationLoop(() => {
      orbit.update()
      if (!dirty) return
      dirty = false
      // The light goes along, so there are shadows wherever you look.
      light.target.position.copy(orbit.target)
      light.position.copy(orbit.target).add(new THREE.Vector3(18, 50, 26))
      if (outline.visible && gizmo.object) outline.setFromObject(gizmo.object)
      renderer.render(scene, made.camera)
      placeLabels()
    })
    engine.current = made
    return () => {
      engine.current = null
      observer.disconnect()
      gizmo.detach()
      gizmo.dispose()
      orbit.dispose()
      renderer.setAnimationLoop(null)
      stage.dispose()
      disposeObject(grid)
      outline.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      renderer.domElement.remove()
    }
  }, [])

  const sync = useEffectEvent(() => {
    const e = engine.current
    if (!e) return
    e.stage.sync(
      w,
      scene,
      e.gizmo.dragging ? (selected ?? undefined) : undefined
    )
    e.player.visible = scene.player.shown
    e.player.scale.setScalar(scene.player.height)
    if (!(e.gizmo.dragging && selected === PLAYER))
      e.player.position.set(...scene.player.position)
  })
  useEffect(() => sync(), [scene, w.files])
  useEffect(() => {
    const e = engine.current
    if (!e) return
    const node =
      selected === PLAYER
        ? e.player
        : selected
          ? e.stage.node(selected)
          : undefined
    if (node) e.gizmo.attach(node)
    else e.gizmo.detach()
    e.outline.visible = !!node
    // The player is only ever moved: its size is its height.
    e.gizmo.setMode(selected === PLAYER ? "translate" : mode)
    e.gizmo.setTranslationSnap(scene.snap || null)
    e.gizmo.setRotationSnap(scene.snap ? THREE.MathUtils.degToRad(15) : null)
    e.gizmo.setScaleSnap(scene.snap || null)
    e.wake()
  }, [selected, mode, scene.snap, scene.objects])

  /** Puts the selection, or everything, in view. */
  const frame = (everything = !selected) => {
    const e = engine.current
    if (!e) return
    e.scene.updateMatrixWorld(true)
    const box = new THREE.Box3()
    if (everything) {
      box.setFromObject(e.stage.root)
      if (e.player.visible) box.expandByObject(e.player)
    } else if (e.gizmo.object) box.setFromObject(e.gizmo.object)
    // An empty scene shows some floor to build on, not just the player.
    if (box.isEmpty() || (everything && !scene.objects.length))
      box.set(new THREE.Vector3(-4, 0, -4), new THREE.Vector3(4, 0, 4))
    const sphere = box.getBoundingSphere(new THREE.Sphere())
    // One object gets some room, to see what it stands next to.
    const radius = Math.max(1, sphere.radius) * (everything ? 1 : 1.6)
    const direction = e.camera.position.clone().sub(e.orbit.target)
    if (e.camera === e.perspective) {
      const half = THREE.MathUtils.degToRad(e.perspective.fov / 2)
      const narrow = Math.min(
        half,
        Math.atan(Math.tan(half) * e.perspective.aspect)
      )
      direction.setLength((radius / Math.sin(narrow)) * 1.05)
    } else {
      e.flat.zoom =
        Math.min(1, e.flat.right / e.flat.top) * (FLAT_HEIGHT / (radius * 2.2))
      e.flat.updateProjectionMatrix()
    }
    e.orbit.target.copy(sphere.center)
    e.camera.position.copy(sphere.center).add(direction)
    e.orbit.update()
    e.wake()
  }
  const frameAll = useEffectEvent(() => frame(true))
  useEffect(() => {
    const request = requestAnimationFrame(() => frameAll())
    return () => cancelAnimationFrame(request)
  }, [scene.id])

  const look = (next: Angle) => {
    setAngle(next)
    const e = engine.current
    if (!e) return
    const { orbit, perspective, flat, gizmo, grid } = e
    // Stops the last drag's glide, which would turn the new view.
    orbit.enableDamping = false
    orbit.update()
    orbit.enableDamping = true
    if (e.camera === perspective)
      e.offset.copy(perspective.position).sub(orbit.target)
    if (next === "free") perspective.position.copy(orbit.target).add(e.offset)
    else flat.position.copy(orbit.target).add(new THREE.Vector3(...AWAY[next]))
    e.camera = next === "free" ? perspective : flat
    orbit.object = e.camera
    gizmo.camera = e.camera
    orbit.enableRotate = next === "free"
    // With nothing to turn, dragging moves the view.
    orbit.mouseButtons.LEFT =
      next === "free" ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN
    // The grid faces whoever is looking.
    grid.rotation.set(
      next === "front" ? Math.PI / 2 : 0,
      0,
      next === "side" ? Math.PI / 2 : 0
    )
    orbit.update()
    e.wake()
  }

  const add = (what: SceneShape | FileEntry) => {
    const e = engine.current
    const position: Vec3 = [0, 0, 0]
    if (e) {
      // On the floor in the middle of what is in view.
      const ray = new THREE.Raycaster()
      e.camera.updateMatrixWorld()
      ray.setFromCamera(new THREE.Vector2(), e.camera)
      const floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
      const hit = ray.ray.intersectPlane(floor, new THREE.Vector3())
      const at =
        hit && hit.distanceTo(e.orbit.target) < 50 ? hit : e.orbit.target
      position[0] = snapTo(at.x, scene.snap || 0.1)
      position[2] = snapTo(at.z, scene.snap || 0.1)
    }
    while (
      scene.objects.some(
        (o) =>
          o.shape !== "floor" &&
          Math.hypot(o.position[0] - position[0], o.position[2] - position[2]) <
            0.5
      )
    )
      position[0] += 2
    let id = ""
    if (
      change((current) => {
        const made = addSceneObject(current, scene.id, what, { position })
        id = made.id
        return made.workspace
      })
    )
      setSelected(id)
  }
  const update = (patch: Partial<SceneObject>) =>
    object &&
    change((current) => updateSceneObject(current, scene.id, object.id, patch))
  const duplicate = () => {
    if (!object) return
    let id = ""
    if (
      change((current) => {
        const made = duplicateSceneObject(current, scene.id, object.id)
        id = made.id
        return made.workspace
      })
    )
      setSelected(id)
  }
  const remove = () => {
    if (!object) return
    if (
      change(
        (current) => deleteSceneObject(current, scene.id, object.id),
        `Deleted "${object.name}". Ctrl+Z brings it back.`
      )
    )
      setSelected(null)
  }
  const nudge = (by: Vec3) => {
    const step = scene.snap || 0.1
    const moved = (from: Vec3) => from.map((n, i) => n + by[i] * step) as Vec3
    if (object) update({ position: moved(object.position) })
    else if (selected === PLAYER)
      change((current) =>
        updateScene(current, scene.id, {
          player: { ...scene.player, position: moved(scene.player.position) },
        })
      )
  }

  const safeName = scene.name.replace(/[\\/:*?"<>|]+/g, "-")
  const exportModel = async (keep: boolean) => {
    const e = engine.current
    if (!e) return
    setBusy(true)
    try {
      const { blob, left } = await e.stage.export(scene)
      if (keep)
        await onKeep(new File([blob], `${safeName}.glb`, { type: blob.type }))
      else download(`${safeName}.glb`, blob)
      const done = keep
        ? `Saved "${safeName}.glb" to Files.`
        : `Exported "${safeName}.glb".`
      notify(
        left.length
          ? `${done} Left out because their files could not be read: ${left.join(", ")}.`
          : done
      )
    } catch (error) {
      notify(
        `The scene could not be exported${error instanceof Error ? `: ${error.message}` : "."}`
      )
    } finally {
      setBusy(false)
    }
  }

  const press = useRef<{ x: number; y: number; gizmo: boolean } | null>(null)
  const pick = (e: React.PointerEvent<HTMLDivElement>) => {
    const from = press.current
    press.current = null
    const view = engine.current
    if (
      !from ||
      from.gizmo ||
      !view ||
      e.button !== 0 ||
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
    const targets: THREE.Object3D[] = [view.stage.root]
    if (view.player.visible) targets.push(view.player)
    const hit = ray.intersectObjects(targets, true)[0]
    if (!hit) return setSelected(null)
    setSelected(view.stage.idOf(hit.object) ?? PLAYER)
  }

  const usable = (w.files ?? []).filter((f) => {
    const kind = fileKind(f.mime, f.name)
    return kind === "model" || kind === "image"
  })
  const vector = (
    label: string,
    key: "position" | "rotation" | "scale",
    step: number
  ) =>
    object && (
      <div className={styles.three}>
        <span>{label}</span>
        {object[key].map((value, i) => (
          <NumberField
            key={i}
            hideLabel
            label={`${label} ${"xyz"[i]}`}
            step={step}
            value={value}
            onChange={(next) =>
              update({
                [key]: object[key].map((n, at) =>
                  at === i ? next : n
                ) as Vec3,
              })
            }
          />
        ))}
      </div>
    )
  return (
    <section
      className={styles.view}
      tabIndex={-1}
      onKeyDown={(e) => {
        const target = e.target as HTMLElement
        if (e.altKey || target.closest("input,select,textarea,[role=menu]"))
          return
        const key = e.key.toLowerCase()
        if (e.ctrlKey || e.metaKey) {
          if (key !== "d" || !object) return
          duplicate()
        } else if (key === "w") setMode("translate")
        else if (key === "e") setMode("rotate")
        else if (key === "r") setMode("scale")
        else if (key === "f") frame()
        else if (selected && key === "arrowleft") nudge([-1, 0, 0])
        else if (selected && key === "arrowright") nudge([1, 0, 0])
        else if (selected && key === "arrowup") nudge([0, 0, -1])
        else if (selected && key === "arrowdown") nudge([0, 0, 1])
        else if (selected && key === "pageup") nudge([0, 1, 0])
        else if (selected && key === "pagedown") nudge([0, -1, 0])
        else if (object && (key === "delete" || key === "backspace")) remove()
        else if (selected && key === "escape") setSelected(null)
        else return
        e.preventDefault()
      }}
    >
      <div className={styles.bar} role="toolbar" aria-label="Scene builder">
        <select
          aria-label="Scene"
          value={scene.id}
          onChange={(e) => onScene(e.target.value)}
        >
          {(w.scenes ?? []).map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <button onClick={onCreate} aria-label="New scene" title="New scene">
          +
        </button>
        <Choice
          label="What dragging does"
          value={mode}
          onChange={setMode}
          options={[
            { value: "translate", label: "Move", title: "Move (W)" },
            { value: "rotate", label: "Turn", title: "Turn (E)" },
            { value: "scale", label: "Size", title: "Size (R)" },
          ]}
        />
        <Choice
          label="View"
          value={angle}
          onChange={look}
          options={[
            { value: "free", label: "3D" },
            { value: "top", label: "Top" },
            { value: "front", label: "Front" },
            { value: "side", label: "Side" },
          ]}
        />
        <button
          onClick={() => frame(true)}
          title="Show everything. F shows the selection."
        >
          Fit
        </button>
        <label className={styles.slider}>
          Snap
          <select
            value={scene.snap}
            onChange={(e) =>
              change((current) =>
                updateScene(current, scene.id, { snap: Number(e.target.value) })
              )
            }
          >
            {[...new Set([0, 0.1, 0.25, 0.5, 1, 2, scene.snap])]
              .toSorted((a, b) => a - b)
              .map((step) => (
                <option key={step} value={step}>
                  {step ? `${step} m` : "Off"}
                </option>
              ))}
          </select>
        </label>
        <span className={styles.grow} />
        <Menu
          label="Export the scene"
          items={[
            {
              label: "Download .glb for an engine",
              onSelect: () => void exportModel(false),
              disabled: busy || !scene.objects.length,
            },
            {
              label: "Save .glb to Files",
              onSelect: () => void exportModel(true),
              disabled: busy || !scene.objects.length,
            },
            {
              label: "Download positions as JSON",
              onSelect: () =>
                download(
                  `${safeName}.json`,
                  new Blob([sceneJson(w, scene)], { type: "application/json" })
                ),
            },
          ]}
        >
          {busy ? "Exporting…" : "Export ▾"}
        </Menu>
      </div>
      <div className={styles.body}>
        <div className={styles.main}>
          <div className={styles.stage}>
            <div
              ref={host}
              className={styles.three3d}
              data-keys
              tabIndex={0}
              role="application"
              aria-label={`${scene.name}. Arrow keys move the selected object.`}
              onPointerDown={(e) => {
                press.current = {
                  x: e.clientX,
                  y: e.clientY,
                  gizmo: !!engine.current?.gizmo.axis,
                }
              }}
              onPointerUp={pick}
            >
              {markers.map((marker) => (
                <span
                  key={marker.id}
                  ref={(element) => {
                    if (element) labels.current.set(marker.id, element)
                    else labels.current.delete(marker.id)
                  }}
                  className={styles.markerLabel}
                  style={{ "--marker": marker.color } as CSSProperties}
                >
                  {marker.name}
                </span>
              ))}
            </div>
            {failed && (
              <p className={styles.message} role="alert">
                This browser could not start 3D graphics (WebGL).
              </p>
            )}
            <span className={styles.readout} ref={readout} aria-hidden="true" />
          </div>
        </div>
        <aside className={styles.side}>
          <Section title="Add">
            <div className={styles.shapes}>
              {BASIC_SHAPES.map((shape) => (
                <button
                  key={shape}
                  onClick={() => add(shape)}
                  title={
                    shape === "marker"
                      ? "A named spot: a spawn point, a trigger, an exit"
                      : undefined
                  }
                >
                  {SHAPE_NAMES[shape]}
                </button>
              ))}
            </div>
            <select
              aria-label="Add a model or picture"
              value=""
              disabled={!usable.length}
              onChange={(e) => {
                const file = usable.find((f) => f.id === e.target.value)
                if (file) add(file)
              }}
            >
              <option value="">
                {usable.length
                  ? "Model or picture…"
                  : "No models in Assets yet"}
              </option>
              {usable.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </Section>
          {object ? (
            <Section title={SHAPE_NAMES[object.shape]}>
              <div className={styles.item}>
                <TextField
                  key={object.id}
                  label="Name"
                  required
                  value={object.name}
                  onSave={(name) => update({ name })}
                />
                {object.color && (
                  <input
                    type="color"
                    aria-label="Color"
                    value={object.color}
                    onChange={(e) => update({ color: e.target.value })}
                  />
                )}
              </div>
              {vector("Place", "position", scene.snap || 0.1)}
              {vector("Turn", "rotation", 15)}
              {vector("Size", "scale", scene.snap || 0.1)}
              <div className={styles.row}>
                <button onClick={duplicate} title="Ctrl+D">
                  Duplicate
                </button>
                {object.fileId && (
                  <button onClick={() => onOpenFile(object.fileId!)}>
                    Open file
                  </button>
                )}
                <button className={styles.danger} onClick={remove}>
                  Delete
                </button>
              </div>
            </Section>
          ) : (
            <Section title="Scene">
              <TextField
                key={scene.id}
                label="Name of the scene"
                required
                value={scene.name}
                onSave={(name) =>
                  change((current) => updateScene(current, scene.id, { name }))
                }
              />
              <p>
                One square is a metre. Drag to look around, right-drag to move,
                scroll to zoom, and click something to change it.
              </p>
            </Section>
          )}
          <Section title="Player size">
            <div className={styles.row}>
              <label className={styles.check}>
                <input
                  type="checkbox"
                  checked={scene.player.shown}
                  onChange={(e) =>
                    change((current) =>
                      updateScene(current, scene.id, {
                        player: { ...scene.player, shown: e.target.checked },
                      })
                    )
                  }
                />
                Show
              </label>
              <span className={styles.grow} />
              <NumberField
                hideLabel
                label="Height of the player in metres"
                min={0.1}
                max={50}
                step={0.1}
                value={scene.player.height}
                onChange={(height) =>
                  change((current) =>
                    updateScene(current, scene.id, {
                      player: { ...scene.player, height },
                    })
                  )
                }
              />
              <small>m tall</small>
            </div>
          </Section>
          <Section title="Objects" count={scene.objects.length}>
            {scene.objects.length > 0 && (
              <ul className={styles.sceneObjects}>
                {scene.objects.map((o) => (
                  <li key={o.id}>
                    <button
                      aria-pressed={selected === o.id}
                      onClick={() => setSelected(o.id)}
                      onDoubleClick={() => frame(false)}
                    >
                      <i style={{ background: o.color }} />
                      <span>{o.name}</span>
                      <small>{SHAPE_NAMES[o.shape]}</small>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Section>
          <div className={styles.section}>
            <button
              className={styles.danger}
              onClick={() => {
                if (
                  change(
                    (current) => deleteScene(current, scene.id),
                    `Deleted "${scene.name}". Ctrl+Z brings it back.`
                  )
                )
                  onScene(null)
              }}
            >
              Delete scene
            </button>
          </div>
        </aside>
      </div>
    </section>
  )
}
