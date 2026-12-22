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
import { personColor } from "@/lib/presence"
import Icon from "./Icon"
import { Avatar } from "./LiveCursors"
import Menu, { type MenuItem } from "./Menu"
import shell from "./workspace.module.css"
import styles from "./sharing.module.css"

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
    for (const update of seedUpdates(initialWorkspace(), from))
      await push(update)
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
  online,
  onRenamed,
  onClose,
  onNotice,
}: {
  /** Id of the shared workspace that is open, if one is. */
  shared?: string
  name: string
  current: Workspace
  /** Accounts that have it open right now. */
  online: Set<number>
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
  /** Making a new one, rather than looking at the open one. */
  const [making, setMaking] = useState(false)
  const [copy, setCopy] = useState(!shared)
  const [title, setTitle] = useState<string | null>(null)
  const [inviteRole, setInviteRole] = useState<Role>("editor")
  const [link, setLink] = useState("")
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2500)
    return () => clearTimeout(timer)
  }, [copied])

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
              if (error instanceof WireError && error.status === 410)
                return null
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
      const { token } = await ask<{ token: string }>(
        `${here}/invites`,
        "POST",
        {
          role: inviteRole,
        }
      )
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
      !window.confirm(
        `Remove ${member.username}? Invite links stop working too.`
      )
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

  const rename = () => {
    const next = title?.trim()
    setTitle(null)
    if (!next || next === name) return
    void act(async () => {
      await ask(here, "PATCH", { name: next })
      onRenamed()
      await load()
    })
  }
  const more: MenuItem[] = []
  if (owner && people?.invites)
    more.push({
      label: "Turn off invite links",
      icon: "lock",
      onSelect: () =>
        void act(async () => {
          await ask(`${here}/invites`, "DELETE")
          setLink("")
          await load()
        }),
    })
  if (people && people.members.length > 1)
    more.push({ label: "Leave", icon: "exit", onSelect: leave })
  if (owner)
    more.push({
      label: "Delete",
      icon: "delete",
      danger: true,
      apart: true,
      onSelect: destroy,
    })

  const mark = (label: string, seed: string) => (
    <i
      className={styles.mark}
      style={{
        background: personColor(seed),
      }}
      aria-hidden="true"
    >
      {label.trim().charAt(0).toUpperCase()}
    </i>
  )
  const roles = (
    value: Role,
    label: string,
    onRole: (role: Role) => void,
    all = false
  ) => (
    <span className={styles.role}>
      <select
        aria-label={label}
        value={value}
        disabled={busy}
        onChange={(e) => onRole(e.target.value as Role)}
      >
        <option value="editor">Can edit</option>
        <option value="viewer">Can view</option>
        {all && <option value="owner">Owner</option>}
      </select>
      <Icon name="down" size={12} />
    </span>
  )

  return (
    <dialog
      ref={dialog}
      className={`${shell.dialog} ${styles.dialog}`}
      aria-label="Workspaces"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      {signedOut ? (
        <div className={styles.signIn}>
          <Icon name="people" size={34} />
          <h2>Work on it together</h2>
          <Link
            className={styles.main}
            href="/auth/sign-in"
            onClick={() => comeBackTo(shared ? sharedHref(shared) : "/alpha")}
          >
            Sign in
          </Link>
        </div>
      ) : (
        <div className={styles.columns}>
          <nav className={styles.list} aria-label="Workspaces">
            <button
              aria-current={(!shared && !making) || undefined}
              onClick={() => {
                setMaking(false)
                if (shared) go("/alpha")
              }}
            >
              {mark("Personal", "me")}
              <span>Personal</span>
            </button>
            {list?.map((item) => (
              <button
                key={item.id}
                aria-current={(item.id === shared && !making) || undefined}
                onClick={() => {
                  setMaking(false)
                  if (item.id !== shared) go(sharedHref(item.id))
                }}
              >
                {mark(item.name, item.id)}
                <span>{item.name}</span>
                {item.members > 1 && (
                  <small title={`${item.members} people`}>
                    <Icon name="people" size={13} /> {item.members}
                  </small>
                )}
              </button>
            ))}
            {!list && !error && (
              <p className={styles.waiting} aria-label="Loading" />
            )}
            {list && (
              <button
                className={styles.new}
                aria-current={making || undefined}
                onClick={() => setMaking(true)}
              >
                <i className={styles.mark}>
                  <Icon name="plus" size={15} />
                </i>
                <span>New workspace</span>
              </button>
            )}
          </nav>

          <section className={styles.detail}>
            {making ? (
              <form
                className={styles.create}
                onSubmit={(e) => {
                  e.preventDefault()
                  const called = String(
                    new FormData(e.currentTarget).get("name")
                  )
                  void act(async () => {
                    const id = await create(
                      called,
                      copy ? current : initialWorkspace()
                    )
                    onNotice("Workspace made.")
                    go(sharedHref(id))
                  })
                }}
              >
                <input
                  className={styles.title}
                  name="name"
                  required
                  autoFocus
                  autoComplete="off"
                  maxLength={80}
                  placeholder="Workspace name"
                  aria-label="Workspace name"
                />
                <div
                  className={styles.start}
                  role="radiogroup"
                  aria-label="Start with"
                >
                  {[
                    [false, "Empty", "document"] as const,
                    [
                      true,
                      `Copy of ${shared ? name || "this one" : "Personal"}`,
                      "copy",
                    ] as const,
                  ].map(([value, label, icon]) => (
                    <button
                      key={label}
                      type="button"
                      role="radio"
                      aria-checked={copy === value}
                      onClick={() => setCopy(value)}
                    >
                      <Icon name={icon} size={20} />
                      {label}
                    </button>
                  ))}
                </div>
                <button className={styles.main} disabled={busy}>
                  {busy ? "Creating…" : "Create"}
                </button>
              </form>
            ) : !shared ? (
              <div className={styles.alone}>
                <h2 className={styles.title}>Personal</h2>
                <button
                  className={styles.main}
                  disabled={!list}
                  onClick={() => {
                    setCopy(true)
                    setMaking(true)
                  }}
                >
                  <Icon name="people" size={16} /> Share a copy
                </button>
              </div>
            ) : (
              <>
                <div className={styles.head}>
                  <input
                    className={styles.title}
                    aria-label="Workspace name"
                    readOnly={!owner}
                    maxLength={80}
                    value={title ?? name}
                    onChange={(e) => setTitle(e.target.value)}
                    onBlur={rename}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") e.currentTarget.blur()
                      if (e.key !== "Escape" || title === null) return
                      e.preventDefault()
                      setTitle(null)
                    }}
                  />
                  {more.length > 0 && (
                    <Menu
                      label="Workspace options"
                      className={styles.more}
                      items={more}
                    >
                      <Icon name="more" />
                    </Menu>
                  )}
                </div>
                {people && (
                  <ul className={styles.people}>
                    {people.members.map((member) => (
                      <li key={member.id}>
                        <span
                          className={styles.face}
                          data-online={
                            online.has(member.id) || member.you || undefined
                          }
                        >
                          <Avatar
                            name={member.username}
                            color={personColor(member.username)}
                          />
                        </span>
                        <span>
                          {member.username}
                          {member.you && <small>you</small>}
                        </span>
                        {owner && !member.you ? (
                          <>
                            {roles(
                              member.role,
                              `What ${member.username} can do`,
                              (role) => setRole(member, role),
                              true
                            )}
                            <button
                              className={styles.more}
                              aria-label={`Remove ${member.username}`}
                              title="Remove"
                              disabled={busy}
                              onClick={() => remove(member)}
                            >
                              <Icon name="close" size={14} />
                            </button>
                          </>
                        ) : (
                          <small>{ROLES[member.role]}</small>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                {owner && (
                  <div className={styles.invite}>
                    {roles(inviteRole, "What invited people can do", (role) => {
                      setInviteRole(role)
                      setLink("")
                    })}
                    <button
                      className={styles.main}
                      title="Works for 7 days"
                      disabled={busy}
                      onClick={() => void invite()}
                    >
                      <Icon name={copied ? "check" : "link"} size={16} />
                      {copied ? "Copied" : "Copy invite link"}
                    </button>
                    {link && (
                      <input
                        readOnly
                        aria-label="Invite link"
                        value={link}
                        onFocus={(e) => e.target.select()}
                      />
                    )}
                  </div>
                )}
              </>
            )}
            {error && (
              <p className={styles.error} role="alert">
                {error}
              </p>
            )}
          </section>
        </div>
      )}
      <button
        className={`${styles.more} ${styles.close}`}
        aria-label="Close"
        title="Close"
        onClick={onClose}
      >
        <Icon name="close" size={17} />
      </button>
    </dialog>
  )
}
