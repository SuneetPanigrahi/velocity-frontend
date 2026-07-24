"use client"

import { useMemo, useState } from "react"
import {
  CalendarPlusIcon,
  ExternalLinkIcon,
  HospitalIcon,
  NavigationIcon,
  PhoneCallIcon,
  PhoneIcon,
  SearchIcon,
  SparklesIcon,
  StarIcon,
  XIcon,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { cn } from "@/lib/utils"
import { practoSearchUrl } from "@/lib/practo"
import { findCallBotHospital } from "@/lib/call-bot-hospitals"
import { CallBookingDialog } from "@/components/cura/call-booking-dialog"
import { disclaimer, type Doctor, type TriageResult } from "@/lib/cura"

// A general clinic search has no prior symptom assessment to base a booking call on — this
// stands in for one so the existing CallBookingDialog/agent-call machinery (built around a
// TriageResult) works unmodified. Kept honest: the agent's phone script is built from
// `reasoning`/`headline` below, so both plainly say this is a general booking, not a
// diagnosis-driven one.
function buildGeneralBookingResult(specialist: string): TriageResult {
  return {
    done: true,
    urgency: "low",
    specialist,
    headline: "General consultation booking",
    reasoning: `Patient is booking a ${specialist.toLowerCase()} consultation directly from the clinic directory, without a prior AI symptom assessment.`,
    redFlags: [],
    nextAction: "Confirm the appointment details with the clinic.",
    disclaimer,
    symptoms: [],
    timeline: [],
    medicalHistory: [],
    reportFindings: [],
  }
}

const CATEGORIES = [
  "General physician",
  "Cardiologist",
  "Dermatologist",
  "ENT specialist",
  "Orthopedist",
  "Pediatrician",
  "Gynecologist",
  "Dentist",
  "Ophthalmologist",
]

type Status = "idle" | "locating" | "loading" | "error" | "done"
type SortKey = "distance" | "rating" | "reviews"

const SORT_LABELS: Record<SortKey, string> = {
  distance: "Distance",
  rating: "Rating",
  reviews: "Most reviewed",
}

// A standalone "browse clinics directly" experience — the Dashboard's "Book Clinic
// Consultation" quick action, for a patient who wants to book without going through symptom
// triage first. Fetches from the same /api/doctors endpoint DoctorList uses (same Google
// Places-backed data, same onboarded call-bot allowlist for AI booking), but adds a category
// picker plus client-side sort/filter — all derived from fields /api/doctors already returns
// (distanceKm, rating, userRatingCount, isOpenNow), so no new backend/API surface is needed.
function HospitalFinder() {
  const [specialist, setSpecialist] = useState(CATEGORIES[0])
  const [status, setStatus] = useState<Status>("idle")
  const [doctors, setDoctors] = useState<Doctor[]>([])
  const [errorMessage, setErrorMessage] = useState("")
  const [sortKey, setSortKey] = useState<SortKey>("distance")
  // Two jobs: filters the already-loaded list by name/address instantly as you type, and —
  // since /api/doctors' "specialist" field is really just a free-text Places query — doubles
  // as the query itself when you hit Search, so you can look up a hospital directly by name
  // instead of only browsing by category.
  const [nameQuery, setNameQuery] = useState("")
  const [openNowOnly, setOpenNowOnly] = useState(false)
  const [aiOnly, setAiOnly] = useState(false)
  const [callDoctor, setCallDoctor] = useState<Doctor | null>(null)
  const [practoCity, setPractoCity] = useState<string | null>(null)

  const callDoctorHospital = callDoctor ? findCallBotHospital(callDoctor) : null
  const generalBookingResult = useMemo(() => buildGeneralBookingResult(specialist), [specialist])

  function search(nextSpecialist: string) {
    if (!navigator.geolocation) {
      setStatus("error")
      setErrorMessage("Your browser doesn't support location lookup.")
      return
    }

    setStatus("locating")
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const { latitude, longitude } = position.coords

        setStatus("loading")
        try {
          const res = await fetch("/api/doctors", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ specialist: nextSpecialist, latitude, longitude }),
          })
          if (!res.ok) throw new Error(`Request failed with ${res.status}`)
          const data: Doctor[] = await res.json()
          setDoctors(data)
          setStatus("done")
        } catch {
          setStatus("error")
          setErrorMessage("Couldn't fetch nearby clinics. Please try again.")
        }

        void fetch("/api/geocode", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ latitude, longitude }),
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            if (data?.city) setPractoCity(data.city)
          })
          .catch(() => {})
      },
      () => {
        setStatus("error")
        setErrorMessage("Location permission was denied, so nearby results can't be shown.")
      }
    )
  }

  function handleCategoryClick(category: string) {
    setSpecialist(category)
    setNameQuery("")
    if (status !== "idle") search(category)
  }

  function handleNameSearch(event: React.FormEvent) {
    event.preventDefault()
    const trimmed = nameQuery.trim()
    if (!trimmed) return
    setSpecialist(trimmed)
    search(trimmed)
  }

  const visibleDoctors = useMemo(() => {
    let list = doctors
    // Instant client-side narrowing as you type — separate from the Search button above,
    // which instead fires a fresh Places query using the same text.
    const q = nameQuery.trim().toLowerCase()
    if (q) list = list.filter((d) => d.name.toLowerCase().includes(q) || d.address.toLowerCase().includes(q))
    if (openNowOnly) list = list.filter((d) => d.isOpenNow === true)
    if (aiOnly) list = list.filter((d) => findCallBotHospital(d) !== null)

    const sorted = [...list]
    if (sortKey === "rating") sorted.sort((a, b) => (b.rating ?? -1) - (a.rating ?? -1))
    else if (sortKey === "reviews") sorted.sort((a, b) => (b.userRatingCount ?? -1) - (a.userRatingCount ?? -1))
    else sorted.sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity))
    return sorted
  }, [doctors, nameQuery, openNowOnly, aiOnly, sortKey])

  return (
    <div className="space-y-4">
      {/* Search by hospital/clinic name — filters the current list as you type, and Search
          fires a fresh nearby lookup using the typed name directly (useful when the place you
          want isn't in the current category's results). */}
      <form onSubmit={handleNameSearch} className="flex gap-2">
        <div className="relative flex-1">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={nameQuery}
            onChange={(e) => setNameQuery(e.target.value)}
            placeholder="Search by hospital or clinic name…"
            className="pl-8"
            aria-label="Search by hospital or clinic name"
          />
          {nameQuery && (
            <button
              type="button"
              onClick={() => setNameQuery("")}
              aria-label="Clear search"
              className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <XIcon className="size-3.5" />
            </button>
          )}
        </div>
        <Button type="submit" variant="outline" className="gap-1.5 shrink-0" disabled={!nameQuery.trim()}>
          <SearchIcon className="size-3.5" />
          Search
        </Button>
      </form>

      {/* Category picker */}
      <div className="flex flex-wrap gap-2">
        {CATEGORIES.map((category) => (
          <button
            key={category}
            type="button"
            onClick={() => handleCategoryClick(category)}
            className={cn(
              "rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
              specialist === category
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground"
            )}
          >
            {category}
          </button>
        ))}
      </div>

      {status === "idle" && (
        <Button onClick={() => search(specialist)} className="gap-1.5">
          <HospitalIcon className="size-4" />
          Find {specialist.toLowerCase()}s near me
        </Button>
      )}

      {(status === "locating" || status === "loading") && (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner className="size-4" />
          {status === "locating" ? "Getting your location…" : `Finding nearby ${specialist.toLowerCase()}s…`}
        </div>
      )}

      {status === "error" && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm">
          <span>{errorMessage}</span>
          <Button size="sm" variant="outline" onClick={() => search(specialist)}>
            Retry
          </Button>
        </div>
      )}

      {status === "done" && (
        <>
          {/* Sort + filter bar — every option here is derived from fields /api/doctors
              already returns, no extra Places fetch needed. */}
          <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-muted/20 p-3 text-xs">
            <span className="font-semibold text-muted-foreground">Sort by</span>
            {(Object.keys(SORT_LABELS) as SortKey[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setSortKey(key)}
                className={cn(
                  "rounded-full border px-2.5 py-1 transition-colors",
                  sortKey === key ? "border-primary bg-primary/10 font-semibold text-primary" : "border-border text-muted-foreground hover:text-foreground"
                )}
              >
                {SORT_LABELS[key]}
              </button>
            ))}
            <span className="mx-1 h-4 w-px bg-border" />
            <label className="flex cursor-pointer items-center gap-1.5 text-muted-foreground hover:text-foreground">
              <input type="checkbox" checked={openNowOnly} onChange={(e) => setOpenNowOnly(e.target.checked)} className="accent-primary" />
              Open now
            </label>
            <label className="flex cursor-pointer items-center gap-1.5 text-muted-foreground hover:text-foreground">
              <input type="checkbox" checked={aiOnly} onChange={(e) => setAiOnly(e.target.checked)} className="accent-primary" />
              AI booking available
            </label>
            <span className="ml-auto text-muted-foreground tabular-nums">
              {visibleDoctors.length} of {doctors.length} shown
            </span>
          </div>

          {visibleDoctors.length === 0 ? (
            <div className="rounded-lg border border-border bg-muted/40 px-3 py-6 text-center text-sm text-muted-foreground">
              No clinics match these filters. Try broadening them.
            </div>
          ) : (
            <ul className="space-y-2">
              {visibleDoctors.map((doctor) => {
                const callBotHospital = findCallBotHospital(doctor)
                return (
                  <li key={doctor.placeId} className="rounded-xl border bg-card p-4 transition-colors hover:border-primary/40 hover:shadow-sm">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="text-sm font-semibold">{doctor.name}</p>
                          {callBotHospital && (
                            <Badge variant="outline" className="gap-1 border-primary/30 text-primary">
                              <SparklesIcon className="size-3" />
                              AI booking available
                            </Badge>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground">{doctor.address}</p>
                        <div className="mt-1.5 flex flex-wrap items-center gap-2">
                          {doctor.distanceKm !== null && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary tabular-nums">
                              <NavigationIcon className="size-3" />
                              {doctor.distanceKm < 1 ? `${Math.round(doctor.distanceKm * 1000)} m` : `${doctor.distanceKm.toFixed(1)} km`}
                            </span>
                          )}
                          {doctor.rating !== null && (
                            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground tabular-nums">
                              <StarIcon className="size-3 fill-amber-400 text-amber-400" />
                              {doctor.rating.toFixed(1)}
                              {doctor.userRatingCount ? ` (${doctor.userRatingCount})` : ""}
                            </span>
                          )}
                          {doctor.isOpenNow !== null && (
                            <span
                              className={cn(
                                "rounded-full border px-2 py-0.5 text-xs",
                                doctor.isOpenNow ? "border-emerald-500/30 text-emerald-600 dark:text-emerald-400" : "border-border text-muted-foreground"
                              )}
                            >
                              {doctor.isOpenNow ? "Open now" : "Closed"}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-3">
                        {doctor.phoneNumber && (
                          <a
                            href={`tel:${doctor.phoneNumber.replace(/[^\d+]/g, "")}`}
                            aria-label={`Call ${doctor.name} at ${doctor.phoneNumber}`}
                            className="text-muted-foreground hover:text-foreground"
                          >
                            <PhoneIcon className="size-4" />
                          </a>
                        )}
                        <a
                          href={doctor.mapsUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Open ${doctor.name} in Maps`}
                          className="text-muted-foreground hover:text-foreground"
                        >
                          <ExternalLinkIcon className="size-4" />
                        </a>
                      </div>
                    </div>
                    {callBotHospital && (
                      <Button type="button" size="sm" variant="outline" className="mt-3 gap-1.5" onClick={() => setCallDoctor(doctor)}>
                        <PhoneCallIcon className="size-3.5" />
                        Have AI call to book
                      </Button>
                    )}
                  </li>
                )
              })}
            </ul>
          )}

          <Button
            type="button"
            variant="outline"
            className="gap-1.5"
            onClick={() => window.open(practoSearchUrl(specialist, { city: practoCity }), "_blank", "noopener,noreferrer")}
          >
            <CalendarPlusIcon className="size-4" />
            Book on Practo{practoCity ? ` (${practoCity})` : ""}
          </Button>
        </>
      )}

      {callDoctor && callDoctorHospital && (
        <CallBookingDialog
          open={callDoctor !== null}
          onOpenChange={(next) => {
            if (!next) setCallDoctor(null)
          }}
          doctor={callDoctor}
          hospitalId={callDoctorHospital.id}
          specialist={specialist}
          result={generalBookingResult}
        />
      )}
    </div>
  )
}

export { HospitalFinder }
