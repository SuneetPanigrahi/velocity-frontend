import Link from "next/link"
import { StethoscopeIcon } from "lucide-react"

import { Card, CardContent, CardHeader } from "@/components/ui/card"

type Props = {
  title: string
  description: string
  children: React.ReactNode
  footer?: React.ReactNode
}

// Shared chrome for /login and /signup — same gradient wash and card treatment as the main
// app shell (see page.tsx) so the auth flow doesn't feel like a bolted-on, differently-themed
// screen. Top-aligned on short/mobile viewports (`justify-start`) rather than dead-centered —
// a short card centered in a tall phone viewport leaves a large empty gap below it; centering
// only kicks in from `sm` up, where there's enough height for it to actually look intentional.
function AuthShell({ title, description, children, footer }: Props) {
  return (
    <div className="flex min-h-[calc(100vh-3.5rem)] items-center justify-start px-4 py-10 sm:justify-center [background:radial-gradient(120%_60%_at_50%_-10%,color-mix(in_oklch,var(--primary)_8%,transparent),transparent_60%)]">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center gap-3 text-center">
          <Link
            href="/"
            className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary ring-4 ring-primary/5 transition-transform hover:scale-105"
          >
            <StethoscopeIcon className="size-6" />
          </Link>
          <div>
            <h1 className="text-xl font-bold tracking-tight">{title}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{description}</p>
          </div>
        </div>

        <Card className="relative overflow-hidden shadow-lg shadow-primary/5 ring-1 ring-primary/5 before:absolute before:inset-x-0 before:top-0 before:h-1 before:bg-gradient-to-r before:from-primary before:via-primary/60 before:to-primary/20">
          <CardHeader className="sr-only">
            <h2>{title}</h2>
          </CardHeader>
          <CardContent className="pt-2">{children}</CardContent>
        </Card>

        {footer && <p className="mt-5 text-center text-sm text-muted-foreground">{footer}</p>}
      </div>
    </div>
  )
}

export { AuthShell }
