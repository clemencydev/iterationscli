// What a username and password must look like. Checked on the server; an
// existing account can always sign in, whatever its name looks like.

/** bcrypt reads 72 bytes and ignores the rest, so a longer password is refused. */
const MAX_PASSWORD_BYTES = 72
export const MIN_PASSWORD = 8

/** Why this username cannot be used, or null when it can. */
export function usernameProblem(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return "Choose a username."
  return /^[A-Za-z0-9_-]{3,32}$/.test(value.trim())
    ? null
    : "Usernames are 3 to 32 letters, numbers, dashes or underscores."
}

/** Why this password cannot be used, or null when it can. */
export function passwordProblem(value: unknown): string | null {
  if (typeof value !== "string" || value.length < MIN_PASSWORD)
    return `Passwords need at least ${MIN_PASSWORD} characters.`
  return new TextEncoder().encode(value).length > MAX_PASSWORD_BYTES
    ? "That password is too long. Use 72 characters or fewer."
    : null
}
