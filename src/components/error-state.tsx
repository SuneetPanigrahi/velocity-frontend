"use client"

import { TriangleAlertIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

function ErrorState({
  title = "Something went wrong",
  error,
  onRetry,
  className,
}: {
  title?: string
  error?: Error & { digest?: string }
  onRetry?: () => void
  className?: string
}) {
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-1 flex-col items-center justify-center gap-3 py-24 text-center",
        className
      )}
    >
      <TriangleAlertIcon className="size-8 text-destructive" />
      <div className="flex flex-col gap-1">
        <h2 className="font-heading text-base font-medium">{title}</h2>
        <p className="max-w-sm text-sm text-muted-foreground">
          {error?.message || "An unexpected error occurred. Please try again."}
        </p>
        {error?.digest && (
          <p className="text-xs text-muted-foreground/70">
            Error ID: {error.digest}
          </p>
        )}
      </div>
      {onRetry && (
        <Button variant="default" size="sm" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  )
}

export { ErrorState }
