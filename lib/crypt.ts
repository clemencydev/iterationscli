import type { AuthPayload } from "@/types/auth"
import type { NextRequest, NextResponse } from "next/server"
import { SignJWT, jwtVerify } from "jose"
import { hash } from "bcrypt"

const COOKIE = "auth-treat"
const SESSION_SECONDS = 7 * 24 * 60 * 60

function key() {
  const secret = process.env.JWT_SECRET
  // An empty secret would let anyone sign a session of their own.
  if (!secret) throw new Error("JWT_SECRET is not set.")
  return new TextEncoder().encode(secret)
}

/** The account a request is signed in to. Throws when it is not. */
export async function decode_token(req: NextRequest): Promise<AuthPayload> {
  const token = req.cookies.get(COOKIE)?.value
  if (!token) throw new Error("Not signed in.")
  const { payload } = await jwtVerify(token, key(), { algorithms: ["HS256"] })
  const user_id = payload.user_id
  if (typeof user_id !== "number") throw new Error("Not a session token.")
  return { user_id }
}

/** The signed-in account, or null when nobody is signed in. */
export const signed_in_user = (req: NextRequest) =>
  decode_token(req).then(
    (payload) => payload.user_id,
    () => null
  )

/** Signs `user_id` in on this response. */
export async function start_session(res: NextResponse, user_id: number) {
  const token = await new SignJWT({ user_id })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_SECONDS}s`)
    .sign(key())
  res.cookies.set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_SECONDS,
  })
}

/** Signs this browser out. */
export const end_session = (res: NextResponse) => res.cookies.delete(COOKIE)

export const hash_password = (password: string) => hash(password, 10)
