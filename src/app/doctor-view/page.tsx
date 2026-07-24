"use client"

import { useMemo, Suspense } from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { PrinterIcon, StethoscopeIcon, CalendarIcon, ActivityIcon, FileTextIcon, ShieldAlertIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { getAppointmentsSnapshot } from "@/lib/appointment-storage"
import { useAuthStore } from "@/stores/auth-store"
import { useMounted } from "@/hooks/use-mounted"

type DoctorViewData = {
  patientName: string
  specialist: string | null
  urgency: string
  headline: string
  reasoning: string
  redFlags: string[]
  nextAction: string
  symptoms: string[]
  timeline: string[]
  medicalHistory: string[]
  reportFindings: string[]
  appointmentDetails?: {
    hospital: string
    date: string
    time: string
    appointmentId: string
  }
}

// Clinical, print-ready page for doctors. No fancy gradients, no dark modes (always white bg for print),
// standard monospaced/sans-serif typography, high information density.
function DoctorViewContent() {
  const searchParams = useSearchParams()
  const mounted = useMounted()
  const appointmentId = searchParams.get("id")
  const userId = useAuthStore((state) => state.user?.id ?? null)

  // A pure derivation from (mounted, appointmentId, userId) — localStorage reads happen inline
  // during render rather than in an effect+setState pair, since the result is fully determined
  // by those inputs and doesn't need to "subscribe" to anything ongoing.
  const data = useMemo<DoctorViewData | null>(() => {
    if (!mounted) return null

    // 1. Check if we have an appointment ID in the query params to load a persisted visit —
    // read from whichever bucket this signed-in (or guest) user's bookings actually live in,
    // not always the guest bucket.
    if (appointmentId) {
      const appointments = getAppointmentsSnapshot(userId)
      const found = appointments.find((a) => a.id === appointmentId)
      if (found) {
        return {
          patientName: found.patientName,
          specialist: found.specialist,
          urgency: found.summary.status === "success" ? "medium" : "high",
          headline: "Scheduled Pre-Visit Assessment",
          reasoning: found.summary.reason || "Appointment confirmed via AI call agent.",
          redFlags: [],
          nextAction: "Review patient intake, verify vitals, and proceed with physical examination.",
          symptoms: found.transcript.slice(0, 4).map((t) => `${t.speaker === "agent" ? "AI Agent" : "Clinic"}: ${t.text}`),
          timeline: [
            `Assessment Completed: ${new Date(found.savedAt).toLocaleDateString()}`,
            `AI Phone Call Completed: Status ${found.summary.status}`,
          ],
          medicalHistory: [],
          reportFindings: [],
          appointmentDetails: {
            hospital: found.summary.hospital || "Onboarded Clinic",
            date: found.summary.date || "Scheduled Date",
            time: found.summary.time || "Scheduled Time",
            appointmentId: found.summary.appointmentId || "N/A",
          },
        }
      }
    }

    // 2. Fall back to reading the latest completed local triage session
    const rawLatest = window.localStorage.getItem("cura-latest-consultation")
    if (rawLatest) {
      try {
        const parsed = JSON.parse(rawLatest)
        return {
          patientName: parsed.patientName || "Guest Patient",
          specialist: parsed.result?.specialist || "General Physician",
          urgency: parsed.result?.urgency || "medium",
          headline: parsed.result?.headline || "Intake Assessment",
          reasoning: parsed.result?.reasoning || "No reasoning provided.",
          redFlags: parsed.result?.redFlags || [],
          nextAction: parsed.result?.nextAction || "",
          symptoms: parsed.result?.symptoms || parsed.symptoms || [],
          timeline: parsed.result?.timeline || parsed.timeline || [],
          medicalHistory: parsed.result?.medicalHistory || parsed.medicalHistory || [],
          reportFindings: parsed.result?.reportFindings || parsed.reportFindings || [],
        }
      } catch (err) {
        console.error("Failed to parse latest consultation details", err)
      }
    }

    return null
  }, [mounted, appointmentId, userId])

  if (!mounted) return null

  if (!data) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-white p-6 text-center text-slate-800">
        <StethoscopeIcon className="size-12 text-slate-400" />
        <h1 className="mt-4 text-xl font-semibold">No Intake Document Found</h1>
        <p className="mt-2 text-sm text-slate-500 max-w-md">
          Please complete a guided consultation on the home screen first, or check the URL for a valid visit ID.
        </p>
        <Button asChild className="mt-6 bg-slate-900 text-white hover:bg-slate-800">
          <Link href="/">Back to Dashboard</Link>
        </Button>
      </div>
    )
  }

  const urgencyColors = {
    low: "border-slate-300 text-slate-800 bg-slate-100",
    medium: "border-yellow-400 text-yellow-800 bg-yellow-50",
    high: "border-orange-400 text-orange-800 bg-orange-50",
    emergency: "border-red-600 text-red-800 bg-red-50 font-bold",
  }

  return (
    <div className="min-h-screen bg-white p-6 font-sans text-slate-900 md:p-12 selection:bg-slate-200">
      {/* Floating print actions for screen mode only */}
      <div className="mx-auto mb-8 flex max-w-4xl items-center justify-between border-b pb-4 print:hidden">
        <div className="flex items-center gap-2">
          <StethoscopeIcon className="size-5 text-slate-900" />
          <span className="font-mono text-xs uppercase tracking-wider font-semibold text-slate-500">
            Intake OS // Clinician Portal
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Button
            onClick={() => window.print()}
            className="flex items-center gap-1.5 bg-slate-900 text-white hover:bg-slate-800 text-xs py-1.5 px-3 h-8 rounded"
          >
            <PrinterIcon className="size-3.5" />
            Print Record (Ctrl+P)
          </Button>
          <Button
            variant="outline"
            asChild
            className="border-slate-300 text-slate-700 hover:bg-slate-50 text-xs py-1.5 px-3 h-8 rounded animate-none"
          >
            <Link href="/">Back to Home</Link>
          </Button>
        </div>
      </div>

      <div className="mx-auto max-w-4xl border border-slate-300 p-8 shadow-sm print:border-0 print:p-0 print:shadow-none bg-white">
        {/* Hospital Document Header */}
        <div className="flex flex-col justify-between border-b-2 border-slate-900 pb-6 md:flex-row md:items-start bg-white">
          <div>
            <h1 className="text-2xl font-bold tracking-tight uppercase">Clinical Intake Summary</h1>
            <p className="mt-1 font-mono text-xs text-slate-500">
              GENERATED BY CURA CARE OPERATING SYSTEM // SECURE PATIENT REPORT
            </p>
          </div>
          <div className="mt-4 text-left md:mt-0 md:text-right font-mono text-xs text-slate-600 bg-white">
            <div>Date: {new Date().toLocaleDateString()}</div>
            <div>Time: {new Date().toLocaleTimeString()}</div>
            <div>System Status: Intake Verified</div>
          </div>
        </div>

        {/* Patient Profile Snapshot */}
        <div className="mt-6 grid gap-6 border-b border-slate-200 pb-6 md:grid-cols-3 bg-white">
          <div>
            <span className="block text-xs uppercase tracking-wider font-semibold text-slate-500">Patient Name</span>
            <span className="text-base font-semibold">{data.patientName}</span>
          </div>
          <div>
            <span className="block text-xs uppercase tracking-wider font-semibold text-slate-500">Triage Verdict</span>
            <div className="mt-1 flex items-center gap-1.5 bg-white">
              <Badge className={`rounded border font-medium text-xs px-2 py-0.5 shadow-none ${urgencyColors[data.urgency as keyof typeof urgencyColors] || urgencyColors.medium}`}>
                {data.urgency.toUpperCase()}
              </Badge>
            </div>
          </div>
          <div>
            <span className="block text-xs uppercase tracking-wider font-semibold text-slate-500">Recommended Specialist</span>
            <span className="text-base font-semibold">{data.specialist || "General Physician"}</span>
          </div>
        </div>

        {/* Appointment details if confirmed */}
        {data.appointmentDetails && (
          <div className="mt-6 rounded border border-slate-300 bg-slate-50 p-4 font-mono text-xs text-slate-800">
            <div className="flex items-center gap-1.5 font-bold uppercase text-slate-900 mb-2">
              <CalendarIcon className="size-4" />
              CONFIRMED CLINIC VISIT DETAILS
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <div><span className="font-semibold">Facility:</span> {data.appointmentDetails.hospital}</div>
              <div><span className="font-semibold">Appointment ID:</span> {data.appointmentDetails.appointmentId}</div>
              <div><span className="font-semibold">Date:</span> {data.appointmentDetails.date}</div>
              <div><span className="font-semibold">Time:</span> {data.appointmentDetails.time}</div>
            </div>
          </div>
        )}

        {/* Core Clinical Findings */}
        <div className="mt-8 grid gap-8 md:grid-cols-3 bg-white">
          {/* Symptoms Column */}
          <div className="md:col-span-2 space-y-6 bg-white">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-slate-900 mb-3 border-b pb-1">
                <ActivityIcon className="size-4" />
                Presenting Symptoms
              </h3>
              {data.symptoms && data.symptoms.length > 0 ? (
                <ul className="list-inside list-disc space-y-1.5 text-sm">
                  {data.symptoms.map((symptom, i) => (
                    <li key={i} className="text-slate-800">{symptom}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs italic text-slate-400">No primary symptoms cataloged.</p>
              )}
            </div>

            <div>
              <h3 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-slate-900 mb-3 border-b pb-1">
                <CalendarIcon className="size-4" />
                Onset & Progression Timeline
              </h3>
              {data.timeline && data.timeline.length > 0 ? (
                <div className="relative border-l border-slate-300 ml-2.5 pl-4 space-y-3.5">
                  {data.timeline.map((event, i) => (
                    <div key={i} className="relative text-xs">
                      <div className="absolute -left-[21px] top-1.5 size-2 rounded-full bg-slate-900" />
                      <span className="text-slate-800 font-medium">{event}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs italic text-slate-400">No timeline data available.</p>
              )}
            </div>
          </div>

          {/* History & Notes Sidebar */}
          <div className="space-y-6 bg-white">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-slate-900 mb-3 border-b pb-1">
                <ShieldAlertIcon className="size-4" />
                Medical History
              </h3>
              {data.medicalHistory && data.medicalHistory.length > 0 ? (
                <ul className="list-inside list-disc space-y-1 text-xs text-slate-700">
                  {data.medicalHistory.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs italic text-slate-500">None declared by patient.</p>
              )}
            </div>

            <div>
              <h3 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-slate-900 mb-3 border-b pb-1">
                <FileTextIcon className="size-4" />
                Medical Report Findings
              </h3>
              {data.reportFindings && data.reportFindings.length > 0 ? (
                <ul className="list-inside list-disc space-y-1 text-xs text-slate-700">
                  {data.reportFindings.map((finding, i) => (
                    <li key={i} className="font-mono">{finding}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs italic text-slate-500">No lab files attached.</p>
              )}
            </div>
          </div>
        </div>

        {/* AI Analysis and Triage Justification */}
        <div className="mt-8 border-t border-slate-200 pt-6 bg-white">
          <h3 className="text-sm font-bold uppercase tracking-wider text-slate-900 mb-3">
            Clinical Assessment & Differential Context
          </h3>
          <Card className="rounded border border-slate-300 shadow-none bg-slate-50">
            <CardContent className="p-4 space-y-3.5 bg-slate-50">
              <div>
                <span className="block text-xs uppercase font-bold text-slate-500">AI Assessment Summary</span>
                <p className="mt-1 text-sm font-medium text-slate-900">{data.headline}</p>
              </div>
              <div>
                <span className="block text-xs uppercase font-bold text-slate-500">Clinical Reasoning (Triaged Consensus)</span>
                <p className="mt-1 text-xs leading-relaxed text-slate-700 whitespace-pre-line bg-slate-50">{data.reasoning}</p>
              </div>
              {data.redFlags && data.redFlags.length > 0 && (
                <div>
                  <span className="block text-xs uppercase font-bold text-red-700">Identified Warning Signs (Red Flags)</span>
                  <ul className="mt-1.5 list-inside list-disc space-y-1 text-xs text-red-800">
                    {data.redFlags.map((flag, i) => (
                      <li key={i}>{flag}</li>
                    ))}
                  </ul>
                </div>
              )}
              {data.nextAction && (
                <div>
                  <span className="block text-xs uppercase font-bold text-slate-500">Suggested Action Protocol</span>
                  <p className="mt-1 text-xs text-slate-700">{data.nextAction}</p>
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Sign-off section */}
        <div className="mt-12 grid gap-6 border-t border-dashed border-slate-300 pt-8 md:grid-cols-2 bg-white">
          <div className="text-xs text-slate-500 bg-white">
            <p className="font-bold">Disclaimer Notice:</p>
            <p className="mt-1 leading-normal">
              This summary is compiled by the Cura Care Operating System based on patient-reported intake data and automated multi-LLM consensus (Groq, Gemini, DeepSeek). It should be reviewed by a licensed medical practitioner as part of a formal in-person physical consultation.
            </p>
          </div>
          <div className="flex flex-col justify-end items-end text-right bg-white">
            <div className="w-48 border-b border-slate-900 h-10" />
            <span className="mt-2 text-xs font-semibold text-slate-700">Attending Clinician Signature</span>
            <span className="text-[10px] text-slate-500 font-mono">Date: ____ / ____ / ________</span>
          </div>
        </div>
      </div>
    </div>
  )
}

export default function DoctorViewPage() {
  return (
    <Suspense fallback={
      <div className="flex min-h-screen items-center justify-center bg-white text-slate-800">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-slate-900" />
      </div>
    }>
      <DoctorViewContent />
    </Suspense>
  )
}
