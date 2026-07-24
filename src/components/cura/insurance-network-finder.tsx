"use client"

import { useRef, useState } from "react"
import {
  ExternalLinkIcon,
  IdCardIcon,
  InfoIcon,
  NavigationIcon,
  PencilIcon,
  PhoneIcon,
  ShieldCheckIcon,
  SparklesIcon,
  StarIcon,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Spinner } from "@/components/ui/spinner"
import { cn } from "@/lib/utils"
import { extractInsuranceCard, matchNetworkHospitals, InsuranceApiError } from "@/lib/insurance-client"
import type { InsuranceCard, NetworkMatch } from "@/lib/insurance"
import type { Doctor } from "@/lib/cura"

const MAX_FILE_SIZE = 10 * 1024 * 1024

type Stage = "upload" | "reading" | "confirm" | "searching" | "done"

// Upload a photo of your insurance card → Gemini Vision reads the insurer off it → nearby
// hospitals come from the same real /api/doctors (Google Places) search used everywhere else
// in the app → an LLM flags which of those REAL results are likely/possibly in that insurer's
// network, based on general knowledge of major-chain empanelment. Deliberately not a static
// list: everything here is driven by whatever card you upload and wherever you actually are.
function InsuranceNetworkFinder() {
  const [stage, setStage] = useState<Stage>("upload")
  const [dragActive, setDragActive] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [card, setCard] = useState<InsuranceCard | null>(null)
  const [insurerName, setInsurerName] = useState("")
  const [hospitals, setHospitals] = useState<Doctor[]>([])
  const [matches, setMatches] = useState<NetworkMatch[]>([])
  const [matchError, setMatchError] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  async function handleFile(file: File) {
    setError(null)
    if (file.size > MAX_FILE_SIZE) {
      setError("That image is larger than 10MB — try a smaller one.")
      return
    }
    setStage("reading")
    try {
      const result = await extractInsuranceCard(file)
      setCard(result)
      setInsurerName(result.insurerName ?? "")
      setStage("confirm")
    } catch (err) {
      setError(err instanceof InsuranceApiError ? err.message : "Could not read that card. Please try again.")
      setStage("upload")
    }
  }

  function findNetworkHospitals() {
    const trimmed = insurerName.trim()
    if (!trimmed) {
      setError("Enter your insurer's name — it wasn't legible on the card.")
      return
    }
    setError(null)
    if (!navigator.geolocation) {
      setError("Your browser doesn't support location lookup.")
      return
    }

    setStage("searching")
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const { latitude, longitude } = position.coords
        try {
          const res = await fetch("/api/doctors", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ specialist: "hospital", latitude, longitude }),
          })
          if (!res.ok) throw new Error(`Request failed with ${res.status}`)
          const data: Doctor[] = await res.json()
          setHospitals(data)
          setStage("done")

          // Network matching runs after the list is already visible — a failure here still
          // leaves a genuinely useful "nearby hospitals" list, just without the network badges.
          try {
            const result = await matchNetworkHospitals(
              trimmed,
              data.map((d) => ({ placeId: d.placeId, name: d.name, address: d.address }))
            )
            setMatches(result)
          } catch (err) {
            setMatchError(err instanceof InsuranceApiError ? err.message : "Could not check network status for these hospitals.")
          }
        } catch {
          setError("Couldn't fetch nearby hospitals. Please try again.")
          setStage("confirm")
        }
      },
      () => {
        setError("Location permission was denied, so nearby results can't be shown.")
        setStage("confirm")
      }
    )
  }

  function reset() {
    setStage("upload")
    setCard(null)
    setInsurerName("")
    setHospitals([])
    setMatches([])
    setMatchError(null)
    setError(null)
  }

  if (stage === "upload" || stage === "reading") {
    return (
      <div className="space-y-3">
        <div
          onClick={() => stage === "upload" && fileInputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault()
            if (stage === "upload") setDragActive(true)
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDragActive(false)
            const file = e.dataTransfer.files?.[0]
            if (file && stage === "upload") void handleFile(file)
          }}
          className={cn(
            "flex w-full flex-col items-center gap-3 rounded-2xl border-2 border-dashed px-8 py-12 text-center transition-colors",
            stage === "upload" && "cursor-pointer",
            dragActive ? "border-primary bg-primary/5" : "border-border hover:border-primary/40 hover:bg-muted/30"
          )}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) void handleFile(file)
              e.target.value = ""
            }}
          />
          <div className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
            {stage === "reading" ? <Spinner className="size-5" /> : <IdCardIcon className="size-6" />}
          </div>
          {stage === "reading" ? (
            <p className="text-sm font-medium">Reading your insurance card…</p>
          ) : (
            <>
              <p className="text-sm font-medium">Drag & drop a photo of your insurance card, or click to browse</p>
              <p className="text-xs text-muted-foreground">JPG, PNG, or a screenshot — up to 10MB</p>
            </>
          )}
        </div>
        {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      </div>
    )
  }

  if (stage === "confirm" || stage === "searching") {
    return (
      <div className="space-y-4">
        {card && card.confidence === "low" && (
          <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
            <InfoIcon className="mt-0.5 size-3.5 shrink-0" />
            <span>{card.notes || "This didn't look clearly like an insurance card — double-check the details below before continuing."}</span>
          </div>
        )}

        <div className="grid gap-3 rounded-xl border bg-card p-4 sm:grid-cols-2">
          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor="insurer-name" className="flex items-center gap-1.5 text-xs">
              <PencilIcon className="size-3" />
              Insurer name {card?.insurerName ? "(from your card — edit if wrong)" : "(not legible — enter it manually)"}
            </Label>
            <Input id="insurer-name" value={insurerName} onChange={(e) => setInsurerName(e.target.value)} placeholder="e.g. Star Health" disabled={stage === "searching"} />
          </div>
          {card?.memberName && (
            <div>
              <span className="block text-[10px] uppercase font-semibold text-muted-foreground">Member</span>
              <span className="text-sm">{card.memberName}</span>
            </div>
          )}
          {card?.policyNumber && (
            <div>
              <span className="block text-[10px] uppercase font-semibold text-muted-foreground">Policy number</span>
              <span className="text-sm font-mono">{card.policyNumber}</span>
            </div>
          )}
          {card?.planType && (
            <div>
              <span className="block text-[10px] uppercase font-semibold text-muted-foreground">Plan</span>
              <span className="text-sm">{card.planType}</span>
            </div>
          )}
        </div>

        {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}

        <div className="flex flex-wrap gap-2">
          <Button onClick={findNetworkHospitals} disabled={stage === "searching"} className="gap-1.5">
            {stage === "searching" ? <Spinner className="size-4" /> : <ShieldCheckIcon className="size-4" />}
            {stage === "searching" ? "Finding nearby hospitals…" : "Find network hospitals near me"}
          </Button>
          <Button type="button" variant="outline" onClick={reset} disabled={stage === "searching"}>
            Upload a different card
          </Button>
        </div>
      </div>
    )
  }

  // stage === "done"
  return (
    <div className="space-y-4">
      <div className="flex items-start gap-2 rounded-lg border border-primary/20 bg-primary/5 px-3 py-2 text-xs text-muted-foreground">
        <InfoIcon className="mt-0.5 size-3.5 shrink-0 text-primary" />
        <span>
          &quot;Likely&quot;/&quot;Possible network&quot; badges are an AI estimate based on general knowledge of hospital chain
          empanelment for <strong className="text-foreground">{insurerName}</strong> — not a live feed from your insurer.
          Always confirm cashless status with the hospital or {insurerName} directly before your visit.
        </span>
      </div>

      {matchError && (
        <p className="text-xs text-amber-600 dark:text-amber-400">{matchError} Showing all nearby hospitals instead.</p>
      )}

      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold">Nearby hospitals</p>
        <Button type="button" variant="ghost" size="sm" onClick={reset}>
          Start over
        </Button>
      </div>

      {hospitals.length === 0 ? (
        <div className="rounded-lg border border-border bg-muted/40 px-3 py-6 text-center text-sm text-muted-foreground">
          No nearby hospitals found. Try again from a different location.
        </div>
      ) : (
        <ul className="space-y-2">
          {hospitals.map((hospital) => {
            const match = matches.find((m) => m.placeId === hospital.placeId)
            return (
              <li key={hospital.placeId} className="rounded-xl border bg-card p-4 transition-colors hover:border-primary/40 hover:shadow-sm">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="text-sm font-semibold">{hospital.name}</p>
                      {match && (
                        <Badge
                          variant="outline"
                          className={cn(
                            "gap-1",
                            match.likelihood === "likely" ? "border-emerald-500/40 text-emerald-600 dark:text-emerald-400" : "border-amber-500/40 text-amber-600 dark:text-amber-400"
                          )}
                        >
                          <SparklesIcon className="size-3" />
                          {match.likelihood === "likely" ? "Likely network hospital" : "Possible network hospital"}
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">{hospital.address}</p>
                    {match && <p className="mt-1 text-xs text-muted-foreground italic">{match.reason}</p>}
                    <div className="mt-1.5 flex flex-wrap items-center gap-2">
                      {hospital.distanceKm !== null && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary tabular-nums">
                          <NavigationIcon className="size-3" />
                          {hospital.distanceKm < 1 ? `${Math.round(hospital.distanceKm * 1000)} m` : `${hospital.distanceKm.toFixed(1)} km`}
                        </span>
                      )}
                      {hospital.rating !== null && (
                        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground tabular-nums">
                          <StarIcon className="size-3 fill-amber-400 text-amber-400" />
                          {hospital.rating.toFixed(1)}
                          {hospital.userRatingCount ? ` (${hospital.userRatingCount})` : ""}
                        </span>
                      )}
                      {hospital.isOpenNow !== null && (
                        <span
                          className={cn(
                            "rounded-full border px-2 py-0.5 text-xs",
                            hospital.isOpenNow ? "border-emerald-500/30 text-emerald-600 dark:text-emerald-400" : "border-border text-muted-foreground"
                          )}
                        >
                          {hospital.isOpenNow ? "Open now" : "Closed"}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    {hospital.phoneNumber && (
                      <a
                        href={`tel:${hospital.phoneNumber.replace(/[^\d+]/g, "")}`}
                        aria-label={`Call ${hospital.name} at ${hospital.phoneNumber}`}
                        className="text-muted-foreground hover:text-foreground"
                      >
                        <PhoneIcon className="size-4" />
                      </a>
                    )}
                    <a
                      href={hospital.mapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Open ${hospital.name} in Maps`}
                      className="text-muted-foreground hover:text-foreground"
                    >
                      <ExternalLinkIcon className="size-4" />
                    </a>
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

export { InsuranceNetworkFinder }
