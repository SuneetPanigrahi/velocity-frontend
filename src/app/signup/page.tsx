"use client"

import { useState } from "react"
import Link from "next/link"
import { UserPlusIcon } from "lucide-react"

import { AuthShell, GoogleIcon } from "@/components/auth/auth-shell"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Separator } from "@/components/ui/separator"
import { Spinner } from "@/components/ui/spinner"

export default function SignupPage() {
  const [name, setName] = useState("")
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  // UI shell only — no backend wired up yet. The one check below (passwords match) is a
  // pure client-side sanity check that's worth keeping regardless of backend; everything past
  // that is where a real call to the signup API belongs.
  function handleSubmit() {
    if (password !== confirmPassword) {
      setError("Passwords don't match.")
      return
    }
    setError(null)
    setSubmitting(true)
    window.setTimeout(() => setSubmitting(false), 800)
  }

  return (
    <AuthShell
      title="Create your account"
      description="Get a clear next step for your symptoms in minutes."
      footer={
        <>
          Already have an account?{" "}
          <Link href="/login" className="font-medium text-primary hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          handleSubmit()
        }}
        className="flex flex-col gap-4"
      >
        <div className="grid gap-1.5">
          <Label htmlFor="signup-name">Full name</Label>
          <Input id="signup-name" autoComplete="name" required value={name} onChange={(event) => setName(event.target.value)} placeholder="Jane Doe" />
        </div>

        <div className="grid gap-1.5">
          <Label htmlFor="signup-email">Email</Label>
          <Input
            id="signup-email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="you@example.com"
          />
        </div>

        <div className="grid gap-1.5">
          <Label htmlFor="signup-password">Password</Label>
          <Input
            id="signup-password"
            type="password"
            autoComplete="new-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="••••••••"
          />
        </div>

        <div className="grid gap-1.5">
          <Label htmlFor="signup-confirm-password">Confirm password</Label>
          <Input
            id="signup-confirm-password"
            type="password"
            autoComplete="new-password"
            required
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            placeholder="••••••••"
          />
        </div>

        {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}

        <Button type="submit" disabled={submitting} className="mt-1 gap-1.5">
          {submitting ? <Spinner className="size-4" /> : <UserPlusIcon className="size-4" />}
          {submitting ? "Creating account…" : "Create account"}
        </Button>
      </form>

      <div className="my-5 flex items-center gap-3">
        <Separator className="flex-1" />
        <span className="text-xs text-muted-foreground">or</span>
        <Separator className="flex-1" />
      </div>

      <Button type="button" variant="outline" className="w-full gap-2">
        <GoogleIcon className="size-4" />
        Continue with Google
      </Button>

      <p className="mt-4 text-center text-xs text-muted-foreground">
        By creating an account you agree this tool provides care-navigation guidance, not a medical diagnosis.
      </p>
    </AuthShell>
  )
}
