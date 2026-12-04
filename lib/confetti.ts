// A burst of confetti over the whole page, drawn on a throwaway canvas that
// ignores the pointer and removes itself when the last piece has fallen.

type Piece = {
  x: number
  y: number
  vx: number
  vy: number
  size: number
  color: string
  spin: number
  angle: number
  shape: "rect" | "circle"
}

const COLORS = ["#ff5e7e", "#ffbf69", "#b7f76b", "#5ec8ff", "#c4a1ff", "#ffe66d"]
let canvas: HTMLCanvasElement | null = null
let pieces: Piece[] = []
let frame = 0

/**
 * Throws confetti. `size` scales the burst: 1 for a ticket, more for a column
 * or the whole board. `accent` mixes the workspace's own color in.
 */
export function confetti({
  size = 1,
  accent,
  force = false,
}: {
  size?: number
  accent?: string
  /** Throw it even when the device asks for reduced motion (a test). */
  force?: boolean
} = {}) {
  if (typeof window === "undefined") return
  if (!force && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches)
    return
  const colors = accent ? [...COLORS, accent, accent] : COLORS
  const width = window.innerWidth
  const height = window.innerHeight
  const count = Math.round(90 * Math.min(size, 3))
  // Two cannons from the bottom corners, and a shower from the top for big ones.
  for (let i = 0; i < count; i++) {
    const left = i % 2 === 0
    const fromTop = size > 1 && i % 3 === 0
    const speed = 9 + Math.random() * 9
    const angle = fromTop
      ? Math.PI / 2 + (Math.random() - 0.5) * 0.6
      : (left ? -Math.PI / 3 : (-2 * Math.PI) / 3) + (Math.random() - 0.5) * 0.7
    pieces.push({
      x: fromTop ? Math.random() * width : left ? 0 : width,
      y: fromTop ? -10 : height,
      vx: Math.cos(angle) * speed * (fromTop ? 0.3 : 1),
      vy: Math.sin(angle) * speed * (fromTop ? 0.3 : 1.35),
      size: 5 + Math.random() * 6,
      color: colors[Math.floor(Math.random() * colors.length)],
      spin: (Math.random() - 0.5) * 0.4,
      angle: Math.random() * Math.PI,
      shape: Math.random() < 0.7 ? "rect" : "circle",
    })
  }
  if (!canvas) {
    canvas = document.createElement("canvas")
    canvas.setAttribute("aria-hidden", "true")
    Object.assign(canvas.style, {
      position: "fixed",
      inset: "0",
      width: "100vw",
      height: "100vh",
      pointerEvents: "none",
      zIndex: "2147483647",
    })
    document.body.appendChild(canvas)
  }
  if (!frame) frame = requestAnimationFrame(draw)
}

function draw() {
  if (!canvas) return
  const ratio = window.devicePixelRatio || 1
  const width = window.innerWidth
  const height = window.innerHeight
  if (canvas.width !== width * ratio || canvas.height !== height * ratio) {
    canvas.width = width * ratio
    canvas.height = height * ratio
  }
  const ctx = canvas.getContext("2d")
  if (!ctx) return stop()
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
  ctx.clearRect(0, 0, width, height)
  pieces = pieces.filter((p) => p.y < height + 20 && p.x > -40 && p.x < width + 40)
  for (const p of pieces) {
    p.vy += 0.28
    p.vx *= 0.985
    p.vy *= 0.985
    p.x += p.vx + Math.sin(p.angle) * 0.6
    p.y += p.vy
    p.angle += p.spin
    ctx.save()
    ctx.translate(p.x, p.y)
    ctx.rotate(p.angle)
    ctx.fillStyle = p.color
    if (p.shape === "rect") {
      // Flutter: the paper turns, so its width seems to change.
      ctx.fillRect(-p.size / 2, -p.size / 4, p.size * Math.cos(p.angle * 2), p.size / 2)
    } else {
      ctx.beginPath()
      ctx.arc(0, 0, p.size / 3, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.restore()
  }
  if (pieces.length) frame = requestAnimationFrame(draw)
  else stop()
}

function stop() {
  frame = 0
  pieces = []
  canvas?.remove()
  canvas = null
}
