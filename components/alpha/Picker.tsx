"use client"

// A button that opens a short list to switch things on and off in, such as
// the labels of a ticket. Typing narrows it, or names something new.
import { useEffect, useRef, useState, type ReactNode } from "react"
import Icon from "./Icon"
import { openList } from "./Menu"
import styles from "./ticket.module.css"

export type Choice = { id: string; name: string; color?: string; on: boolean }

export default function Picker({
  label,
  children,
  className,
  choices,
  onToggle,
  onCreate,
  placeholder,
}: {
  label: string
  children: ReactNode
  className?: string
  choices: Choice[]
  onToggle: (id: string, on: boolean) => void
  /** Makes what was typed when nothing is called that. */
  onCreate?: (name: string) => void
  placeholder: string
}) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null)
  const [typed, setTyped] = useState("")
  const button = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const open = at !== null
  useEffect(() => {
    if (!open || !list.current) return
    openList(list.current)
    list.current.querySelector("input")?.focus()
    const close = (event: Event) => {
      const target = event.target as Node
      if (list.current?.contains(target) || button.current?.contains(target))
        return
      setAt(null)
    }
    document.addEventListener("pointerdown", close, true)
    window.addEventListener("scroll", close, true)
    return () => {
      document.removeEventListener("pointerdown", close, true)
      window.removeEventListener("scroll", close, true)
    }
  }, [open])
  const word = typed.trim().toLowerCase()
  const shown = choices.filter((c) => c.name.toLowerCase().includes(word))
  const isNew =
    !!onCreate && !!word && !choices.some((c) => c.name.toLowerCase() === word)
  return (
    <>
      <button
        ref={button}
        type="button"
        className={className}
        aria-label={label}
        title={label}
        aria-expanded={open}
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect()
          setTyped("")
          setAt(open ? null : { x: box.left, y: box.bottom + 4 })
        }}
      >
        {children}
      </button>
      {at && (
        <div
          ref={list}
          popover="manual"
          className={styles.picker}
          role="group"
          aria-label={label}
          style={{ left: at.x, top: at.y }}
          onKeyDown={(e) => {
            if (e.key !== "Escape") return
            e.preventDefault()
            e.stopPropagation()
            setAt(null)
            button.current?.focus()
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault()
              e.stopPropagation()
              if (isNew) onCreate(typed.trim())
              else if (word && shown[0]) onToggle(shown[0].id, !shown[0].on)
              setTyped("")
            }}
          >
            <input
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder={placeholder}
              aria-label={placeholder}
            />
          </form>
          {shown.map((c) => (
            <button
              key={c.id}
              type="button"
              aria-pressed={c.on}
              onClick={() => onToggle(c.id, !c.on)}
            >
              {c.color && <i style={{ background: c.color }} />}
              <span>{c.name}</span>
              {c.on && <Icon name="check" size={14} />}
            </button>
          ))}
          {isNew && (
            <button
              type="button"
              onClick={() => {
                onCreate(typed.trim())
                setTyped("")
              }}
            >
              <Icon name="plus" size={14} />
              <span>{typed.trim()}</span>
            </button>
          )}
        </div>
      )}
    </>
  )
}
