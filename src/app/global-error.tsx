"use client"

import { useEffect } from "react"

import { ErrorState } from "@/components/error-state"

import "./globals.css"

export default function GlobalError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string }
  unstable_retry: () => void
}) {
  useEffect(() => {
    console.error(error)
  }, [error])

  return (
    <html lang="en" className="h-full antialiased">
      <body className="flex min-h-full flex-col font-sans">
        <ErrorState
          title="Application error"
          error={error}
          onRetry={unstable_retry}
        />
      </body>
    </html>
  )
}
