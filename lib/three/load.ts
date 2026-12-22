"use client"

// Loads the workspace's 3D models with three.js and draws their thumbnails.
// Only imported on demand (the Assets and Scene views), so three.js is not
// part of the page until someone looks at something in 3D.
import * as THREE from "three"
import type { ModelFacts, Vec3 } from "@/lib/assets"
import type { Workspace } from "@/lib/alpha"
import { fileKind, folderTree, type FileEntry } from "@/lib/files"
import { blobUrl, getBlob } from "@/lib/file-store"

export type LoadedModel = {
  object: THREE.Object3D
  animations: THREE.AnimationClip[]
  facts: ModelFacts
  /** Files it refers to that are not beside it. */
  missing: string[]
}

const extension = (name: string) => name.split(".").pop()!.toLowerCase()
const baseName = (path: string) =>
  decodeURIComponent(path.split(/[\\/]/).pop() ?? "").toLowerCase()

/**
 * The files a model may refer to by name: the pictures, buffers and materials
 * in its folder and the ones inside it, or beside it one level up (a
 * `Textures` folder next to `Models`).
 */
function neighbours(w: Pick<Workspace, "files" | "folders">, file: FileEntry) {
  const parent = (w.folders ?? []).find((f) => f.id === file.folder)?.parent
  const near = file.folder
    ? folderTree(w, file.folder)
    : new Set<string | undefined>([undefined])
  const around = parent ? folderTree(w, parent) : near
  const refers = (f: FileEntry) =>
    f.id !== file.id &&
    (fileKind(f.mime, f.name) === "image" || /\.(bin|mtl)$/i.test(f.name))
  const all = (w.files ?? []).filter(refers)
  return [
    ...all.filter((f) => near.has(f.folder!)),
    ...all.filter(
      (f) => f.folder && !near.has(f.folder) && around.has(f.folder)
    ),
  ]
}

/** What is in a model: triangles, materials, size. */
function measure(
  object: THREE.Object3D,
  animations: THREE.AnimationClip[]
): ModelFacts {
  let triangles = 0
  let vertices = 0
  const materials = new Set<THREE.Material>()
  object.traverse((child) => {
    const mesh = child as THREE.Mesh
    if (!mesh.isMesh) return
    const positions = mesh.geometry.getAttribute("position")
    if (!positions) return
    vertices += positions.count
    triangles += (mesh.geometry.index?.count ?? positions.count) / 3
    for (const material of [mesh.material].flat()) materials.add(material)
  })
  const size = new THREE.Box3()
    .setFromObject(object)
    .getSize(new THREE.Vector3())
  return {
    triangles: Math.round(triangles),
    vertices,
    materials: materials.size,
    size: size.toArray().map((n) => Math.round(n * 1000) / 1000) as Vec3,
    animations: animations.map((clip, i) => clip.name || `Animation ${i + 1}`),
  }
}

/** Reads a model file. Throws with a message fit to show. */
export async function loadModel(
  w: Pick<Workspace, "files" | "folders">,
  file: FileEntry
): Promise<LoadedModel> {
  const blob = await getBlob(file.blob)
  if (!blob)
    throw new Error(
      file.disk
        ? "This model is in your project folder. Reconnect the folder in Files to see it."
        : "This model was imported on another device, so its contents are not here."
    )
  const type = extension(file.name)
  const data = await blob.arrayBuffer()

  // Anything the model asks for by name is looked up among the files near it.
  // A self-contained file asks for nothing, so nothing is opened for it.
  const near = neighbours(w, file)
  const urls = new Map<string, string>()
  if (type !== "glb" && type !== "stl" && type !== "ply")
    await Promise.all(
      near.slice(0, 200).map(async (f) => {
        const url = await blobUrl(f.blob)
        const name = f.name.toLowerCase()
        if (url && !urls.has(name)) urls.set(name, url)
      })
    )
  const missing = new Set<string>()
  const manager = new THREE.LoadingManager()
  // A 1×1 grey pixel in place of a picture that is not there.
  const blank =
    "data:image/gif;base64,R0lGODlhAQABAIAAAJmZmf///yH5BAAAAAAALAAAAAABAAEAAAICRAEAOw=="
  manager.setURLModifier((url) => {
    if (/^(data|blob):/.test(url)) return url
    const name = baseName(url)
    const found = urls.get(name)
    if (found) return found
    missing.add(name)
    return /\.bin$/i.test(name) ? url : blank
  })
  // Some loaders return before their pictures are in, which would leave them
  // out of a thumbnail. A model without pictures never starts waiting.
  let waiting = false
  let wake = () => {}
  manager.onStart = () => (waiting = true)
  manager.onLoad = () => {
    waiting = false
    wake()
  }
  const settled = () =>
    new Promise<void>((resolve) => {
      if (!waiting) return resolve()
      wake = resolve
      setTimeout(resolve, 5000)
    })

  let object: THREE.Object3D
  let animations: THREE.AnimationClip[] = []
  const plain = (geometry: THREE.BufferGeometry) => {
    if (!geometry.getAttribute("normal")) geometry.computeVertexNormals()
    const colored = !!geometry.getAttribute("color")
    return new THREE.Mesh(
      geometry,
      new THREE.MeshStandardMaterial({
        color: colored ? "#ffffff" : "#b8bcc4",
        vertexColors: colored,
        roughness: 0.8,
      })
    )
  }
  try {
    if (type === "glb" || type === "gltf") {
      const [{ GLTFLoader }, { DRACOLoader }, { MeshoptDecoder }] =
        await Promise.all([
          import("three/examples/jsm/loaders/GLTFLoader.js"),
          import("three/examples/jsm/loaders/DRACOLoader.js"),
          import("three/examples/jsm/libs/meshopt_decoder.module.js"),
        ])
      const draco = new DRACOLoader()
      const loader = new GLTFLoader(manager)
      loader.setDRACOLoader(draco)
      loader.setMeshoptDecoder(MeshoptDecoder)
      const gltf = await loader.parseAsync(data, "")
      draco.dispose()
      object = gltf.scene
      animations = gltf.animations
    } else if (type === "fbx") {
      const { FBXLoader } =
        await import("three/examples/jsm/loaders/FBXLoader.js")
      const group = new FBXLoader(manager).parse(data, "")
      object = group
      animations = group.animations
      await settled()
    } else if (type === "obj") {
      const [{ OBJLoader }, { MTLLoader }] = await Promise.all([
        import("three/examples/jsm/loaders/OBJLoader.js"),
        import("three/examples/jsm/loaders/MTLLoader.js"),
      ])
      const text = new TextDecoder().decode(data)
      const loader = new OBJLoader(manager)
      const library = /^mtllib\s+(.+)$/m.exec(text)?.[1].trim()
      const material =
        library && near.find((f) => f.name.toLowerCase() === baseName(library))
      if (library && !material) missing.add(baseName(library))
      if (material) {
        const source = await (await getBlob(material.blob))?.text()
        if (source) {
          const materials = new MTLLoader(manager).parse(source, "")
          materials.preload()
          loader.setMaterials(materials)
        }
      }
      object = loader.parse(text)
      await settled()
    } else if (type === "stl") {
      const { STLLoader } =
        await import("three/examples/jsm/loaders/STLLoader.js")
      object = plain(new STLLoader().parse(data))
      // STL files are drawn with z up.
      object.rotation.x = -Math.PI / 2
    } else if (type === "ply") {
      const { PLYLoader } =
        await import("three/examples/jsm/loaders/PLYLoader.js")
      object = plain(new PLYLoader().parse(data))
    } else throw new Error(`.${type} models cannot be shown yet.`)
  } catch (error) {
    if (missing.size)
      throw new Error(
        `This model needs ${[...missing].join(", ")}. Import ${missing.size === 1 ? "it" : "them"} into the same folder.`
      )
    throw new Error(
      `This model could not be read${error instanceof Error && error.message ? `: ${error.message}` : "."}`
    )
  }
  object.updateMatrixWorld(true)
  return {
    object,
    animations,
    facts: measure(object, animations),
    missing: [...missing],
  }
}

/** Frees what a model holds on the graphics card. */
export function disposeObject(object: THREE.Object3D) {
  object.traverse((child) => {
    const mesh = child as THREE.Mesh
    mesh.geometry?.dispose()
    for (const material of [mesh.material ?? []].flat()) {
      for (const value of Object.values(material))
        if (value instanceof THREE.Texture) value.dispose()
      material.dispose()
    }
  })
}

/**
 * A grid of one-unit squares on the floor. Every square has its own lines:
 * some graphics drivers drop a long line whole when one end is behind you.
 */
export function floorGrid(size: number, opacity: number) {
  const points: number[] = []
  const half = size / 2
  for (let line = -half; line <= half; line++)
    for (let at = -half; at < half; at++)
      points.push(line, 0, at, line, 0, at + 1, at, 0, line, at + 1, 0, line)
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(points, 3))
  return new THREE.LineSegments(
    geometry,
    new THREE.LineBasicMaterial({
      color: "#8a8f98",
      transparent: true,
      opacity,
      depthWrite: false,
    })
  )
}

/** Soft light from everywhere and one from the front, as in a photo booth. */
export function addLights(scene: THREE.Scene) {
  const sky = new THREE.HemisphereLight("#ffffff", "#6b7280", 2.2)
  const key = new THREE.DirectionalLight("#ffffff", 2.4)
  key.position.set(4, 8, 6)
  const back = new THREE.DirectionalLight("#ffffff", 0.8)
  back.position.set(-5, 3, -6)
  scene.add(sky, key, back)
}

/** Puts a camera where all of an object is in view. */
export function frameObject(
  camera: THREE.PerspectiveCamera,
  object: THREE.Object3D,
  direction = new THREE.Vector3(0.7, 0.45, 1)
) {
  const box = new THREE.Box3().setFromObject(object)
  if (box.isEmpty())
    box.set(new THREE.Vector3(-1, 0, -1), new THREE.Vector3(1, 2, 1))
  const sphere = box.getBoundingSphere(new THREE.Sphere())
  const radius = sphere.radius || 1
  const half = THREE.MathUtils.degToRad(camera.fov / 2)
  const narrow = Math.min(half, Math.atan(Math.tan(half) * camera.aspect))
  camera.position
    .copy(sphere.center)
    .addScaledVector(
      direction.clone().normalize(),
      (radius / Math.sin(narrow)) * 1.05
    )
  camera.near = radius / 100
  camera.far = radius * 100
  camera.updateProjectionMatrix()
  camera.lookAt(sphere.center)
  return { center: sphere.center, radius }
}

/** A small picture of a model on a transparent background. */
export async function renderThumb(
  model: LoadedModel,
  size = 256
): Promise<Blob | null> {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  try {
    renderer.setSize(size, size, false)
    const scene = new THREE.Scene()
    addLights(scene)
    // Borrowed: the object may already be on screen in the viewer.
    const home = model.object.parent
    scene.add(model.object)
    const camera = new THREE.PerspectiveCamera(35, 1)
    frameObject(camera, model.object)
    renderer.render(scene, camera)
    const picture = new Promise<Blob | null>((resolve) =>
      renderer.domElement.toBlob(resolve, "image/webp", 0.85)
    )
    if (home) home.add(model.object)
    else scene.remove(model.object)
    return await picture
  } finally {
    renderer.dispose()
    renderer.forceContextLoss()
  }
}
