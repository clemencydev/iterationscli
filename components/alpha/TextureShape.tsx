"use client"

// A texture wrapped around a simple shape. Loaded on demand with three.js.
import { useEffect, useEffectEvent, useRef } from "react"
import * as THREE from "three"
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js"
import { addLights } from "@/lib/three/load"
import styles from "./game.module.css"

const SHAPES = {
  sphere: () => new THREE.SphereGeometry(1, 64, 48),
  cube: () => new THREE.BoxGeometry(1.5, 1.5, 1.5),
  plane: () => new THREE.PlaneGeometry(4, 4).rotateX(-Math.PI / 2),
}

export default function TextureShape({
  source,
  shape,
  tiles,
}: {
  source: HTMLCanvasElement
  shape: keyof typeof SHAPES
  tiles: number
}) {
  const host = useRef<HTMLDivElement>(null)
  const stage = useRef<{
    mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>
    renderer: THREE.WebGLRenderer
    wake: () => void
  } | null>(null)

  const dress = useEffectEvent(() => {
    const view = stage.current
    if (!view) return
    const texture = new THREE.CanvasTexture(source)
    texture.colorSpace = THREE.SRGBColorSpace
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping
    texture.repeat.set(shape === "sphere" ? tiles * 2 : tiles, tiles)
    texture.anisotropy = view.renderer.capabilities.getMaxAnisotropy()
    // Pixel art keeps its pixels up close.
    if (Math.max(source.width, source.height) <= 128)
      texture.magFilter = THREE.NearestFilter
    view.mesh.geometry.dispose()
    view.mesh.geometry = SHAPES[shape]()
    view.mesh.material.map?.dispose()
    view.mesh.material.map = texture
    view.mesh.material.needsUpdate = true
    view.wake()
  })

  useEffect(() => {
    const element = host.current
    if (!element) return
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio))
    element.append(renderer.domElement)
    const scene = new THREE.Scene()
    addLights(scene)
    const mesh = new THREE.Mesh<
      THREE.BufferGeometry,
      THREE.MeshStandardMaterial
    >(
      SHAPES.sphere(),
      new THREE.MeshStandardMaterial({
        roughness: 0.85,
        transparent: true,
        side: THREE.DoubleSide,
      })
    )
    scene.add(mesh)
    const camera = new THREE.PerspectiveCamera(40, 1, 0.05, 100)
    camera.position.set(1.6, 1.3, 3)
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.minDistance = 1.2
    controls.maxDistance = 12
    let dirty = true
    const wake = () => {
      dirty = true
    }
    controls.addEventListener("change", wake)
    const observer = new ResizeObserver(() => {
      const { clientWidth, clientHeight } = element
      if (!clientWidth || !clientHeight) return
      renderer.setSize(clientWidth, clientHeight, false)
      camera.aspect = clientWidth / clientHeight
      camera.updateProjectionMatrix()
      wake()
    })
    observer.observe(element)
    renderer.setAnimationLoop(() => {
      controls.update()
      if (!dirty) return
      dirty = false
      renderer.render(scene, camera)
    })
    stage.current = { mesh, renderer, wake }
    dress()
    return () => {
      stage.current = null
      observer.disconnect()
      controls.dispose()
      renderer.setAnimationLoop(null)
      mesh.geometry.dispose()
      mesh.material.map?.dispose()
      mesh.material.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      renderer.domElement.remove()
    }
  }, [])
  useEffect(() => dress(), [source, shape, tiles])

  return <div ref={host} className={styles.three3d} />
}
