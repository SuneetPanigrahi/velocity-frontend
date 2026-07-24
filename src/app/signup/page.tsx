"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { CheckCircle2Icon, UserPlusIcon } from "lucide-react"

import { AuthShell } from "@/components/auth/auth-shell"
import { MobileOtpFlow } from "@/components/auth/mobile-otp-flow"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import { registerRequestSchema, type Gender } from "@/lib/auth"
import { AuthApiError, registerUser } from "@/lib/auth-client"
import { useAuthStore } from "@/stores/auth-store"

type Stage = "form" | "prompt" | "otp"

export default function SignupPage() {
  const router = useRouter()
  const user = useAuthStore((state) => state.user)
  const setUser = useAuthStore((state) => state.setUser)

  const [stage, setStage] = useState<Stage>("form")
  const [name, setName] = useState("")
  const [dateOfBirth, setDateOfBirth] = useState("")
  const [gender, setGender] = useState<Gender | "">("")
  const [mobile, setMobile] = useState("")
  const [email, setEmail] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  // Already signed in and landed here fresh (not mid-flow through the post-signup "sign in
  // now?" prompt, which sets `user` itself right before its own explicit redirect) — bounce
  // home instead of showing the signup form again.
  useEffect(() => {
    if (user && stage === "form") router.replace("/")
  }, [user, stage, router])

  if (user && stage === "form") return null

  async function handleSubmit() {
    const parsed = registerRequestSchema.safeParse({ name, dateOfBirth, gender, mobile, email })
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Please check the form and try again.")
      return
    }
    setError(null)
    setSubmitting(true)
    try {
      await registerUser(parsed.data)
      setStage("prompt")
    } catch (err) {
      setError(err instanceof AuthApiError ? err.message : "Could not create your account. Please try again.")
    } finally {
      setSubmitting(false)
    }
  }

  if (stage === "prompt") {
    return (
      <AuthShell title="Account created" description="You're all set.">
        <div className="flex flex-col items-center gap-3 py-2 text-center">
          <div className="flex size-12 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
            <CheckCircle2Icon className="size-6" />
          </div>
          <p className="text-sm text-muted-foreground">Want to sign in right now?</p>
          <div className="flex w-full gap-2">
            <Button type="button" variant="outline" className="flex-1" asChild>
              <Link href="/">Not now</Link>
            </Button>
            <Button type="button" className="flex-1" onClick={() => setStage("otp")}>
              Yes, sign me in
            </Button>
          </div>
        </div>
      </AuthShell>
    )
  }

  if (stage === "otp") {
    return (
      <AuthShell title="Verify it's you" description={`We're sending an OTP to ${mobile}.`}>
        <MobileOtpFlow
          initialMobile={mobile}
          lockMobile
          onVerified={(user) => {
            setUser(user)
            router.push("/")
          }}
        />
      </AuthShell>
    )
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
          void handleSubmit()
        }}
        className="flex flex-col gap-4"
      >
        <div className="grid gap-1.5">
          <Label htmlFor="signup-name">Full name</Label>
          <Input id="signup-name" autoComplete="name" required value={name} onChange={(event) => setName(event.target.value)} placeholder="Jane Doe" />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="signup-dob">Date of birth</Label>
            <Input id="signup-dob" type="date" required value={dateOfBirth} onChange={(event) => setDateOfBirth(event.target.value)} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="signup-gender">Gender</Label>
            <Select value={gender} onValueChange={(value) => setGender(value as Gender)}>
              <SelectTrigger id="signup-gender" className="w-full">
                <SelectValue placeholder="Select" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="MALE">Male</SelectItem>
                <SelectItem value="FEMALE">Female</SelectItem>
                <SelectItem value="OTHER">Other</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="grid gap-1.5">
          <Label htmlFor="signup-mobile">Mobile number</Label>
          <Input
            id="signup-mobile"
            type="tel"
            inputMode="numeric"
            autoComplete="tel"
            required
            value={mobile}
            onChange={(event) => setMobile(event.target.value.replace(/\D/g, "").slice(0, 10))}
            placeholder="9876543210"
          />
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

        {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}

        <Button type="submit" disabled={submitting} className="mt-1 gap-1.5">
          {submitting ? <Spinner className="size-4" /> : <UserPlusIcon className="size-4" />}
          {submitting ? "Creating account…" : "Create account"}
        </Button>
      </form>

      <p className="mt-4 text-center text-xs text-muted-foreground">
        By creating an account you agree this tool provides care-navigation guidance, not a medical diagnosis.
      </p>
    </AuthShell>
  )
}
