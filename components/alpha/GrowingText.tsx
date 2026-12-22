"use client"

// Text that is edited where it stands: it looks like plain text, takes a caret
// when clicked, and is always as tall as what is in it.
import { useLayoutEffect, useRef, type ComponentProps } from "react"

export default function GrowingText({
  value,
  onText,
  onEnter,
  ...rest
}: Omit<ComponentProps<"textarea">, "value" | "onChange" | "ref"> & {
  value: string
  onText: (text: string) => void
  /** Enter does this instead of starting a line (Shift+Enter still does). */
  onEnter?: (box: HTMLTextAreaElement) => void
}) {
  const box = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const fit = () => {
      el.style.height = "0"
      el.style.height = `${el.scrollHeight}px`
    }
    fit()
    let width = el.clientWidth
    const watch = new ResizeObserver(() => {
      if (el.clientWidth === width) return
      width = el.clientWidth
      fit()
    })
    watch.observe(el)
    return () => watch.disconnect()
  }, [value])
  return (
    <textarea
      rows={1}
      {...rest}
      ref={box}
      value={value}
      onChange={(e) => onText(e.target.value)}
      onKeyDown={(e) => {
        if (
          onEnter &&
          e.key === "Enter" &&
          !e.shiftKey &&
          !e.nativeEvent.isComposing
        ) {
          e.preventDefault()
          onEnter(e.currentTarget)
        }
        rest.onKeyDown?.(e)
      }}
    />
  )
}
