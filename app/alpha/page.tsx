import Workspace from "@/components/alpha/Workspace"

export const metadata = {
  title: "IterationsCLI — Alpha workspace",
  description:
    "Plan a project before you build it: feature map, ticket board, whiteboard, tables and files, with a scene builder for games, all from one terminal.",
}

/** `/alpha` is the workspace in this browser; `?w=<id>` opens a shared one. */
export default async function AlphaPage({
  searchParams,
}: {
  searchParams: Promise<{ w?: string | string[] }>
}) {
  const { w } = await searchParams
  const shared = typeof w === "string" && /^[\da-f-]{36}$/i.test(w) ? w : undefined
  return <Workspace key={shared ?? "personal"} shared={shared} />
}
