import { Spinner } from "@/components/ui/spinner"
import { cn } from "@/lib/utils"

function LoadingState({
  label = "Loading…",
  className,
}: {
  label?: string
  className?: string
}) {
  return (
    <div
      role="status"
      className={cn(
        "flex flex-1 flex-col items-center justify-center gap-3 py-24 text-muted-foreground",
        className
      )}
    >
      <Spinner className="size-6" />
      <p className="text-sm">{label}</p>
    </div>
  )
}

export { LoadingState }
