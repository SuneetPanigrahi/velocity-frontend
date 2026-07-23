"use client"

import { useState, useSyncExternalStore } from "react"
import { CalendarCheckIcon, ChevronDownIcon, ChevronUpIcon, XIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { cn } from "@/lib/utils"
import { getAppointmentsSnapshot, removeAppointment, subscribeAppointments, type StoredAppointment } from "@/lib/appointment-storage"
import { AppointmentProofCard } from "@/components/cura/appointment-proof-card"

// Must be a stable reference — useSyncExternalStore compares getServerSnapshot's return value
// with Object.is across calls, and a fresh `[]` literal every render fails that check.
const EMPTY_APPOINTMENTS: StoredAppointment[] = []

// Reads from localStorage — the "reminder" this app can actually promise is "your booked
// appointment is still here whenever you come back to this device/browser", not a scheduled
// push notification while the app is closed (that needs OS permission plus a service worker,
// and still isn't reliable enough to be worth promising for a booking made minutes ago in a
// demo). useSyncExternalStore (not a fetch-on-mount effect) because localStorage is exactly
// the "external store" it exists for — it also keeps server/client render output consistent
// (getServerSnapshot below) instead of a client-only hydration patch. See
// src/lib/appointment-storage.ts.
function UpcomingAppointmentCard() {
  const appointments = useSyncExternalStore(subscribeAppointments, getAppointmentsSnapshot, () => EMPTY_APPOINTMENTS)
  // Which cards have their call transcript expanded — plain local UI state, not synced from
  // anywhere external, so a regular useState (not the store above) is the right tool here.
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set())

  if (appointments.length === 0) return null

  function dismiss(id: string) {
    removeAppointment(id)
  }

  function toggleChat(id: string) {
    setExpandedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  return (
    <Card className="border-emerald-500/30 bg-emerald-500/5 shadow-sm">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
          <CalendarCheckIcon className="size-4" />
          {appointments.length > 1 ? "Upcoming appointments" : "Upcoming appointment"}
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {appointments.map((appointment) => {
          // Older entries saved before the transcript field existed won't have one.
          const transcript = appointment.transcript ?? []
          const expanded = expandedIds.has(appointment.id)

          return (
            <div key={appointment.id} className="rounded-lg border border-emerald-500/20 bg-card p-2.5">
              <div className="flex items-start justify-between gap-2">
                <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 text-xs">
                  <dt className="text-muted-foreground">Specialist</dt>
                  <dd className="font-medium">{appointment.specialist}</dd>
                  {appointment.summary.doctor && (
                    <>
                      <dt className="text-muted-foreground">Doctor</dt>
                      <dd>{appointment.summary.doctor}</dd>
                    </>
                  )}
                  {appointment.summary.hospital && (
                    <>
                      <dt className="text-muted-foreground">Hospital</dt>
                      <dd>{appointment.summary.hospital}</dd>
                    </>
                  )}
                  {(appointment.summary.date || appointment.summary.time) && (
                    <>
                      <dt className="text-muted-foreground">When</dt>
                      <dd className="font-medium text-emerald-600 dark:text-emerald-400">
                        {[appointment.summary.date, appointment.summary.time].filter(Boolean).join(" · ")}
                      </dd>
                    </>
                  )}
                  {appointment.summary.appointmentId && (
                    <>
                      <dt className="text-muted-foreground">Appointment ID</dt>
                      <dd className="font-mono">{appointment.summary.appointmentId}</dd>
                    </>
                  )}
                </dl>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  className="shrink-0 text-muted-foreground hover:text-foreground"
                  aria-label="Dismiss appointment reminder"
                  onClick={() => dismiss(appointment.id)}
                >
                  <XIcon className="size-3.5" />
                </Button>
              </div>

              {appointment.summary.status === "success" && appointment.summary.appointmentId && (
                <div className="mt-2">
                  <AppointmentProofCard
                    patientName={appointment.patientName ?? appointment.specialist}
                    specialist={appointment.specialist}
                    summary={appointment.summary}
                    confirmedAt={appointment.savedAt}
                  />
                </div>
              )}

              {transcript.length > 0 && (
                <>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className="mt-1.5 gap-1 text-muted-foreground hover:text-foreground"
                    onClick={() => toggleChat(appointment.id)}
                    aria-expanded={expanded}
                  >
                    {expanded ? <ChevronUpIcon className="size-3" /> : <ChevronDownIcon className="size-3" />}
                    {expanded ? "Hide call transcript" : "Show call transcript"}
                  </Button>

                  {expanded && (
                    <div className="mt-1.5 flex max-h-48 flex-col gap-2 overflow-y-auto rounded-lg border border-border bg-muted/30 p-2.5">
                      {transcript.map((turn, index) => (
                        <div
                          key={index}
                          className={cn(
                            "max-w-[85%] rounded-lg px-2.5 py-1.5 text-xs",
                            turn.speaker === "agent"
                              ? "self-end bg-primary/10 text-foreground"
                              : "self-start border border-border bg-card text-foreground"
                          )}
                        >
                          {turn.text}
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          )
        })}
      </CardContent>
    </Card>
  )
}

export { UpcomingAppointmentCard }
