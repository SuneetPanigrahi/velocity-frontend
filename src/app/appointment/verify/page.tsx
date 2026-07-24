import type { Metadata } from "next"
import Link from "next/link"
import { CalendarIcon, CheckCircle2Icon, ClockIcon, HospitalIcon, ShieldAlertIcon, StethoscopeIcon, UserIcon } from "lucide-react"

import { Card, CardContent } from "@/components/ui/card"
import { decodeAppointmentProof } from "@/lib/appointment-proof"
import { DownloadProofButton } from "@/components/cura/download-proof-button"

export const metadata: Metadata = { title: "Appointment proof · Pre-visit" }

// Deliberately outside any auth/app shell and reachable with no login — this is the page a
// hospital receptionist lands on after scanning a patient's QR code, so it has to work for
// someone who has never opened this app before. Everything it renders comes from the `d` query
// param alone (see appointment-proof.ts) — there's no server-side appointment record to look up.
export default async function VerifyAppointmentPage({ searchParams }: { searchParams: Promise<{ d?: string }> }) {
  const { d } = await searchParams
  const proof = d ? decodeAppointmentProof(d) : null

  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-10 [background:radial-gradient(120%_60%_at_50%_-10%,color-mix(in_oklch,var(--primary)_8%,transparent),transparent_60%)]">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center gap-2 text-center">
          <Link href="/" className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary ring-4 ring-primary/5">
            <StethoscopeIcon className="size-6" />
          </Link>
          <h1 className="text-xl font-bold tracking-tight">Pre-visit</h1>
        </div>

        {proof ? (
          <Card className="relative overflow-hidden shadow-lg shadow-primary/5 ring-1 ring-primary/5 before:absolute before:inset-x-0 before:top-0 before:h-1 before:bg-gradient-to-r before:from-emerald-500 before:via-emerald-500/60 before:to-emerald-500/20">
            <CardContent className="pt-2">
              <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2">
                <CheckCircle2Icon className="size-4.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <p className="text-sm font-semibold text-emerald-700 dark:text-emerald-300">Confirmed appointment</p>
              </div>

              <div className="mt-3 rounded-lg border border-border bg-muted/30 px-3 py-2 text-center">
                <p className="text-[11px] tracking-wide text-muted-foreground uppercase">Appointment ID</p>
                <p className="font-mono text-lg font-bold tracking-wide">{proof.appointmentId}</p>
              </div>

              <dl className="mt-3 flex flex-col gap-2.5 text-sm">
                <ProofRow icon={UserIcon} label="Patient" value={proof.patientName} />
                <ProofRow icon={StethoscopeIcon} label="Specialist" value={proof.specialist} />
                {proof.hospital && (
                  <ProofRow icon={HospitalIcon} label="Hospital" value={proof.hospital} href={proof.hospitalMapsUrl} />
                )}
                {proof.doctor && <ProofRow icon={UserIcon} label="Doctor" value={proof.doctor} />}
                {(proof.date || proof.time) && (
                  <ProofRow icon={CalendarIcon} label="When" value={[proof.date, proof.time].filter(Boolean).join(" · ")} />
                )}
                {proof.consultationType && <ProofRow icon={ClockIcon} label="Consultation" value={proof.consultationType} />}
              </dl>

              <p className="mt-4 text-center text-[11px] text-muted-foreground">
                Booked by Pre-visit&apos;s AI calling agent, confirmed {new Date(proof.confirmedAt).toLocaleString()}.
              </p>

              <DownloadProofButton proof={proof} />
            </CardContent>
          </Card>
        ) : (
          <Card className="shadow-lg shadow-primary/5 ring-1 ring-primary/5">
            <CardContent className="flex flex-col items-center gap-2 pt-2 text-center">
              <ShieldAlertIcon className="size-8 text-muted-foreground" />
              <p className="text-sm font-semibold">Invalid or missing verification code</p>
              <p className="text-xs text-muted-foreground">This link didn&apos;t contain a valid appointment proof.</p>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  )
}

function ProofRow({
  icon: Icon,
  label,
  value,
  href,
}: {
  icon: React.ComponentType<{ className?: string }>
  label: string
  value: string
  href?: string | null
}) {
  return (
    <div className="flex items-start gap-2">
      <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0">
        <dt className="text-xs text-muted-foreground">{label}</dt>
        {href ? (
          <dd className="truncate">
            <a href={href} target="_blank" rel="noopener noreferrer" className="font-medium text-primary hover:underline">
              {value}
            </a>
          </dd>
        ) : (
          <dd className="truncate font-medium">{value}</dd>
        )}
      </div>
    </div>
  )
}
