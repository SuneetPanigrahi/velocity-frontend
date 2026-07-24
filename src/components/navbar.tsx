import Image from "next/image"
import Link from "next/link"

import { ModeToggle } from "@/components/mode-toggle"
import { SidebarTrigger } from "@/components/ui/sidebar"
import { cn } from "@/lib/utils"

function Navbar({
  title = "Velocity",
  href = "/",
  showSidebarTrigger = false,
  actions,
  className,
  onTitleClick,
}: {
  title?: string
  href?: string
  showSidebarTrigger?: boolean
  actions?: React.ReactNode
  className?: string
  // For pages that render their own client-side "stage" at `href` (e.g. the home dashboard) —
  // clicking the logo while already on that route is a no-op navigation-wise, so this lets the
  // page also reset its own state back to the default view.
  onTitleClick?: () => void
}) {
  return (
    <header
      className={cn(
        "sticky top-0 z-40 flex h-14 shrink-0 items-center gap-2 border-b bg-background/80 px-4 backdrop-blur-sm supports-backdrop-filter:bg-background/60",
        className
      )}
    >
      {showSidebarTrigger && <SidebarTrigger className="-ml-1.5" />}
      <Link href={href} onClick={onTitleClick} className="flex items-center gap-2 font-heading text-sm font-semibold tracking-tight">
        <Image src="/logo-icon.png" alt="" width={24} height={24} className="size-6 shrink-0" priority />
        {title}
      </Link>
      <div className="ml-auto flex items-center gap-2">
        {actions}
        <ModeToggle />
      </div>
    </header>
  )
}

export { Navbar }
