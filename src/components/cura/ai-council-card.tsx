"use client"

import { CircleCheckIcon, CircleXIcon, ScaleIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"
import type { Urgency } from "@/lib/cura"
import type { CouncilResult } from "@/lib/multi-llm-turn"

// Mirrors verdict-card's urgencyStyles badge colors so a provider's individual call reads on
// the same visual scale as the main verdict badge above it — just not re-exported from there,
// since verdict-card owns the full palette (text/bg/border variants this card doesn't need).
const urgencyBadgeClass: Record<Urgency, string> = {
  low: "bg-emerald-500 text-white",
  medium: "bg-amber-500 text-white",
  high: "bg-orange-500 text-white",
  emergency: "bg-red-600 text-white",
}

const urgencyLabel: Record<Urgency, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  emergency: "Emergency",
}

type Props = {
  council: CouncilResult
}

// council is always fully resolved by the time this renders — the 3-way vote that produced it
// is what decided the verdict's own wording (see /api/cura-turn), not a separate async
// afterthought, so there's no loading state to show here.
function AiCouncilCard({ council }: Props) {
  return (
    <div className="mt-3 rounded-lg border border-border bg-muted/30 p-3">
      <div className="flex items-center gap-1.5 text-sm font-semibold">
        <ScaleIcon className="size-3.5 text-primary" />
        AI council cross-check
      </div>

      <div className="mt-2 flex flex-wrap gap-2">
        {council.votes.map((vote) => (
          <div key={vote.provider} className="flex items-center gap-1.5 rounded-md border bg-card px-2 py-1">
            {vote.ok ? (
              <CircleCheckIcon className="size-3 shrink-0 text-emerald-500" />
            ) : (
              <CircleXIcon className="size-3 shrink-0 text-muted-foreground" />
            )}
            <span className="text-xs font-medium">{vote.label}</span>
            {vote.ok && vote.urgency ? (
              <Badge className={cn("h-4.5 px-1.5 text-[10px] font-semibold", urgencyBadgeClass[vote.urgency])}>
                {urgencyLabel[vote.urgency]}
              </Badge>
            ) : (
              <span className="text-[10px] text-muted-foreground">unavailable</span>
            )}
          </div>
        ))}
      </div>

      {council.majorityUrgency ? (
        <p className="mt-2 text-xs text-muted-foreground">
          <span className="font-semibold text-foreground">
            {council.agreementCount} of {council.totalVoters}
          </span>{" "}
          model{council.totalVoters === 1 ? "" : "s"} agree: {urgencyLabel[council.majorityUrgency]} urgency.
        </p>
      ) : (
        <p className="mt-2 text-xs text-muted-foreground">No other models were reachable to cross-check this verdict.</p>
      )}

      {council.totalVoters < 3 && (
        <p className="mt-1 text-[11px] text-muted-foreground/70">
          {3 - council.totalVoters} model{3 - council.totalVoters === 1 ? "" : "s"} unavailable — check API keys are configured.
        </p>
      )}
    </div>
  )
}

export { AiCouncilCard }
