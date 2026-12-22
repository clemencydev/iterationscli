"use client"

// Small pieces the game views (Assets, Feature map, Scene, Balance) share.
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ReactNode,
} from "react"
import type { Workspace } from "@/lib/alpha"
import styles from "./game.module.css"

export type Change = (
  fn: (current: Workspace) => Workspace,
  message?: string
) => boolean

export function Section({
  title,
  count,
  children,
}: {
  title: string
  count?: ReactNode
  children: ReactNode
}) {
  return (
    <div className={styles.section}>
      <h2>
        {title}
        {count !== undefined && <small>{count}</small>}
      </h2>
      {children}
    </div>
  )
}

/**
 * A number that can be typed or stepped. Half-typed values ("", "-") stay in
 * the field and are dropped when it loses focus.
 */
export function NumberField({
  label,
  value,
  onChange,
  min = -Infinity,
  max = Infinity,
  step = 1,
  hideLabel,
  disabled,
}: {
  label: string
  value: number
  onChange: (value: number) => void
  min?: number
  max?: number
  step?: number
  hideLabel?: boolean
  disabled?: boolean
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const input = (
    <input
      type="number"
      aria-label={label}
      title={label}
      value={draft ?? String(value)}
      min={Number.isFinite(min) ? min : undefined}
      max={Number.isFinite(max) ? max : undefined}
      step={step}
      disabled={disabled}
      onChange={(e) => {
        setDraft(e.target.value)
        const next = e.target.valueAsNumber
        if (Number.isFinite(next) && next >= min && next <= max) onChange(next)
      }}
      onBlur={() => setDraft(null)}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur()
      }}
    />
  )
  if (hideLabel) return input
  return (
    <label className={styles.number}>
      <span aria-hidden="true">{label}</span>
      {input}
    </label>
  )
}

/** Text that is saved when the field is left, so half a name is never saved. */
export function TextField({
  label,
  value,
  onSave,
  placeholder,
  className,
  required,
}: {
  label: string
  value: string
  onSave: (value: string) => void
  placeholder?: string
  className?: string
  /** An empty value is dropped rather than saved. */
  required?: boolean
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const save = useEffectEvent(() => {
    if (draft !== null && draft !== value && (draft.trim() || !required))
      onSave(draft)
  })
  // Clicking something that replaces the field takes it away before it blurs.
  useEffect(() => () => save(), [])
  return (
    <input
      className={className}
      aria-label={label}
      title={label}
      placeholder={placeholder}
      value={draft ?? value}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft !== null && draft !== value && (draft.trim() || !required))
          onSave(draft)
        setDraft(null)
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur()
        if (e.key === "Escape") {
          e.stopPropagation()
          setDraft(null)
        }
      }}
    />
  )
}

/** A row of choices where one is on. */
export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: { value: T; label: ReactNode; title?: string }[]
  onChange: (value: T) => void
}) {
  return (
    <div className={styles.choice} role="group" aria-label={label}>
      {options.map((option) => (
        <button
          type="button"
          key={option.value}
          aria-pressed={value === option.value}
          title={option.title}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

/** The picture at a URL once it has loaded; null when it cannot be read. */
export function useImage(url: string | null | undefined) {
  const [state, setState] = useState<{
    url?: string
    image: HTMLImageElement | null
  }>({ image: null })
  useEffect(() => {
    if (!url) return
    let current = true
    const image = new Image()
    image.onload = () => current && setState({ url, image })
    image.onerror = () => current && setState({ url, image: null })
    image.src = url
    return () => {
      current = false
    }
  }, [url])
  return state.url === url && url ? state.image : undefined
}

/**
 * The size of an element in CSS pixels, kept current as it resizes: what to
 * give it as `ref`, the size, and a ref to the element itself. It may appear
 * later than the component does.
 */
export function useBox<T extends HTMLElement>() {
  const element = useRef<T | null>(null)
  const [box, setBox] = useState({ width: 0, height: 0 })
  const attach = useCallback((node: T | null) => {
    element.current = node
    if (!node) return
    const observer = new ResizeObserver(([entry]) =>
      setBox({
        width: Math.floor(entry.contentRect.width),
        height: Math.floor(entry.contentRect.height),
      })
    )
    observer.observe(node)
    return () => {
      observer.disconnect()
      element.current = null
    }
  }, [])
  return [attach, box, element] as const
}

/** Drawn, because some systems make a blue emoji of the ▶ character. */
export const PLAY = (
  <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
    <path d="M2 0.5L9 5L2 9.5Z" fill="currentColor" />
  </svg>
)

export const plural = (count: number, word: string) =>
  `${count.toLocaleString()} ${word}${count === 1 ? "" : "s"}`
