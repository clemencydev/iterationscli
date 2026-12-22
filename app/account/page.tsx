import type { Metadata } from "next"
import Account from "@/components/auth/Account"

export const metadata: Metadata = {
  title: "Your account — iterations",
}

export default function Page() {
  return <Account />
}
