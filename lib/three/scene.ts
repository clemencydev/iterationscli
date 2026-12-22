"use client"

// Turns a scene's objects into three.js ones and exports them as a .glb an
// engine can open. Only imported with the Scene view.
import * as THREE from "three"
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js"
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js"
import type { Workspace } from "@/lib/alpha"
import type { FileEntry } from "@/lib/files"
import { blobUrl } from "@/lib/file-store"
import type { Scene, SceneObject, SceneShape } from "@/lib/scene"
import { loadModel } from "./load"

/** A shape one unit in size, standing on y = 0. */
function build(shape: SceneShape): THREE.BufferGeometry {
  if (shape === "sphere")
    return new THREE.SphereGeometry(0.5, 32, 20).translate(0, 0.5, 0)
  if (shape === "cylinder")
    return new THREE.CylinderGeometry(0.5, 0.5, 1, 32).translate(0, 0.5, 0)
  if (shape === "floor")
    return new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
  if (shape === "picture")
    return new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0)
  if (shape === "marker")
    return new THREE.OctahedronGeometry(0.22).translate(0, 0.22, 0)
  if (shape === "ramp") {
    // Rises towards -z, the way "forward" is in most engines.
    const side = new THREE.Shape([
      new THREE.Vector2(-0.5, 0),
      new THREE.Vector2(0.5, 0),
      new THREE.Vector2(0.5, 1),
    ])
    return new THREE.ExtrudeGeometry(side, { depth: 1, bevelEnabled: false })
      .translate(0, 0, -0.5)
      .rotateY(Math.PI / 2)
  }
  return new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)
}

const radians = (degrees: number) => THREE.MathUtils.degToRad(degrees)
const degrees = (radians: number) => THREE.MathUtils.radToDeg(radians)

/** Puts an object where the scene says it is. */
export function place(node: THREE.Object3D, object: SceneObject) {
  node.position.set(...object.position)
  node.rotation.set(
    radians(object.rotation[0]),
    radians(object.rotation[1]),
    radians(object.rotation[2])
  )
  node.scale.set(...object.scale)
  node.name = object.name
}

/** Where a node has been dragged to, as the scene stores it. */
export const placement = (node: THREE.Object3D) => ({
  position: node.position.toArray(),
  rotation: [
    degrees(node.rotation.x),
    degrees(node.rotation.y),
    degrees(node.rotation.z),
  ] as [number, number, number],
  scale: node.scale.toArray(),
})

// One of each, shared by everything of that shape.
const geometries = new Map<SceneShape, THREE.BufferGeometry>()
function geometry(shape: SceneShape) {
  let made = geometries.get(shape)
  if (!made) geometries.set(shape, (made = build(shape)))
  return made
}

function solid(shape: SceneShape, color: string) {
  const mesh = new THREE.Mesh(
    geometry(shape),
    new THREE.MeshStandardMaterial({
      color,
      roughness: 0.9,
      side: shape === "floor" ? THREE.DoubleSide : THREE.FrontSide,
    })
  )
  if (shape === "floor") {
    // Just under the things standing on it, so the two do not flicker.
    mesh.material.polygonOffset = true
    mesh.material.polygonOffsetFactor = 1
    mesh.material.polygonOffsetUnits = 1
  }
  return mesh
}

/** Shown for a model or picture until it has loaded, or if it cannot. */
const standIn = () => {
  const mesh = solid("box", "#7c8190")
  mesh.material.wireframe = true
  mesh.userData.standIn = true
  return mesh
}

type Models = Map<string, Promise<THREE.Object3D>>

function disposeMaterial(mesh: THREE.Mesh) {
  for (const material of [mesh.material].flat()) {
    for (const value of Object.values(material))
      if (value instanceof THREE.Texture) value.dispose()
    material.dispose()
  }
}

/**
 * The scene on screen. `sync` makes it match the saved scene and only touches
 * what changed, so dragging one box does not rebuild the rest.
 */
export class SceneStage {
  readonly root = new THREE.Group()
  private nodes = new Map<string, { node: THREE.Group; look: string }>()
  private models: Models = new Map()
  private loading = new Set<Promise<unknown>>()
  private gone = false
  private wake: () => void

  constructor(wake: () => void) {
    this.wake = wake
  }

  node(id: string) {
    return this.nodes.get(id)?.node
  }

  /** The scene object something under the pointer belongs to. */
  idOf(hit: THREE.Object3D): string | undefined {
    for (let at: THREE.Object3D | null = hit; at; at = at.parent)
      if (at.userData.sceneId) return at.userData.sceneId
  }

  sync(w: Pick<Workspace, "files" | "folders">, scene: Scene, held?: string) {
    const ids = new Set(scene.objects.map((o) => o.id))
    for (const [id, { node }] of this.nodes)
      if (!ids.has(id)) {
        node.removeFromParent()
        this.nodes.delete(id)
      }
    for (const object of scene.objects) {
      const file = object.fileId
        ? (w.files ?? []).find((f) => f.id === object.fileId)
        : undefined
      // What it looks like; its place is set separately.
      const look = `${object.shape}|${object.color ?? ""}|${file?.blob ?? ""}`
      let entry = this.nodes.get(object.id)
      if (!entry) {
        const node = new THREE.Group()
        node.userData.sceneId = object.id
        this.root.add(node)
        entry = { node, look: "" }
        this.nodes.set(object.id, entry)
      }
      if (entry.look !== look) {
        entry.look = look
        this.dress(
          entry.node,
          object,
          w,
          file,
          () => this.nodes.get(object.id)?.look === look
        )
      }
      if (object.id !== held) place(entry.node, object)
    }
    this.wake()
  }

  private dress(
    node: THREE.Group,
    object: SceneObject,
    w: Pick<Workspace, "files" | "folders">,
    file: FileEntry | undefined,
    current: () => boolean
  ) {
    const wear = (what: THREE.Object3D) => {
      for (const child of node.children)
        if (child.userData.own) disposeMaterial(child as THREE.Mesh)
      node.clear()
      node.add(what)
      what.traverse((child) => {
        child.castShadow = object.shape !== "marker"
        child.receiveShadow = true
      })
      this.wake()
    }
    if (object.shape !== "model" && object.shape !== "picture") {
      const mesh = solid(object.shape, object.color ?? "#8d99ae")
      mesh.userData.own = true
      return wear(mesh)
    }
    wear(standIn())
    if (!file) return
    const ready =
      object.shape === "model" ? this.model(w, file) : this.picture(file)
    this.loading.add(ready)
    ready.then(
      (made) => {
        if (current() && !this.gone)
          wear(object.shape === "model" ? clone(made) : made)
      },
      () => {
        // The stand-in stays; the Assets view says what is wrong with it.
      }
    )
  }

  /** Read once, however many times it is in the scene. */
  private model(w: Pick<Workspace, "files" | "folders">, file: FileEntry) {
    let made = this.models.get(file.blob)
    if (!made) {
      made = loadModel(w, file).then(({ object }) => {
        // Standing on its own base, with its middle where it is put.
        const box = new THREE.Box3().setFromObject(object)
        const middle = box.getCenter(new THREE.Vector3())
        object.position.x -= middle.x
        object.position.z -= middle.z
        object.position.y -= box.min.y
        const holder = new THREE.Group()
        holder.add(object)
        return holder
      })
      this.models.set(file.blob, made)
    }
    return made
  }

  private async picture(file: FileEntry) {
    const url = await blobUrl(file.blob)
    if (!url) throw new Error("not here")
    const texture = await new THREE.TextureLoader().loadAsync(url)
    texture.colorSpace = THREE.SRGBColorSpace
    if (
      file.asset?.sprite ||
      Math.max(file.width ?? 999, file.height ?? 999) <= 128
    ) {
      texture.magFilter = THREE.NearestFilter
      texture.generateMipmaps = false
      texture.minFilter = THREE.NearestFilter
    }
    return new THREE.Mesh(
      geometry("picture"),
      new THREE.MeshBasicMaterial({
        map: texture,
        alphaTest: 0.4,
        side: THREE.DoubleSide,
      })
    )
  }

  dispose() {
    this.gone = true
    this.root.traverse((child) => {
      const mesh = child as THREE.Mesh
      if (!mesh.isMesh) return
      mesh.geometry.dispose()
      disposeMaterial(mesh)
    })
  }

  /**
   * The scene as a .glb: every object a named node. Markers are nodes with
   * nothing in them, which is how engines read spawn points and triggers.
   */
  async export(scene: Scene): Promise<{ blob: Blob; left: string[] }> {
    await Promise.allSettled(this.loading)
    /** Objects whose file could not be read: they go out as empty nodes. */
    const left: string[] = []
    const out = new THREE.Scene()
    out.name = scene.name
    for (const object of scene.objects) {
      const made = this.node(object.id)
      const empty = !made || made.children.some((c) => c.userData.standIn)
      if (empty) left.push(object.name)
      const node =
        object.shape === "marker" || empty ? new THREE.Group() : clone(made)
      // What was inside was marked for this view only.
      node.traverse((child) => (child.userData = {}))
      node.userData = { shape: object.shape }
      place(node, object)
      out.add(node)
    }
    const data = await new GLTFExporter().parseAsync(out, { binary: true })
    return {
      blob: new Blob([data as ArrayBuffer], { type: "model/gltf-binary" }),
      left,
    }
  }
}

/** A capsule with a nose: how big the player is and which way it looks. */
export function playerFigure() {
  const material = new THREE.MeshStandardMaterial({
    color: "#3b9eff",
    roughness: 0.6,
    transparent: true,
    opacity: 0.85,
  })
  const group = new THREE.Group()
  // One unit tall; scaled to the player's height.
  const body = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.16, 0.68, 6, 20),
    material
  )
  body.position.y = 0.5
  const nose = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 0.12), material)
  nose.position.set(0, 0.86, -0.18)
  group.add(body, nose)
  return group
}
