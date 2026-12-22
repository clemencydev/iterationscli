"use client"

// The account page: who you are here, and everything you can change about it.
import Icon from "@/components/alpha/Icon"
import {
  useEffect,
  useState,
  type ComponentProps,
  type FormEvent,
  type ReactNode,
} from "react"
import Link from "next/link"
import { useAuthenticate } from "@/hooks/use-authenticate"
import { authClient } from "@/lib/authClient"
import { forgetLink } from "@/lib/sync"
import styles from "./account.module.css"

type Info = { username: string; created: string | null; saved: string | null }
type Result = { ok: boolean; message: string }
type State =
  | { at: "loading" }
  | { at: "signed-out" }
  | { at: "error"; message: string }
  | { at: "ready"; info: Info }

const OFFLINE = "Could not reach the server. Please try again."

async function send(
  url: string,
  method: string,
  payload: object
): Promise<Result> {
  try {
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    })
    const { message } = (await res.json()) as { message: string }
    return { ok: res.ok, message }
  } catch {
    return { ok: false, message: OFFLINE }
  }
}
async function load(): Promise<State> {
  try {
    const res = await fetch("/api/auth/account")
    const body = await res.json()
    if (res.ok) return { at: "ready", info: body as Info }
    return res.status === 401
      ? { at: "signed-out" }
      : { at: "error", message: body.message }
  } catch {
    return { at: "error", message: OFFLINE }
  }
}
const day = (date: string) =>
  new Date(date).toLocaleDateString(undefined, { dateStyle: "long" })
const moment = (date: string) =>
  new Date(date).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  })

function Field({
  id,
  label,
  hint,
  ...input
}: { id: string; label: string; hint?: string } & ComponentProps<"input">) {
  return (
    <div className={styles.field}>
      <label htmlFor={id}>{label}</label>
      <div className={styles.input}>
        <input
          id={id}
          spellCheck={false}
          aria-describedby={hint ? `${id}-hint` : undefined}
          {...input}
        />
      </div>
      {hint && (
        <p id={`${id}-hint`} className={styles.hint}>
          {hint}
        </p>
      )}
    </div>
  )
}

function Panel({
  title,
  description,
  danger,
  children,
}: {
  title: string
  description?: ReactNode
  danger?: boolean
  children?: ReactNode
}) {
  return (
    <section className={`${styles.window} ${danger ? styles.danger : ""}`}>
      <h2 className={styles.title}>{title}</h2>
      <div className={styles.content}>
        {description && <p className={styles.note}>{description}</p>}
        {children}
      </div>
    </section>
  )
}

/** A picture made from the username: seven by seven, the same on both sides. */
function Face({ name }: { name: string }) {
  let seed = 2166136261
  for (const letter of name)
    seed = Math.imul(seed ^ letter.codePointAt(0)!, 16777619)
  const cells: ReactNode[] = []
  for (let y = 0; y < 7; y++)
    for (let x = 0; x < 4; x++) {
      seed = Math.imul(seed ^ (seed >>> 15), 2246822519) + 1
      const roll = (seed >>> 8) % 10
      if (roll < 4) continue
      for (const at of x === 3 ? [3] : [x, 6 - x])
        cells.push(
          <rect
            key={`${at}-${y}`}
            x={at}
            y={y}
            width={0.92}
            height={0.92}
            opacity={roll < 6 ? 0.35 : 1}
          />
        )
    }
  return (
    <svg
      className={styles.face}
      viewBox="0 0 7 7"
      fill="currentColor"
      aria-hidden="true"
    >
      {cells}
    </svg>
  )
}

/** A form that says under its fields how saving went. */
function Form({
  action,
  submit,
  disabled,
  danger,
  beside,
  children,
}: {
  action: () => Promise<Result>
  submit: string
  disabled?: boolean
  danger?: boolean
  /** Another button next to the one that sends it. */
  beside?: ReactNode
  children: ReactNode
}) {
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<Result | null>(null)
  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setResult(null)
    setResult(await action())
    setBusy(false)
  }
  return (
    <form className={styles.form} onSubmit={onSubmit}>
      {children}
      <div className={styles.actions}>
        <button
          type="submit"
          className={styles.button}
          data-kind={danger ? "danger" : "primary"}
          disabled={busy || disabled}
        >
          {busy ? "One moment…" : submit}
        </button>
        {beside}
        {result && (
          <p role={result.ok ? "status" : "alert"} className={styles.result}>
            {result.message}
          </p>
        )}
      </div>
    </form>
  )
}

function Username({
  info,
  onSaved,
}: {
  info: Info
  onSaved: (username: string) => void
}) {
  const [username, setUsername] = useState(info.username)
  const next = username.trim()
  return (
    <Panel title="Username">
      <Form
        submit="Save username"
        disabled={!next || next === info.username}
        action={async () => {
          const result = await send("/api/auth/update-user", "PATCH", {
            username: next,
          })
          if (!result.ok) return result
          onSaved(next)
          return { ok: true, message: "Username changed." }
        }}
      >
        <Field
          id="username"
          label="Username"
          hint="What you sign in with. 3 to 32 letters, numbers, dashes or underscores."
          autoComplete="username"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
        />
      </Form>
    </Panel>
  )
}

function Password({ username }: { username: string }) {
  const [current, setCurrent] = useState("")
  const [password, setPassword] = useState("")
  const [again, setAgain] = useState("")
  return (
    <Panel title="Password">
      <Form
        submit="Change password"
        disabled={!current || !password || !again}
        action={async () => {
          if (password !== again)
            return { ok: false, message: "The new passwords are not the same." }
          const result = await send("/api/auth/update-user", "PATCH", {
            current_password: current,
            password,
          })
          if (!result.ok) return result
          setCurrent("")
          setPassword("")
          setAgain("")
          return { ok: true, message: "Password changed." }
        }}
      >
        {/* Tells a password manager which account this is. */}
        <input
          type="text"
          autoComplete="username"
          value={username}
          readOnly
          hidden
        />
        <Field
          id="current-password"
          label="Current password"
          type="password"
          autoComplete="current-password"
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
        />
        <Field
          id="new-password"
          label="New password"
          hint="At least 8 characters."
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <Field
          id="new-password-again"
          label="New password again"
          type="password"
          autoComplete="new-password"
          value={again}
          onChange={(e) => setAgain(e.target.value)}
        />
      </Form>
    </Panel>
  )
}

function Delete({
  username,
  onDeleted,
}: {
  username: string
  onDeleted: () => void
}) {
  const [asked, setAsked] = useState(false)
  const [name, setName] = useState("")
  const [password, setPassword] = useState("")
  return (
    <Panel
      title="Delete account"
      danger
      description="Removes your username, your account board and the workspace saved to your account, for good. The workspace in this browser stays."
    >
      {!asked ? (
        <button
          className={styles.button}
          data-kind="danger"
          onClick={() => setAsked(true)}
        >
          Delete my account…
        </button>
      ) : (
        <Form
          submit="Delete it for good"
          beside={
            <button
              type="button"
              className={styles.button}
              onClick={() => setAsked(false)}
            >
              Keep my account
            </button>
          }
          danger
          disabled={name !== username || !password}
          action={async () => {
            const result = await send("/api/auth/account", "DELETE", {
              password,
            })
            if (result.ok) onDeleted()
            return result
          }}
        >
          <Field
            id="delete-name"
            label={`Type ${username} to confirm`}
            autoComplete="off"
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Field
            id="delete-password"
            label="Password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Form>
      )}
    </Panel>
  )
}

export default function Account() {
  const { checkSession } = useAuthenticate()
  const [state, setState] = useState<State>({ at: "loading" })
  const [gone, setGone] = useState(false)
  const [problem, setProblem] = useState("")
  useEffect(() => {
    let current = true
    void load().then((next) => current && setState(next))
    return () => {
      current = false
    }
  }, [])

  const signOut = async () => {
    const { error } = await authClient.SignOut()
    if (error) return setProblem("Could not sign you out. Please try again.")
    setState({ at: "signed-out" })
    void checkSession?.()
  }

  const info = state.at === "ready" ? state.info : null
  return (
    <div className={styles.page}>
      <header className={styles.bar}>
        <Link href="/" className={styles.brand}>
          i/ iterations<span>cli</span>
        </Link>
        <Link href="/alpha" className={styles.back}>
          <Icon name="back" size={14} /> Workspace
        </Link>
      </header>
      {info ? (
        <main className={styles.body}>
          <section className={`${styles.window} ${styles.who}`}>
            <h1 className={styles.title}>Your account</h1>
            <Face name={info.username} />
            <div className={styles.content}>
              <p className={styles.name}>{info.username}</p>
              <dl className={styles.facts}>
                {info.created && (
                  <div>
                    <dt>Member since</dt>
                    <dd>{day(info.created)}</dd>
                  </div>
                )}
                <div>
                  <dt>Workspace saved online</dt>
                  <dd>{info.saved ? moment(info.saved) : "Not yet"}</dd>
                </div>
              </dl>
              <div className={styles.actions}>
                <button
                  className={styles.button}
                  onClick={() => void signOut()}
                >
                  Sign out
                </button>
                {problem && (
                  <p role="alert" className={styles.result}>
                    {problem}
                  </p>
                )}
              </div>
            </div>
          </section>
          <div className={styles.stack}>
            <Username
              info={info}
              onSaved={(username) => {
                setState({ at: "ready", info: { ...info, username } })
                void checkSession?.()
              }}
            />
            <Password username={info.username} />
            <Delete
              username={info.username}
              onDeleted={() => {
                forgetLink()
                setGone(true)
                setState({ at: "signed-out" })
                void checkSession?.()
              }}
            />
          </div>
        </main>
      ) : (
        <main className={styles.alone}>
          {state.at === "loading" && (
            <p role="status" className={styles.note}>
              Loading your account…
            </p>
          )}
          {state.at === "error" && (
            <Panel
              title="Your account could not be opened"
              description={state.message}
            >
              <button
                className={styles.button}
                data-kind="primary"
                onClick={() => {
                  setState({ at: "loading" })
                  void load().then(setState)
                }}
              >
                Try again
              </button>
            </Panel>
          )}
          {state.at === "signed-out" && (
            <Panel
              title={
                gone ? "Your account was deleted" : "You are not signed in"
              }
              description={
                gone
                  ? "The workspace in this browser is still here, and works without an account."
                  : "The workspace works without an account. With one, it is saved online and opens on your other devices."
              }
            >
              <div className={styles.actions}>
                <Link
                  href="/auth/sign-in"
                  className={styles.button}
                  data-kind="primary"
                >
                  Sign in
                </Link>
                <Link href="/auth/sign-up" className={styles.button}>
                  Make an account
                </Link>
              </div>
            </Panel>
          )}
        </main>
      )}
    </div>
  )
}
