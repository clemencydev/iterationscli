"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { initialWorkspace, type Workspace } from "@/lib/alpha"
import {
  ask,
  comeBackTo,
  sharedHref,
  wire,
  type Member,
  type SharedWorkspace,
} from "@/lib/shared-client"
import { seedUpdates } from "@/lib/shared-doc"
import { WireError, type Role } from "@/lib/shared-room"
import styles from "./workspace.module.css"

const ROLES: Record<Role, string> = {
  owner: "Owner",
  editor: "Can edit",
  viewer: "Can view",
}
type People = { members: Member[]; invites: number }

/** Makes a shared workspace and puts a copy of `from` in it. */
async function create(name: string, from: Workspace) {
  const { id } = await ask<{ id: string }>("", "POST", { name })
  try {
    const { push } = wire(id)
    for (const update of seedUpdates(initialWorkspace(), from)) await push(update)
  } catch (error) {
    // Half a workspace is worse than none.
    await ask(`/${id}`, "DELETE").catch(() => {})
    throw error
  }
  return id
}

/** Switching between workspaces, making a shared one, and who is in it. */
export default function Sharing({
  shared,
  name,
  current,
  onRenamed,
  onClose,
  onNotice,
}: {
  /** Id of the shared workspace that is open, if one is. */
  shared?: string
  name: string
  current: Workspace
  onRenamed: () => void
  onClose: () => void
  onNotice: (message: string) => void
}) {
  const router = useRouter()
  const dialog = useRef<HTMLDialogElement>(null)
  const [list, setList] = useState<SharedWorkspace[] | null>(null)
  const [people, setPeople] = useState<People | null>(null)
  const [signedOut, setSignedOut] = useState(false)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [copy, setCopy] = useState(!shared)
  const [inviteRole, setInviteRole] = useState<Role>("editor")
  const [link, setLink] = useState("")
  const [copied, setCopied] = useState(false)

  const refused = useCallback((error: unknown) => {
    if (error instanceof WireError && error.status === 401)
      return setSignedOut(true)
    setError(
      error instanceof WireError
        ? error.message
        : "Could not reach the server. Check your connection."
    )
  }, [])
  const load = useCallback(async () => {
    try {
      const [mine, inside] = await Promise.all([
        ask<{ workspaces: SharedWorkspace[] }>(""),
        // Somebody who was removed can still see where else they can go.
        shared
          ? ask<People>(`/${shared}/members`).catch((error) => {
              if (error instanceof WireError && error.status === 410) return null
              throw error
            })
          : null,
      ])
      setList(mine.workspaces)
      setPeople(inside)
    } catch (error) {
      refused(error)
    }
  }, [shared, refused])
  useEffect(() => {
    dialog.current?.showModal()
    const timer = setTimeout(load, 0)
    return () => clearTimeout(timer)
  }, [load])

  const act = async (run: () => Promise<unknown>) => {
    if (busy) return
    setBusy(true)
    setError("")
    try {
      await run()
    } catch (error) {
      refused(error)
    } finally {
      setBusy(false)
    }
  }
  const go = (href: string) => {
    onClose()
    router.push(href)
  }
  const owner = people?.members.find((m) => m.you)?.role === "owner"
  const here = `/${shared}`

  const invite = () =>
    act(async () => {
      const { token } = await ask<{ token: string }>(`${here}/invites`, "POST", {
        role: inviteRole,
      })
      const url = `${window.location.origin}/join/${token}`
      setLink(url)
      setCopied(
        !!navigator.clipboard &&
          (await navigator.clipboard.writeText(url).then(
            () => true,
            () => false
          ))
      )
      await load()
    })
  const setRole = (member: Member, role: Role) => {
    if (
      role === "owner" &&
      !window.confirm(
        `Make ${member.username} the owner? You will still be able to edit.`
      )
    )
      return
    void act(async () => {
      await ask(`${here}/members`, "PATCH", { id: member.id, role })
      await load()
    })
  }
  const remove = (member: Member) => {
    if (
      !window.confirm(`Remove ${member.username}? Invite links stop working too.`)
    )
      return
    void act(async () => {
      await ask(`${here}/members`, "DELETE", { id: member.id })
      setLink("")
      await load()
    })
  }
  const leave = () => {
    if (
      !window.confirm(
        owner
          ? "Leave this workspace? Somebody else in it becomes the owner."
          : "Leave this workspace? You need a new invite to come back."
      )
    )
      return
    void act(async () => {
      await ask(`${here}/members`, "DELETE", {})
      go("/alpha")
    })
  }
  const destroy = () => {
    if (
      !window.confirm(
        `Delete "${name}" for everyone in it? This cannot be undone.`
      )
    )
      return
    void act(async () => {
      await ask(here, "DELETE")
      go("/alpha")
    })
  }

  return (
    <dialog
      ref={dialog}
      className={`${styles.dialog} ${styles.sharing}`}
      aria-labelledby="sharing-title"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className={styles.ticketHead}>
        <h2 id="sharing-title">Workspaces</h2>
        <button
          className={styles.iconButton}
          aria-label="Close"
          title="Close"
          onClick={onClose}
        >
          ×
        </button>
      </div>
      {error && (
        <p className={styles.formMessage} role="alert">
          {error}
        </p>
      )}
      {signedOut ? (
        <>
          <p className={styles.muted}>
            Sign in to work on a workspace together. What you have here stays in
            this browser.
          </p>
          <div className={styles.actions}>
            <Link
              href="/auth/sign-in"
              onClick={() => comeBackTo(shared ? sharedHref(shared) : "/alpha")}
            >
              Sign in or make an account
            </Link>
          </div>
        </>
      ) : (
        <>
          <ul className={styles.workspaces}>
            <li>
              <button
                aria-current={!shared || undefined}
                onClick={() => (shared ? go("/alpha") : onClose())}
              >
                <span>Personal</span>
                <small>Only you</small>
              </button>
            </li>
            {list?.map((item) => (
              <li key={item.id}>
                <button
                  aria-current={item.id === shared || undefined}
                  onClick={() =>
                    item.id === shared ? onClose() : go(sharedHref(item.id))
                  }
                >
                  <span>{item.name}</span>
                  <small>
                    {item.members} {item.members === 1 ? "person" : "people"} ·{" "}
                    {ROLES[item.role]}
                  </small>
                </button>
              </li>
            ))}
          </ul>
          {!list && !error && <p className={styles.muted}>Loading…</p>}

          {shared && people && (
            <section>
              <h3>People in {name || "this workspace"}</h3>
              <ul className={styles.people}>
                {people.members.map((member) => (
                  <li key={member.id}>
                    <span>
                      {member.username}
                      {member.you ? " (you)" : ""}
                    </span>
                    {owner && !member.you ? (
                      <>
                        <select
                          aria-label={`What ${member.username} can do`}
                          value={member.role}
                          disabled={busy}
                          onChange={(e) => setRole(member, e.target.value as Role)}
                        >
                          <option value="editor">Can edit</option>
                          <option value="viewer">Can view</option>
                          <option value="owner">Owner</option>
                        </select>
                        <button disabled={busy} onClick={() => remove(member)}>
                          Remove
                        </button>
                      </>
                    ) : (
                      <small>{ROLES[member.role]}</small>
                    )}
                  </li>
                ))}
              </ul>
              {owner && (
                <>
                  <div className={styles.actions}>
                    <select
                      aria-label="What invited people can do"
                      value={inviteRole}
                      onChange={(e) => setInviteRole(e.target.value as Role)}
                    >
                      <option value="editor">Can edit</option>
                      <option value="viewer">Can view</option>
                    </select>
                    <button disabled={busy} onClick={() => void invite()}>
                      Make an invite link
                    </button>
                    {people.invites > 0 && (
                      <button
                        disabled={busy}
                        onClick={() =>
                          void act(async () => {
                            await ask(`${here}/invites`, "DELETE")
                            setLink("")
                            await load()
                          })
                        }
                      >
                        Turn off{" "}
                        {people.invites === 1
                          ? "the link"
                          : `all ${people.invites} links`}
                      </button>
                    )}
                  </div>
                  {link && (
                    <>
                      <input
                        readOnly
                        aria-label="Invite link"
                        className={styles.inviteLink}
                        value={link}
                        onFocus={(e) => e.target.select()}
                      />
                      <p className={styles.hint} role="status">
                        {copied ? "Copied. " : ""}Anyone signed in who has this
                        link can join, for 7 days.
                      </p>
                    </>
                  )}
                  <form
                    className={styles.inlineForm}
                    onSubmit={(e) => {
                      e.preventDefault()
                      const next = new FormData(e.currentTarget).get("name")
                      void act(async () => {
                        await ask(here, "PATCH", { name: next })
                        onRenamed()
                        await load()
                      })
                    }}
                  >
                    <input
                      key={name}
                      name="name"
                      required
                      maxLength={80}
                      defaultValue={name}
                      aria-label="Workspace name"
                    />
                    <button disabled={busy}>Rename</button>
                  </form>
                </>
              )}
              <div className={styles.actions}>
                {people.members.length > 1 && (
                  <button disabled={busy} onClick={leave}>
                    Leave
                  </button>
                )}
                {owner && (
                  <button disabled={busy} onClick={destroy}>
                    Delete workspace
                  </button>
                )}
              </div>
            </section>
          )}

          {list && (
            <section>
              <h3>New shared workspace</h3>
              <form
                className={styles.inlineForm}
                onSubmit={(e) => {
                  e.preventDefault()
                  const title = String(new FormData(e.currentTarget).get("name"))
                  void act(async () => {
                    const id = await create(
                      title,
                      copy ? current : initialWorkspace()
                    )
                    onNotice("Shared workspace made.")
                    go(sharedHref(id))
                  })
                }}
              >
                <input
                  name="name"
                  required
                  maxLength={80}
                  placeholder="Name"
                  aria-label="Name of the new workspace"
                />
                <button disabled={busy}>{busy ? "Working…" : "Create"}</button>
                <label className={styles.check}>
                  <input
                    type="checkbox"
                    checked={copy}
                    onChange={(e) => setCopy(e.target.checked)}
                  />
                  Start with a copy of this workspace
                </label>
              </form>
              <p className={styles.hint}>
                File contents are not shared yet: others see a file&apos;s name,
                but not what is in it.
              </p>
            </section>
          )}
        </>
      )}
    </dialog>
  )
}
