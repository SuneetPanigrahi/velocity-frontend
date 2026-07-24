"use client"

import { useEffect } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"

import { AuthShell } from "@/components/auth/auth-shell"
import { MobileOtpFlow } from "@/components/auth/mobile-otp-flow"
import { useAuthStore } from "@/stores/auth-store"

export default function LoginPage() {
  const router = useRouter()
  const user = useAuthStore((state) => state.user)
  const setUser = useAuthStore((state) => state.setUser)

  // Already signed in (e.g. followed an old /login link, or the zustand-persisted session just
  // rehydrated) — bounce home instead of showing the form again. The `user && null` render
  // below avoids flashing the form in the one render before this effect's redirect commits.
  useEffect(() => {
    if (user) router.replace("/")
  }, [user, router])

  if (user) return null

  return (
    <AuthShell
      title="Welcome back"
      description="Sign in with your mobile number to pick up where you left off."
      footer={
        <>
          Don&apos;t have an account?{" "}
          <Link href="/signup" className="font-medium text-primary hover:underline">
            Create one
          </Link>
        </>
      }
    >
      <MobileOtpFlow
        onVerified={(user) => {
          setUser(user)
          router.push("/")
        }}
      />
    </AuthShell>
  )
}
