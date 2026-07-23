"use client"

import { useState } from "react"
import Link from "next/link"
import {
  ArrowLeftIcon,
  CalendarCheckIcon,
  CalendarClockIcon,
  CalendarIcon,
  CalendarX2Icon,
  ChevronDownIcon,
  ChevronUpIcon,
  CircleCheckIcon,
  CircleXIcon,
  ClockIcon,
  MapPinIcon,
  MessageSquareTextIcon,
  StethoscopeIcon,
  UserRoundIcon,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { PageContent } from "@/components/page-content"
import { AppointmentProofCard } from "@/components/cura/appointment-proof-card"
import { RemoveAppointmentButton } from "@/components/cura/remove-appointment-button"
import { cn } from "@/lib/utils"
import { useAppointments, type StoredAppointment } from "@/lib/appointment-storage"

export default function AppointmentsPage() {
  const appointments = useAppointments()
  const confirmed = appointments.filter((appointment) => appointment.summary.status === "success").length
  const needsAttention = appointments.length - confirmed

  return (
    <PageContent
      showFooter={false}
      showChatbot={false}
      navbarTitle="Pre-visit"
      navbarActions={
        <Button asChild variant="ghost" size="sm" className="gap-1.5">
          <Link href="/">
            <ArrowLeftIcon className="size-3.5" />
            Back to chat
          </Link>
        </Button>
      }
    >
      <div className="mx-auto w-full max-w-4xl flex-1 px-4 py-8 [background:radial-gradient(120%_60%_at_50%_-10%,color-mix(in_oklch,var(--primary)_7%,transparent),transparent_60%)]">
        <div className="mb-6 flex flex-col gap-1">
          <div className="mb-1 inline-flex w-fit items-center gap-1.5 rounded-full border border-primary/20 bg-primary/5 px-3 py-1 text-xs font-medium text-primary">
            <CalendarCheckIcon className="size-3.5" />
            My appointments
          </div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Every appointment, in one place</h1>
          <p className="text-sm text-muted-foreground">
            Bookings made by Pre-visit&apos;s AI calling agent, saved on this device.
          </p>
        </div>

        {appointments.length > 0 && (
          <div className="mb-6 grid grid-cols-3 gap-3">
            <StatTile icon={CalendarClockIcon} label="Total" value={appointments.length} />
            <StatTile icon={CircleCheckIcon} label="Confirmed" value={confirmed} tone="emerald" />
            <StatTile icon={CircleXIcon} label="Needs attention" value={needsAttention} tone={needsAttention > 0 ? "red" : undefined} />
          </div>
        )}

        {appointments.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border bg-card/60 px-6 py-16 text-center">
            <div className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <CalendarX2Icon className="size-6" />
            </div>
            <div>
              <p className="font-medium">No appointments yet</p>
              <p className="mt-1 max-w-sm text-sm text-muted-foreground">
                Once the AI agent books an appointment on your behalf, it&apos;ll show up here with its QR proof and call
                transcript.
              </p>
            </div>
            <Button asChild size="sm" className="mt-1 gap-1.5">
              <Link href="/">
                <StethoscopeIcon className="size-3.5" />
                Start a conversation
              </Link>
            </Button>
          </div>
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            {appointments.map((appointment) => (
              <AppointmentCard key={appointment.id} appointment={appointment} />
            ))}
          </div>
        )}
      </div>
    </PageContent>
  )
}

function StatTile({
  icon: Icon,
  label,
  value,
  tone,
}: {
  icon: React.ComponentType<{ className?: string }>
  label: string
  value: number
  tone?: "emerald" | "red"
}) {
  return (
    <div className="flex items-center gap-2.5 rounded-xl border border-border bg-card px-3 py-2.5 shadow-sm">
      <div
        className={cn(
          "flex size-8 shrink-0 items-center justify-center rounded-full",
          tone === "emerald" && "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
          tone === "red" && "bg-red-500/10 text-red-600 dark:text-red-400",
          !tone && "bg-primary/10 text-primary"
        )}
      >
        <Icon className="size-4" />
      </div>
      <div className="min-w-0">
        <p className="text-lg leading-none font-bold tabular-nums">{value}</p>
        <p className="truncate text-[11px] text-muted-foreground">{label}</p>
      </div>
    </div>
  )
}

function AppointmentCard({ appointment }: { appointment: StoredAppointment }) {
  const [expanded, setExpanded] = useState(false)
  const { summary, transcript } = appointment
  const success = summary.status === "success"

  return (
    <div className="flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-sm ring-1 ring-primary/5 transition-shadow hover:shadow-md">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-3">
          <div
            className={cn(
              "flex size-10 shrink-0 items-center justify-center rounded-full",
              success ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" : "bg-red-500/10 text-red-600 dark:text-red-400"
            )}
          >
            <StethoscopeIcon className="size-5" />
          </div>
          <div className="min-w-0">
            <p className="truncate font-heading text-sm font-semibold">{appointment.specialist}</p>
            {summary.hospital && <p className="truncate text-xs text-muted-foreground">{summary.hospital}</p>}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Badge className={cn("h-5 px-2 text-xs font-semibold", success ? "bg-emerald-500 text-white" : "bg-red-600 text-white")}>
            {success ? "Confirmed" : "Not booked"}
          </Badge>
          <RemoveAppointmentButton appointmentId={appointment.id} specialist={appointment.specialist} />
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
        {summary.doctor && (
          <div className="col-span-2 flex items-center gap-1.5">
            <UserRoundIcon className="size-3.5 shrink-0 text-muted-foreground" />
            <dt className="sr-only">Doctor</dt>
            <dd className="truncate">{summary.doctor}</dd>
          </div>
        )}
        {(summary.date || summary.time) && (
          <div className="flex items-center gap-1.5">
            <CalendarIcon className="size-3.5 shrink-0 text-muted-foreground" />
            <dt className="sr-only">When</dt>
            <dd className="truncate font-medium text-emerald-600 dark:text-emerald-400">
              {[summary.date, summary.time].filter(Boolean).join(" · ")}
            </dd>
          </div>
        )}
        {summary.consultationType && (
          <div className="flex items-center gap-1.5">
            <ClockIcon className="size-3.5 shrink-0 text-muted-foreground" />
            <dt className="sr-only">Consultation</dt>
            <dd className="truncate">{summary.consultationType}</dd>
          </div>
        )}
        {appointment.hospitalMapsUrl && (
          <div className="col-span-2">
            <a
              href={appointment.hospitalMapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-primary hover:underline"
            >
              <MapPinIcon className="size-3.5" />
              View hospital on Maps
            </a>
          </div>
        )}
      </dl>

      {!success && summary.reason && (
        <p className="rounded-lg border border-red-500/30 bg-red-500/5 px-2.5 py-2 text-xs text-muted-foreground">{summary.reason}</p>
      )}

      {success && summary.appointmentId && (
        <AppointmentProofCard
          patientName={appointment.patientName ?? appointment.specialist}
          specialist={appointment.specialist}
          summary={summary}
          confirmedAt={appointment.savedAt}
          hospitalMapsUrl={appointment.hospitalMapsUrl}
        />
      )}

      {transcript.length > 0 && (
        <div>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="gap-1 text-muted-foreground hover:text-foreground"
            onClick={() => setExpanded((prev) => !prev)}
            aria-expanded={expanded}
          >
            {expanded ? <ChevronUpIcon className="size-3" /> : <ChevronDownIcon className="size-3" />}
            <MessageSquareTextIcon className="size-3" />
            {expanded ? "Hide call transcript" : "Show call transcript"}
          </Button>

          {expanded && (
            <div className="mt-1.5 flex max-h-48 flex-col gap-2 overflow-y-auto rounded-lg border border-border bg-muted/30 p-2.5">
              {transcript.map((turn, index) => (
                <div
                  key={index}
                  className={cn(
                    "max-w-[85%] rounded-lg px-2.5 py-1.5 text-xs",
                    turn.speaker === "agent" ? "self-end bg-primary/10 text-foreground" : "self-start border border-border bg-card text-foreground"
                  )}
                >
                  {turn.text}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
