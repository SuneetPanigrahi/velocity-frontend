"use client"

import { useEffect, useState } from "react"
import { CalendarPlusIcon, ExternalLinkIcon, HospitalIcon, NavigationIcon, PhoneCallIcon, PhoneIcon, SparklesIcon, StarIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { cn } from "@/lib/utils"
import { practoSearchUrl } from "@/lib/practo"
import { findCallBotHospital } from "@/lib/call-bot-hospitals"
import { CallBookingDialog } from "@/components/cura/call-booking-dialog"
import type { Doctor, TriageResult } from "@/lib/cura"

type Status = "idle" | "locating" | "loading" | "error" | "done"

// Self-sufficient: doesn't depend on the "Find nearby" search having run first, since a user
// may click this straight away. `cachedCity`/`onCityResolved` just avoid a second geolocation
// prompt if that search already ran (or runs later) in the same DoctorList instance.
function BookOnPractoButton({
  specialist,
  cachedCity,
  onCityResolved,
}: {
  specialist: string
  cachedCity: string | null
  onCityResolved: (city: string) => void
}) {
  function handleClick() {
    // Already know the city (e.g. "Find nearby" already ran) — open straight away, no need
    // to touch geolocation again.
    if (cachedCity) {
      window.open(practoSearchUrl(specialist, { city: cachedCity }), "_blank", "noopener,noreferrer")
      return
    }

    // Deliberately resolve geolocation BEFORE opening the tab, even though that means the
    // window.open() below isn't perfectly synchronous with the click anymore. window.open()
    // always steals focus to the new tab, and the geolocation permission prompt appears in
    // THIS tab — if we open Practo first, the user is looking at Practo when the prompt shows
    // up behind it, so it goes unnoticed and never gets answered. Asking first, while this
    // tab still has focus, is what actually gets the prompt seen and answered.
    if (!navigator.geolocation) {
      window.open(practoSearchUrl(specialist), "_blank", "noopener,noreferrer")
      return
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        fetch("/api/geocode", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ latitude: position.coords.latitude, longitude: position.coords.longitude }),
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            if (data?.city) onCityResolved(data.city)
            window.open(practoSearchUrl(specialist, { city: data?.city ?? null }), "_blank", "noopener,noreferrer")
          })
          .catch(() => {
            window.open(practoSearchUrl(specialist), "_blank", "noopener,noreferrer")
          })
      },
      () => {
        // Permission denied, or the user never answered — still open Practo rather than
        // leaving the click looking like it did nothing.
        window.open(practoSearchUrl(specialist), "_blank", "noopener,noreferrer")
      }
    )
  }

  return (
    <Button type="button" variant="outline" className="gap-1.5" onClick={handleClick}>
      <CalendarPlusIcon className="size-4" />
      Book on Practo{cachedCity ? ` (${cachedCity})` : ""}
    </Button>
  )
}

// Caller must render this with `key={specialist}` — that's what resets state when the
// specialist changes, instead of an internal effect.
function DoctorList({
  specialist,
  bookable = true,
  triageResult,
}: {
  specialist: string
  bookable?: boolean
  // Only needed for the "have AI call" flow (it fills in the agent's system prompt) — the
  // per-doctor call button stays hidden without it rather than opening a dialog it can't
  // actually submit.
  triageResult?: TriageResult
}) {
  const [status, setStatus] = useState<Status>("idle")
  const [doctors, setDoctors] = useState<Doctor[]>([])
  const [errorMessage, setErrorMessage] = useState("")
  const [callDoctor, setCallDoctor] = useState<Doctor | null>(null)
  const callDoctorHospital = callDoctor ? findCallBotHospital(callDoctor) : null
  // Opportunistic only — resolved from the same geolocation permission used for the nearby-
  // doctor search (or from BookOnPractoButton's own lookup), purely to pre-fill Practo's
  // city and avoid asking for location twice. Booking works fine without it.
  const [practoCity, setPractoCity] = useState<string | null>(null)

  useEffect(() => {
    // Silently pre-fill the city on mount, but only if the browser already has a standing
    // "granted" geolocation permission for this origin — that resolves instantly with no
    // prompt. If permission is still "prompt" or "denied", do nothing here and leave it to
    // the explicit click handlers below; asking for location without a user gesture (just
    // because a verdict rendered) would pop a permission prompt out of nowhere, which is
    // exactly what this component's click-driven design was set up to avoid.
    if (!navigator.geolocation || !navigator.permissions) return
    let cancelled = false

    navigator.permissions
      .query({ name: "geolocation" })
      .then((permissionStatus) => {
        if (cancelled || permissionStatus.state !== "granted") return
        navigator.geolocation.getCurrentPosition((position) => {
          if (cancelled) return
          fetch("/api/geocode", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ latitude: position.coords.latitude, longitude: position.coords.longitude }),
          })
            .then((r) => (r.ok ? r.json() : null))
            .then((data) => {
              if (!cancelled && data?.city) setPractoCity(data.city)
            })
            .catch(() => {})
        })
      })
      .catch(() => {})

    return () => {
      cancelled = true
    }
  }, [])

  function search() {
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
            body: JSON.stringify({ specialist, latitude, longitude }),
          })
          if (!res.ok) throw new Error(`Request failed with ${res.status}`)
          const data: Doctor[] = await res.json()
          setDoctors(data)
          setStatus("done")
        } catch {
          setStatus("error")
          setErrorMessage("Couldn't fetch nearby doctors. Please try again.")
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

  if (status === "idle") {
    return (
      <div className="flex flex-wrap gap-2">
        <Button onClick={search} className="gap-1.5">
          <HospitalIcon className="size-4" />
          Find a {specialist.toLowerCase()} nearby
        </Button>
        {bookable && <BookOnPractoButton specialist={specialist} cachedCity={practoCity} onCityResolved={setPractoCity} />}
      </div>
    )
  }

  if (status === "locating" || status === "loading") {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Spinner className="size-4" />
        {status === "locating" ? "Getting your location…" : `Finding nearby ${specialist.toLowerCase()}s…`}
      </div>
    )
  }

  if (status === "error") {
    return (
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm">
          <span>{errorMessage}</span>
          <Button size="sm" variant="outline" onClick={search}>
            Retry
          </Button>
        </div>
        {bookable && <BookOnPractoButton specialist={specialist} cachedCity={practoCity} onCityResolved={setPractoCity} />}
      </div>
    )
  }

  if (doctors.length === 0) {
    return (
      <div className="flex flex-col gap-2">
        <div className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
          No nearby {specialist.toLowerCase()}s found. Try a broader search area.
        </div>
        {bookable && <BookOnPractoButton specialist={specialist} cachedCity={practoCity} onCityResolved={setPractoCity} />}
      </div>
    )
  }

  return (
    <div>
      <p className="mb-2 text-sm font-semibold">Nearby {specialist.toLowerCase()}s</p>
      <ul className="space-y-2">
        {doctors.map((doctor) => {
          const callBotHospital = findCallBotHospital(doctor)
          return (
          <li
            key={doctor.placeId}
            className="rounded-lg border border-border bg-card p-3 transition-colors hover:border-primary/40"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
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
                      {doctor.distanceKm < 1
                        ? `${Math.round(doctor.distanceKm * 1000)} m`
                        : `${doctor.distanceKm.toFixed(1)} km`}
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
                        doctor.isOpenNow
                          ? "border-emerald-500/30 text-emerald-600 dark:text-emerald-400"
                          : "border-border text-muted-foreground"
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
            {bookable && triageResult && callBotHospital && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="mt-2 gap-1.5"
                onClick={() => setCallDoctor(doctor)}
              >
                <PhoneCallIcon className="size-3.5" />
                Have AI call to book
              </Button>
            )}
          </li>
          )
        })}
      </ul>
      {bookable && (
        <div className="mt-2">
          <BookOnPractoButton specialist={specialist} cachedCity={practoCity} onCityResolved={setPractoCity} />
        </div>
      )}
      {callDoctor && triageResult && callDoctorHospital && (
        <CallBookingDialog
          open={callDoctor !== null}
          onOpenChange={(next) => {
            if (!next) setCallDoctor(null)
          }}
          doctor={callDoctor}
          hospitalId={callDoctorHospital.id}
          specialist={specialist}
          result={triageResult}
        />
      )}
    </div>
  )
}

export { DoctorList, BookOnPractoButton }
