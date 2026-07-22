import { cn } from "@/lib/utils"

function Footer({
  title = "Velocity",
  children,
  className,
}: {
  title?: string
  children?: React.ReactNode
  className?: string
}) {
  return (
    <footer
      className={cn(
        "flex h-14 shrink-0 items-center justify-center border-t px-4 text-sm text-muted-foreground",
        className
      )}
    >
      {children ?? `© ${new Date().getFullYear()} ${title}. All rights reserved.`}
    </footer>
  )
}

export { Footer }
