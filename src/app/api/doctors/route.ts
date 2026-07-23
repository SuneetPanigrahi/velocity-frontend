import { NextResponse } from "next/server";
import { z } from "zod";
import { doctorSchema, type Doctor } from "@/lib/cura";
import { listCallBotHospitalsNear } from "@/lib/call-bot-hospitals";

const requestSchema = z.object({
  specialist: z.string().min(1),
  latitude: z.number(),
  longitude: z.number(),
});

// Only the Places (New) response fields we actually render — the field mask below controls
// both what's returned and what's billed, so keep it minimal.
const placeResultSchema = z.object({
  id: z.string(),
  displayName: z.object({ text: z.string() }).optional(),
  formattedAddress: z.string().optional(),
  rating: z.number().optional(),
  userRatingCount: z.number().optional(),
  currentOpeningHours: z.object({ openNow: z.boolean().optional() }).optional(),
  googleMapsUri: z.string().optional(),
  internationalPhoneNumber: z.string().optional(),
  location: z.object({ latitude: z.number(), longitude: z.number() }).optional(),
});
const placesResponseSchema = z.object({ places: z.array(placeResultSchema).optional() });

const FIELD_MASK = [
  "places.id",
  "places.displayName",
  "places.formattedAddress",
  "places.rating",
  "places.userRatingCount",
  "places.currentOpeningHours.openNow",
  "places.googleMapsUri",
  "places.internationalPhoneNumber",
  "places.location",
].join(",");

const REQUEST_TIMEOUT_MS = 10_000;

// Straight-line (haversine) distance. Not driving distance — that would need the paid
// Routes API per result pair; crow-flies is close enough to rank "which clinic is nearest".
function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export async function POST(request: Request) {
  const body = requestSchema.safeParse(await request.json());
  if (!body.success) {
    console.error("[doctors] invalid request body", body.error.flatten());
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const { specialist, latitude, longitude } = body.data;
  console.log(`[doctors] request received, specialist="${specialist}" at (${latitude}, ${longitude})`);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const startedAt = Date.now();

  try {
    console.log("[doctors] calling Places API...");
    const res = await fetch("https://places.googleapis.com/v1/places:searchText", {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": process.env.GOOGLE_PLACES_API_KEY ?? "",
        "X-Goog-FieldMask": FIELD_MASK,
      },
      body: JSON.stringify({
        textQuery: `${specialist} near me`,
        // locationBias (not locationRestriction) lets nearby-but-outside-radius results
        // still appear, ranked lower — better recall for sparser areas.
        locationBias: { circle: { center: { latitude, longitude }, radius: 10_000 } },
        // Ask Google for the nearest matches up front; we still sort by computed distance
        // afterwards since rankPreference is a ranking hint, not a guarantee.
        rankPreference: "DISTANCE",
        maxResultCount: 8,
      }),
    });
    console.log(`[doctors] Places API responded in ${Date.now() - startedAt}ms, status ${res.status}`);

    if (!res.ok) {
      const errorBody = await res.text();
      console.error("[doctors] Places API error", res.status, errorBody);
      return NextResponse.json({ error: `Places API error: ${res.status}` }, { status: 502 });
    }

    const json = await res.json();
    const parsed = placesResponseSchema.safeParse(json);
    if (!parsed.success) {
      console.error("[doctors] response failed schema validation", parsed.error.flatten(), JSON.stringify(json));
      return NextResponse.json({ error: "Places response did not match the expected shape" }, { status: 502 });
    }

    const doctors: Doctor[] = (parsed.data.places ?? []).map((place) =>
      doctorSchema.parse({
        placeId: place.id,
        name: place.displayName?.text ?? "Unknown",
        address: place.formattedAddress ?? "Address unavailable",
        rating: place.rating ?? null,
        userRatingCount: place.userRatingCount ?? null,
        isOpenNow: place.currentOpeningHours?.openNow ?? null,
        mapsUrl: place.googleMapsUri ?? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place.displayName?.text ?? specialist)}`,
        phoneNumber: place.internationalPhoneNumber ?? null,
        distanceKm: place.location
          ? Math.round(haversineKm(latitude, longitude, place.location.latitude, place.location.longitude) * 10) / 10
          : null,
      }),
    );

    // Text Search only returns its own top-ranked handful of results, and that ranking is a
    // black box — an onboarded (AI-callable) hospital can be genuinely nearby and still not
    // make the cut. Force-include any onboarded hospital actually within the same radius used
    // for locationBias above, so "is AI booking available" never depends on Google's ranking
    // for this particular query wording.
    const alreadyIncluded = new Set(doctors.map((d) => d.placeId));
    for (const hospital of listCallBotHospitalsNear(latitude, longitude, 10)) {
      if (hospital.placeId && alreadyIncluded.has(hospital.placeId)) continue;
      doctors.push(
        doctorSchema.parse({
          placeId: hospital.placeId ?? hospital.id,
          name: hospital.name,
          address: hospital.address,
          rating: null,
          userRatingCount: null,
          isOpenNow: null,
          mapsUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(hospital.name)}`,
          phoneNumber: hospital.phoneNumber,
          distanceKm: Math.round(hospital.distanceKm * 10) / 10,
        }),
      );
    }

    // Nearest first; results without a location sink to the end.
    doctors.sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity));

    console.log(`[doctors] success, ${doctors.length} result(s)`);
    return NextResponse.json(doctors);
  } catch (error) {
    console.error(`[doctors] call failed after ${Date.now() - startedAt}ms:`, error);
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: `Places lookup failed: ${message}` }, { status: 502 });
  } finally {
    clearTimeout(timeout);
  }
}
