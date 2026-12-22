// Every symbol in the workspace, drawn here rather than typed: a character like
// a triangle or a fullwidth plus is missing from many fonts, and shows up as a
// box on some systems. These are our own drawings, on a 24 by 24 grid.
const paths = {
  select: "M4 3v16l5-5 4 7 3-2-4-6h7z",
  eraser: "m3 14 10-11 8 8-10 10H9zM8 9l8 8M11 21h10",
  pen: "m15 4 5 5M4 20l4-1L20 7a2 2 0 0 0-3-3L5 16z",
  hand: "M8 12V6a2 2 0 0 1 4 0v6-8a2 2 0 0 1 4 0v8-5a2 2 0 0 1 4 0v9c0 4-3 6-6 6h-1c-2 0-4-1-5-3l-5-6a2 2 0 0 1 3-2l2 2",
  sticky: "M4 3h16v12l-5 6H4zM14 21v-7h6",
  kanban: "M3 4h18v16H3zM9 4v16M15 4v16M5 8h2M11 8h2M17 8h2M5 12h2M11 12h2",
  arrow: "M4 19 20 5M10 5h10v10",
  document: "M5 3h9l5 5v13H5zM14 3v6h5M8 13h8M8 17h8",
  text: "M5 7V4h14v3M12 4v16M9 20h6",
  video: "M3 5h18v14H3zM10 9l5 3-5 3z",
  file: "M6 3h8l5 5v13H6zM14 3v5h5M9 17l3-4 2 2 2-3",
  link: "M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1",
  undo: "M9 4 3 10l6 6M3 10h11a6 6 0 0 1 6 6v4",
  lock: "M7 10V7a5 5 0 0 1 10 0v3M5 10h14v11H5zM12 14v3",
  unlock: "M7 10V7a5 5 0 0 1 10-1M5 10h14v11H5zM12 14v3",
  delete: "M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7",
  grip: "M9 5h.01M15 5h.01M9 12h.01M15 12h.01M9 19h.01M15 19h.01",
  open: "M14 4h6v6M20 4l-9 9M18 14v6H4V6h6",
  plus: "M12 5v14M5 12h14",
  close: "M6 6l12 12M18 6 6 18",
  minus: "M5 12h14",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  menu: "M4 7h16M4 12h16M4 17h16",
  check: "m5 12.5 4.5 4.5L19 7.5",
  search: "M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13M15.5 15.5 20 20",
  down: "m6 9 6 6 6-6",
  up: "m6 15 6-6 6 6",
  left: "m15 6-6 6 6 6",
  right: "m9 6 6 6-6 6",
  back: "M20 12H4M10 6l-6 6 6 6",
  forward: "M4 12h16M14 6l6 6-6 6",
  arrowDown: "M12 4v16M6 14l6 6 6-6",
  arrowUp: "M12 20V4M6 10l6-6 6 6",
  bothWays: "M3 12h18M7 8l-4 4 4 4M17 8l4 4-4 4",
  line: "M3 12h18",
  columns: "M4 4h16v16H4zM12 4v16",
  rows: "M4 4h16v16H4zM4 12h16",
  play: "M8 5v14l11-7z",
  pause: "M9 5v14M15 5v14",
  comment: "M4 5h16v12h-9l-5 4v-4H4z",
  clip: "m20 11-8.5 8.5a5 5 0 0 1-7-7L13 4a3.4 3.4 0 0 1 5 5l-8.5 8.5a1.7 1.7 0 0 1-2.5-2.5L14.5 7.5",
  checklist: "m3 6 2 2 3-4M3 16l2 2 3-4M12 6h9M12 16h9",
  tag: "M4 4h8l8 8-8 8-8-8zM8 8h.01",
  feature: "M12 3 21 12l-9 9-9-9z",
  send: "M12 19V5M6 11l6-6 6 6",
  copy: "M9 9h11v11H9zM15 9V4H4v11h5",
  people: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M3 20a6 6 0 0 1 12 0M16 4.5a3.5 3.5 0 0 1 0 6M18 14.5a6 6 0 0 1 3 5.5",
  image: "M4 4h16v16H4zM4 17l5-5 4 4 3-3 4 4M15.5 8.5h.01",
  cube: "m12 3 8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9",
  sound: "M9 18V6l11-2v12M9 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0M20 16a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0",
  lines: "M5 6h14M5 10h14M5 14h14M5 18h8",
  other: "M12 4 20 12l-8 8-8-8z",
  swap: "M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4",
  bullets: "M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01",
  alignLeft: "M4 6h16M4 12h10M4 18h13",
  alignCenter: "M4 6h16M7 12h10M5.5 18h13",
  alignRight: "M4 6h16M10 12h10M7 18h13",
  redo: "M15 4l6 6-6 6M21 10H10a6 6 0 0 0-6 6v4",
  rename: "M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16zM13 7l4 4",
  download: "M12 4v11M7 11l5 5 5-5M4 20h16",
  upload: "M12 16V5M7 9l5-5 5 5M4 20h16",
  circle: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16",
  done: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16M8.5 12.5l2.5 2.5 4.5-5",
  locate: "M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10M12 3v4M12 17v4M3 12h4M17 12h4",
  exit: "M14 4H5v16h9M10 12h11M17 8l4 4-4 4",
  pin: "M12 21s7-6 7-11a7 7 0 0 0-14 0c0 5 7 11 7 11M12 10h.01",
}
export type IconName = keyof typeof paths
const DOTS = new Set(["grip", "more", "bullets"])

export default function Icon({
  name,
  size = 18,
  className,
}: {
  name: IconName
  size?: number | string
  className?: string
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={DOTS.has(name) ? 2.6 : name === "pause" ? 3 : 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d={paths[name]} />
    </svg>
  )
}
