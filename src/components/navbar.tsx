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
}: {
  title?: string
  href?: string
  showSidebarTrigger?: boolean
  actions?: React.ReactNode
  className?: string
}) {
  return (
    <header
      className={cn(
        "sticky top-0 z-40 flex h-14 shrink-0 items-center gap-2 border-b bg-background/80 px-4 backdrop-blur-sm supports-backdrop-filter:bg-background/60",
        className
      )}
    >
      {showSidebarTrigger && <SidebarTrigger className="-ml-1.5" />}
      <Link href={href} className="font-heading text-sm font-semibold tracking-tight">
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
