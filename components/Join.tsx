"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { ask, comeBackTo, sharedHref } from "@/lib/shared-client"
import { WireError } from "@/lib/shared-room"
import { Button } from "@/components/ui/button"

type Invite = { id: string; name: string; role: string; by: string | null }

/** Where an invite link leads. */
export default function Join({ token }: { token: string }) {
  const router = useRouter()
  const [invite, setInvite] = useState<Invite | null>(null)
  const [signedOut, setSignedOut] = useState(false)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)

  const failed = useCallback((error: unknown) => {
    if (error instanceof WireError && error.status === 401) setSignedOut(true)
    else
      setError(
        error instanceof WireError
          ? error.message
          : "Could not reach the server. Reload to try again."
      )
  }, [])
  useEffect(() => {
    let current = true
    ask<Invite>("/join", "PUT", { token }).then(
      (found) => current && setInvite(found),
      (error) => current && failed(error)
    )
    return () => {
      current = false
    }
  }, [token, failed])

  const join = async () => {
    setBusy(true)
    setError("")
    try {
      const { id } = await ask<{ id: string }>("/join", "POST", { token })
      router.replace(sharedHref(id))
    } catch (error) {
      failed(error)
      setBusy(false)
    }
  }

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="text-xl">
        {signedOut
          ? "You are invited to a workspace"
          : invite
            ? `Join “${invite.name}”`
            : error
              ? "This invite did not open"
              : "Opening the invite…"}
      </h1>
      {error && <p role="alert">{error}</p>}
      {signedOut ? (
        <>
          <p className="text-muted-foreground">
            Sign in or make an account to join it.
          </p>
          <Button asChild>
            <Link
              href="/auth/sign-in"
              onClick={() => comeBackTo(`/join/${token}`)}
            >
              Sign in
            </Link>
          </Button>
        </>
      ) : (
        invite && (
          <>
            <p className="text-muted-foreground">
              {invite.by ? `${invite.by} invited you. ` : ""}
              {invite.role === "viewer"
                ? "You will be able to view it."
                : "You will be able to edit it, and changes show up live."}
            </p>
            <Button disabled={busy} onClick={() => void join()}>
              {busy ? "Joining…" : "Join workspace"}
            </Button>
          </>
        )
      )}
      {error && (
        <Link className="underline" href="/alpha">
          Go to your workspace
        </Link>
      )}
    </main>
  )
}
