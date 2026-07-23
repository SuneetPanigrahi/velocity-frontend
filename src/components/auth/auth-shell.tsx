import Link from "next/link"
import { StethoscopeIcon } from "lucide-react"

import { Card, CardContent, CardHeader } from "@/components/ui/card"

type Props = {
  title: string
  description: string
  children: React.ReactNode
  footer: React.ReactNode
}

// Shared chrome for /login and /signup — same gradient wash and card treatment as the main
// app shell (see page.tsx) so the auth flow doesn't feel like a bolted-on, differently-themed
// screen.
function AuthShell({ title, description, children, footer }: Props) {
  return (
    <div className="flex min-h-[calc(100vh-3.5rem)] items-center justify-center px-4 py-10 [background:radial-gradient(120%_60%_at_50%_-10%,color-mix(in_oklch,var(--primary)_8%,transparent),transparent_60%)]">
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

        <p className="mt-5 text-center text-sm text-muted-foreground">{footer}</p>
      </div>
    </div>
  )
}

function GoogleIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24Z"
      />
      <path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29A11.96 11.96 0 0 0 0 12c0 1.93.46 3.76 1.29 5.38l3.98-3.09Z" />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.94 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09C6.22 6.86 8.87 4.75 12 4.75Z"
      />
    </svg>
  )
}

export { AuthShell, GoogleIcon }
