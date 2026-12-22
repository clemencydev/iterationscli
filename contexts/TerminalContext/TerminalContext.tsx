"use client"

import { createContext, useCallback, useEffect, useState } from "react"
import type { TerminalContextValue } from "@/types/terminal"
import dynamic from "next/dynamic"
import { usePathname, useRouter } from "next/navigation"

// The terminal detects the device shell using browser APIs at mount.
const EntryTerminal = dynamic(() => import("@/components/EntryTerminal"), { ssr: false })

export const TerminalContext = createContext<TerminalContextValue>({
  history: "",
  active: false,
})

export default function TerminalContextProvider({
  children,
}: {
  children: React.ReactNode
}) {
  const signIn = usePathname() === "/auth/sign-in"
  const router = useRouter()
  const [terminalState, setTerminalState] = useState<TerminalContextValue>({
    active: false,
    history: "",
  })
  const [history, setHistory] = useState<string[]>([])
  const changeTerminalActive = useCallback((active?: boolean) => {
    if (signIn) {
      if (!active) router.replace("/")
      return
    }
    setTerminalState((prev) => ({ ...prev, active: active ?? !prev.active }))
  }, [router, signIn])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.repeat ||
        event.metaKey ||
        event.altKey
      )
        return
      if (event.ctrlKey && event.key.toLowerCase() === "y") {
        event.preventDefault()
        changeTerminalActive()
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [changeTerminalActive])

  return (
    <TerminalContext.Provider
      value={{
        ...terminalState,
        active: signIn || terminalState.active,
        history: history.join("\n"),
        changeTerminalActive,
      }}
    >
      {(signIn || terminalState.active) && (
        <EntryTerminal
          key={signIn ? "login" : "menu"}
          startAtLogin={signIn}
          close={() => changeTerminalActive(false)}
          history={history}
          remember={(command) =>
            setHistory((prev) => [...prev, command].slice(-100))
          }
        />
      )}
      {children}
    </TerminalContext.Provider>
  )
}
