"use client"

import { useEffect, useRef, useState } from "react"
import { PencilIcon, ShieldCheckIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Spinner } from "@/components/ui/spinner"
import { AuthApiError, sendOtp, verifyOtp } from "@/lib/auth-client"
import type { AuthUser } from "@/lib/auth"

type Stage = "mobile" | "otp"

// Purely a client-side courtesy — stops an accidental double-tap or idle finger-on-button from
// hammering the backend's send-otp endpoint, which has no rate limiting of its own.
const RESEND_COOLDOWN_SECONDS = 30

// Shared by /login (mobile is typed in, editable) and the "sign in now?" prompt right after
// signup (mobile is already known and verified by registration — locked, and OTP send fires
// automatically instead of making the user retype what they just entered).
function MobileOtpFlow({
  initialMobile = "",
  lockMobile = false,
  submitLabel = "Verify & sign in",
  onVerified,
}: {
  initialMobile?: string
  lockMobile?: boolean
  submitLabel?: string
  onVerified: (user: AuthUser) => void
}) {
  const [stage, setStage] = useState<Stage>("mobile")
  const [mobile, setMobile] = useState(initialMobile)
  const [otp, setOtp] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const [verifying, setVerifying] = useState(false)
  const [cooldown, setCooldown] = useState(0)
  const autoSentRef = useRef(false)

  // Ticks the resend cooldown down to 0 one second at a time; each render re-schedules the
  // next tick, so this naturally stops once `cooldown` hits 0.
  useEffect(() => {
    if (cooldown <= 0) return
    const timeout = setTimeout(() => setCooldown((seconds) => seconds - 1), 1000)
    return () => clearTimeout(timeout)
  }, [cooldown])

  async function handleSendOtp() {
    setError(null)
    if (cooldown > 0) return
    if (!/^\d{10}$/.test(mobile)) {
      setError("Enter a valid 10-digit mobile number.")
      return
    }
    setSending(true)
    try {
      await sendOtp(mobile)
      setOtp("")
      setStage("otp")
      setCooldown(RESEND_COOLDOWN_SECONDS)
    } catch (err) {
      setError(err instanceof AuthApiError ? err.message : "Could not send OTP. Please try again.")
    } finally {
      setSending(false)
    }
  }

  // Locked mobile means it's already known-good (just registered) — skip the extra tap and
  // send the first OTP as soon as this mounts, rather than making the user confirm a number
  // they only just typed on the previous screen.
  useEffect(() => {
    if (lockMobile && !autoSentRef.current) {
      autoSentRef.current = true
      void handleSendOtp()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fire once on mount only
  }, [])

  async function handleVerify() {
    setError(null)
    if (!otp.trim()) {
      setError("Enter the OTP.")
      return
    }
    setVerifying(true)
    try {
      const user = await verifyOtp(mobile, otp)
      onVerified(user)
    } catch (err) {
      setError(err instanceof AuthApiError ? err.message : "Could not verify OTP. Please try again.")
    } finally {
      setVerifying(false)
    }
  }

  if (stage === "mobile") {
    return (
      <form
        onSubmit={(event) => {
          event.preventDefault()
          void handleSendOtp()
        }}
        className="flex flex-col gap-4"
      >
        <div className="grid gap-1.5">
          <Label htmlFor="otp-mobile">Mobile number</Label>
          <Input
            id="otp-mobile"
            type="tel"
            inputMode="numeric"
            autoComplete="tel"
            required
            disabled={lockMobile}
            value={mobile}
            onChange={(event) => setMobile(event.target.value.replace(/\D/g, "").slice(0, 10))}
            placeholder="9876543210"
          />
        </div>

        {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}

        <Button type="submit" disabled={sending || lockMobile || cooldown > 0} className="mt-1 gap-1.5">
          {sending ? <Spinner className="size-4" /> : <ShieldCheckIcon className="size-4" />}
          {sending ? "Sending OTP…" : cooldown > 0 ? `Resend in ${cooldown}s` : "Send OTP"}
        </Button>
      </form>
    )
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        void handleVerify()
      }}
      className="flex flex-col gap-4"
    >
      <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm">
        <span>
          OTP sent to <span className="font-medium">{mobile}</span>
        </span>
        {!lockMobile && (
          <button
            type="button"
            onClick={() => {
              setStage("mobile")
              setError(null)
            }}
            className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
          >
            <PencilIcon className="size-3" />
            Change
          </button>
        )}
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor="otp-code">OTP</Label>
        <Input
          id="otp-code"
          inputMode="numeric"
          autoComplete="one-time-code"
          required
          autoFocus
          value={otp}
          onChange={(event) => setOtp(event.target.value.replace(/\D/g, "").slice(0, 6))}
          placeholder="1234"
        />
      </div>

      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}

      <Button type="submit" disabled={verifying} className="mt-1 gap-1.5">
        {verifying ? <Spinner className="size-4" /> : <ShieldCheckIcon className="size-4" />}
        {verifying ? "Verifying…" : submitLabel}
      </Button>

      <button
        type="button"
        disabled={sending || cooldown > 0}
        onClick={() => void handleSendOtp()}
        className="text-center text-xs font-medium text-primary hover:underline disabled:pointer-events-none disabled:opacity-50"
      >
        {sending ? "Resending…" : cooldown > 0 ? `Resend OTP in ${cooldown}s` : "Resend OTP"}
      </button>
    </form>
  )
}

export { MobileOtpFlow }
