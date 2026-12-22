// Where the contents of shared files are kept: a private Supabase Storage
// bucket with a folder for each workspace. Browsers send and fetch them there
// directly, with an address this server signs after checking who asks.
import { createClient } from "./supabase/client"

const BUCKET = "workspace-files"
/** What Supabase takes in one file on its free plan. */
export const MAX_FILE = 50 * 1024 * 1024
/** Room for one workspace, so none of them can use up the project's storage. */
export const MAX_WORKSPACE = 300 * 1024 * 1024
const PAGE = 1000
const SIGNED_FOR = 60 * 60

const bucket = () => createClient().storage.from(BUCKET)

async function listed(workspace: string) {
  const found: { name: string; size: number }[] = []
  for (;;) {
    const { data, error } = await bucket().list(workspace, {
      limit: PAGE,
      offset: found.length,
    })
    if (error) throw error
    for (const file of data)
      found.push({ name: file.name, size: Number(file.metadata?.size ?? 0) })
    if (data.length < PAGE) return found
  }
}

/** An address to send a file to, or null when the workspace has no room for it. */
export async function uploadAddress(workspace: string, key: string, size: number) {
  const files = await listed(workspace)
  const used = files.reduce((sum, f) => sum + (f.name === key ? 0 : f.size), 0)
  if (used + size > MAX_WORKSPACE) return null
  const sign = () =>
    bucket().createSignedUploadUrl(`${workspace}/${key}`, { upsert: true })
  let { data, error } = await sign()
  if (error) {
    // The first file ever shared: the bucket is made then.
    const made = await createClient().storage.createBucket(BUCKET, {
      public: false,
      fileSizeLimit: MAX_FILE,
    })
    if (made.error && !/exist/i.test(made.error.message)) throw made.error
    ;({ data, error } = await sign())
  }
  if (error || !data) throw error
  return data.signedUrl
}

/** An address to fetch a file from, or null when it is not there. */
export async function downloadAddress(workspace: string, key: string) {
  const { data, error } = await bucket().createSignedUrl(
    `${workspace}/${key}`,
    SIGNED_FOR
  )
  if (error) {
    if (/not.?found/i.test(error.message)) return null
    throw error
  }
  return data.signedUrl
}

export async function removeFiles(workspace: string, keys: string[]) {
  if (!keys.length) return
  const { error } = await bucket().remove(keys.map((key) => `${workspace}/${key}`))
  if (error) throw error
}

/** Everything a deleted workspace kept. */
export async function removeAllFiles(workspace: string) {
  const files = await listed(workspace)
  for (let i = 0; i < files.length; i += PAGE)
    await removeFiles(
      workspace,
      files.slice(i, i + PAGE).map((f) => f.name)
    )
}
