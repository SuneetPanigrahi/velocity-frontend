"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { CheckCircle2Icon, LogInIcon, PhoneCallIcon, XCircleIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Spinner } from "@/components/ui/spinner"
import { cn } from "@/lib/utils"
import { stripMarkdown } from "@/lib/text"
import { saveAppointment } from "@/lib/appointment-storage"
import { AppointmentProofCard } from "@/components/cura/appointment-proof-card"
import type { BookingSummary, TranscriptTurn } from "@/lib/appointment-call"
import type { Doctor } from "@/lib/cura"
import type { TriageResult, Urgency } from "@/lib/cura"
import { useAuthStore } from "@/stores/auth-store"

const severityLabels: Record<Urgency, string> = {
  low: "Low urgency",
  medium: "Medium urgency",
  high: "High urgency",
  emergency: "Emergency",
}

type Stage = "form" | "calling" | "done"

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  doctor: Doctor
  // Which onboarded call-bot hospital this doctor result matched to (see
  // findCallBotHospital) — required so /api/appointment-call/start can re-validate that this
  // hospital is actually allowed to be called, not just whatever the client claims.
  hospitalId: string
  specialist: string
  result: TriageResult
}

function CallBookingDialog({ open, onOpenChange, doctor, hospitalId, specialist, result }: Props) {
  const user = useAuthStore((state) => state.user)
  const [stage, setStage] = useState<Stage>("form")
  const [patientName, setPatientName] = useState(user?.name ?? "")
  const [preferredDate, setPreferredDate] = useState("")
  const [preferredTime, setPreferredTime] = useState("")
  const [callId, setCallId] = useState<string | null>(null)
  const [transcript, setTranscript] = useState<TranscriptTurn[]>([])
  const [summary, setSummary] = useState<BookingSummary | null>(null)
  const [startError, setStartError] = useState<string | null>(null)
  const [starting, setStarting] = useState(false)
  const [confirmedAt, setConfirmedAt] = useState<string | null>(null)
  const transcriptEndRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (stage !== "calling" || !callId) return
    const interval = setInterval(async () => {
      try {
        const res = await fetch(`/api/appointment-call/status?callId=${callId}`)
        if (!res.ok) return
        const data = await res.json()
        setTranscript(data.transcript)
        if (data.status !== "in_progress") {
          setSummary(data.summary)
          setStage("done")
          if (data.status === "success" && data.summary) {
            const appointment = saveAppointment(specialist, patientName, data.summary, data.transcript, doctor.mapsUrl)
            setConfirmedAt(appointment.savedAt)
          }
        }
      } catch {
        // Transient network hiccup — the next tick tries again, no need to surface this.
      }
    }, 2000)
    return () => clearInterval(interval)
  }, [stage, callId, specialist, patientName, doctor.mapsUrl])

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" })
  }, [transcript])

  // Back to the form, not straight to another call — the patient name/date/time are still
  // filled in from last time, but a failed call often means the clinic wants a different slot,
  // so let them adjust before retrying rather than resubmitting the exact thing that just failed.
  function retryCall() {
    setStage("form")
    setCallId(null)
    setTranscript([])
    setSummary(null)
    setConfirmedAt(null)
    setStartError(null)
  }

  async function startCall() {
    setStarting(true)
    setStartError(null)
    try {
      const res = await fetch("/api/appointment-call/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          patientName,
          symptoms: stripMarkdown(result.reasoning),
          diagnosis: stripMarkdown(result.headline),
          severity: severityLabels[result.urgency],
          specialist,
          preferredDate,
          preferredTime,
          clinicName: doctor.name,
          clinicPhoneNumber: doctor.phoneNumber,
          hospitalId,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? `Request failed with ${res.status}`)
      setCallId(data.callId)
      setStage("calling")
    } catch (error) {
      setStartError(error instanceof Error ? error.message : "Could not start the call.")
    } finally {
      setStarting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogTitle className="flex items-center gap-2">
          <PhoneCallIcon className="size-4.5 text-primary" />
          Have AI call {doctor.name}
        </DialogTitle>
        <DialogDescription>
          {!user && "Sign in first — booking places a real phone call and saves the confirmation to your account."}
          {user && stage === "form" && "An AI agent will call this clinic and try to book an appointment on your behalf."}
          {user && stage === "calling" && "Call in progress — this can take a minute."}
          {user && stage === "done" && "Call finished."}
        </DialogDescription>

        {!user ? (
          <div className="flex flex-col items-center gap-3 py-2 text-center">
            <div className="flex size-11 items-center justify-center rounded-full bg-primary/10 text-primary">
              <LogInIcon className="size-5" />
            </div>
            <p className="text-sm text-muted-foreground">
              Create an account or sign in so this booking — and its proof — is saved to you.
            </p>
            <Button asChild className="w-full gap-1.5">
              <Link href="/login">
                <LogInIcon className="size-4" />
                Sign in to book
              </Link>
            </Button>
          </div>
        ) : (
          <>
            {stage === "form" && (
              <div className="flex flex-col gap-3">
                <div className="grid gap-1.5">
                  <Label htmlFor="call-patient-name">Patient name</Label>
                  <Input id="call-patient-name" value={patientName} onChange={(e) => setPatientName(e.target.value)} placeholder="Full name" />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="grid gap-1.5">
                    <Label htmlFor="call-date">Preferred date</Label>
                    <Input id="call-date" type="date" value={preferredDate} onChange={(e) => setPreferredDate(e.target.value)} />
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="call-time">Preferred time</Label>
                    <Input id="call-time" value={preferredTime} onChange={(e) => setPreferredTime(e.target.value)} placeholder="e.g. morning" />
                  </div>
                </div>
                {startError && <p className="text-sm text-red-600 dark:text-red-400">{startError}</p>}
                <Button onClick={startCall} disabled={!patientName.trim() || starting} className="gap-1.5">
                  {starting ? <Spinner className="size-4" /> : <PhoneCallIcon className="size-4" />}
                  {starting ? "Placing call…" : "Start call"}
                </Button>
              </div>
            )}

            {(stage === "calling" || stage === "done") && (
              <div className="flex flex-col gap-3">
                {stage === "calling" && (
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Spinner className="size-4" />
                    Calling {doctor.name}…
                  </div>
                )}

                {stage === "done" && summary && <BookingSummaryCard summary={summary} />}

                {stage === "done" && summary?.status === "success" && confirmedAt && (
                  <AppointmentProofCard
                    patientName={patientName}
                    specialist={specialist}
                    summary={summary}
                    confirmedAt={confirmedAt}
                    hospitalMapsUrl={doctor.mapsUrl}
                  />
                )}

                {transcript.length > 0 && (
                  <div className="flex max-h-56 flex-col gap-2 overflow-y-auto rounded-lg border border-border bg-muted/30 p-3">
                    {transcript.map((turn, index) => (
                      <div
                        key={index}
                        className={cn(
                          "max-w-[85%] rounded-lg px-3 py-1.5 text-xs",
                          turn.speaker === "agent" ? "self-end bg-primary/10 text-foreground" : "self-start bg-card text-foreground border border-border"
                        )}
                      >
                        {turn.text}
                      </div>
                    ))}
                    <div ref={transcriptEndRef} />
                  </div>
                )}

                {stage === "done" && (
                  <div className="flex gap-2">
                    {summary?.status === "failed" && (
                      <Button onClick={retryCall} className="flex-1 gap-1.5">
                        <PhoneCallIcon className="size-4" />
                        Call again
                      </Button>
                    )}
                    <Button variant="outline" onClick={() => onOpenChange(false)} className={cn(summary?.status === "failed" && "flex-1")}>
                      Close
                    </Button>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

function BookingSummaryCard({ summary }: { summary: BookingSummary }) {
  const success = summary.status === "success"
  return (
    <div
      className={cn(
        "rounded-lg border p-3",
        success ? "border-emerald-500/30 bg-emerald-500/10" : "border-red-500/40 bg-red-500/5"
      )}
    >
      <div className="flex items-center gap-2">
        {success ? (
          <CheckCircle2Icon className="size-4 text-emerald-600 dark:text-emerald-400" />
        ) : (
          <XCircleIcon className="size-4 text-red-600 dark:text-red-400" />
        )}
        <Badge className={cn("h-5 px-2 text-xs font-semibold", success ? "bg-emerald-500 text-white" : "bg-red-600 text-white")}>
          {success ? "Booking successful" : "Booking failed"}
        </Badge>
      </div>
      <dl className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
        {summary.doctor && (
          <>
            <dt className="text-muted-foreground">Doctor</dt>
            <dd>{summary.doctor}</dd>
          </>
        )}
        {summary.hospital && (
          <>
            <dt className="text-muted-foreground">Hospital</dt>
            <dd>{summary.hospital}</dd>
          </>
        )}
        {summary.date && (
          <>
            <dt className="text-muted-foreground">Date</dt>
            <dd>{summary.date}</dd>
          </>
        )}
        {summary.time && (
          <>
            <dt className="text-muted-foreground">Time</dt>
            <dd>{summary.time}</dd>
          </>
        )}
        {summary.consultationType && (
          <>
            <dt className="text-muted-foreground">Consultation</dt>
            <dd>{summary.consultationType}</dd>
          </>
        )}
        {summary.appointmentId && (
          <>
            <dt className="text-muted-foreground">Appointment ID</dt>
            <dd className="font-mono">{summary.appointmentId}</dd>
          </>
        )}
      </dl>
      {summary.reason && <p className="mt-2 text-xs text-muted-foreground">{summary.reason}</p>}
    </div>
  )
}

export { CallBookingDialog }
