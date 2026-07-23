"use client"

import { HospitalIcon, RotateCcwIcon, ShareIcon, TriangleAlertIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { AiCouncilCard } from "@/components/cura/ai-council-card"
import { DoctorList } from "@/components/cura/doctor-list"
import { cn } from "@/lib/utils"
import { stripMarkdown } from "@/lib/text"
import type { TriageResult, Urgency } from "@/lib/cura"
import type { CouncilResult } from "@/lib/multi-llm-turn"

const urgencyStyles: Record<
  Urgency,
  { label: string; text: string; bg: string; border: string; badge: string }
> = {
  low: {
    label: "Low urgency",
    text: "text-emerald-600 dark:text-emerald-400",
    bg: "bg-emerald-500/10",
    border: "border-emerald-500/30",
    badge: "bg-emerald-500 text-white",
  },
  medium: {
    label: "Medium urgency",
    text: "text-amber-600 dark:text-amber-400",
    bg: "bg-amber-500/10",
    border: "border-amber-500/30",
    badge: "bg-amber-500 text-white",
  },
  high: {
    label: "High urgency",
    text: "text-orange-600 dark:text-orange-400",
    bg: "bg-orange-500/10",
    border: "border-orange-500/40",
    badge: "bg-orange-500 text-white",
  },
  emergency: {
    label: "Emergency",
    text: "text-red-600 dark:text-red-400",
    bg: "bg-red-500/10",
    border: "border-red-500/50",
    badge: "bg-red-600 text-white",
  },
}

type Props = {
  result: TriageResult
  onRestart: () => void
  onShare?: () => void
  // undefined only for the canned emergency-regex verdict, which never calls the 3-way turn
  // vote — every other verdict already has its council result by the time it's rendered.
  council?: CouncilResult
}

function VerdictCard({ result, onRestart, onShare, council }: Props) {
  const urgency = urgencyStyles[result.urgency]
  const isEmergency = result.urgency === "emergency"

  return (
    <div
      className={cn(
        "animate-in fade-in slide-in-from-bottom-2 overflow-hidden rounded-xl border bg-card duration-300",
        urgency.border
      )}
    >
      <div className={cn("p-4 sm:p-5", urgency.bg)}>
        <div className="flex flex-wrap items-center gap-2">
          <Badge className={cn("h-6 px-2.5 text-xs font-semibold", urgency.badge)}>
            {urgency.label}
          </Badge>
          {result.specialist && (
            <Badge variant="outline" className="h-6 gap-1 px-2.5 text-xs">
              <HospitalIcon className="size-3" />
              {result.specialist}
            </Badge>
          )}
        </div>
        <h3 className={cn("mt-3 text-lg font-semibold text-balance", urgency.text)}>
          {stripMarkdown(result.headline)}
        </h3>
        <p className="mt-1.5 whitespace-pre-line text-sm text-muted-foreground">
          {stripMarkdown(result.reasoning)}
        </p>
      </div>

      <div className="border-t p-4 sm:p-5">
        <p className="text-sm font-semibold">Seek urgent help if you notice</p>
        <ul className="mt-2 space-y-1.5">
          {result.redFlags.map((flag) => (
            <li key={flag} className="flex items-start gap-2 text-sm">
              <TriangleAlertIcon className="mt-0.5 size-3.5 shrink-0 text-amber-500" />
              <span>{stripMarkdown(flag)}</span>
            </li>
          ))}
        </ul>

        <div
          className={cn(
            "mt-3 rounded-lg border p-3",
            isEmergency ? "border-red-500/40 bg-red-500/5" : "border-border bg-muted/40"
          )}
        >
          <p className="text-sm font-semibold">Recommended next step</p>
          <p className="mt-0.5 whitespace-pre-line text-sm text-muted-foreground">
            {stripMarkdown(result.nextAction)}
          </p>
        </div>

        {/* Absent entirely (not just empty) for the canned emergency-regex verdict, which
            never calls the 3-way turn vote — this section just doesn't exist for it. */}
        {council && <AiCouncilCard council={council} />}

        <div className="mt-4">
          <DoctorList
            key={isEmergency ? "emergency" : (result.specialist ?? "general")}
            bookable={!isEmergency}
            specialist={isEmergency ? "Emergency room / hospital" : (result.specialist ?? "General physician")}
            triageResult={result}
          />
        </div>

        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          {onShare && (
            <Button onClick={onShare} className="gap-1.5">
              <ShareIcon className="size-4" />
              Save report for your doctor
            </Button>
          )}
          <Button variant="outline" onClick={onRestart} className="gap-1.5">
            <RotateCcwIcon className="size-4" />
            Start over
          </Button>
        </div>

        <p className="mt-3 text-xs text-muted-foreground">{result.disclaimer}</p>
      </div>
    </div>
  )
}

export { VerdictCard }
