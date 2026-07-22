export type PractoLocation = {
  city?: string | null
}

// Practo's city filter matches against its own city list, which still uses pre-renaming
// English names for some cities rather than the official/current name Nominatim returns.
// Confirmed mismatch: Nominatim's "Bengaluru" 404s on Practo, which expects "Bangalore".
// Add more entries here if another city is confirmed to mismatch the same way.
const CITY_NAME_OVERRIDES: Record<string, string> = {
  Bengaluru: "Bangalore",
}

function practoCityName(city: string): string {
  return CITY_NAME_OVERRIDES[city] ?? city
}

// Practo has no self-serve booking API (access requires a signed partner agreement) — this
// just builds a link to Practo's own public doctor-search results page. City is optional:
// Practo's site will ask the user for it directly if we don't have one yet.
//
// Deliberately just results_type + q + city — confirmed working directly against Practo.
// An earlier version added latitude/longitude/location_type (mirroring Practo's own
// geolocation-based search), but that broke real searches ("Sorry, we couldn't find what
// you were looking for"), so don't reintroduce it without confirming against the live site.
export function practoSearchUrl(specialist: string, location?: PractoLocation): string {
  const q = JSON.stringify([{ word: specialist, autocompleted: true, category: "subspeciality" }])
  const params = new URLSearchParams({ results_type: "doctor", q })

  if (location?.city) params.set("city", practoCityName(location.city))

  return `https://www.practo.com/search/doctors?${params.toString()}`
}
