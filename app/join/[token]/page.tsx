import type { Metadata } from "next"
import Join from "@/components/Join"

export const metadata: Metadata = {
  title: "Join a workspace — iterations",
  // The address is the invite: do not hand it to other sites.
  referrer: "no-referrer",
  robots: { index: false },
}

export default async function Page({
  params,
}: {
  params: Promise<{ token: string }>
}) {
  return <Join token={(await params).token} />
}
