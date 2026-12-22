// One place that decides whether Supabase is configured. Nothing here throws at
// import time, so the app builds and runs (on local storage) without credentials.

export function supabaseEnv(): {
  url: string
  /** Publishable (anon) key. */
  key: string
  /** Key for server routes: the service role key when set, else the publishable key. */
  serverKey: string
} | null {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL
  const key =
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  const service =
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY
  if (!url || !(key || service)) return null
  return { url, key: key || service!, serverKey: service || key! }
}

export const isSupabaseConfigured = () => supabaseEnv() !== null

/** Supabase credentials, or a clear error naming what is missing. */
export function requireSupabaseEnv() {
  const env = supabaseEnv()
  if (!env)
    throw new Error(
      "Supabase is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY or SUPABASE_PUBLISHABLE_KEY (see README)."
    )
  return env
}

/** Account sessions are signed with this; without it nobody can be signed in. */
export const isAuthConfigured = () => !!process.env.JWT_SECRET

/**
 * Address and key a browser may have to listen for live changes. Only a key
 * that is explicitly the public one: `supabaseEnv().key` can be the secret one.
 */
export function realtimeKey(): { url: string; key: string } | null {
  const env = supabaseEnv()
  if (!env || env.key === env.serverKey || isSecretKey(env.key)) return null
  return { url: env.url, key: env.key }
}

/** Whether a key opens everything, whatever variable it was put in. */
function isSecretKey(key: string) {
  if (key.startsWith("sb_secret_")) return true
  try {
    const claims = JSON.parse(atob(key.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")))
    return claims.role !== "anon"
  } catch {
    return !key.startsWith("sb_publishable_")
  }
}
