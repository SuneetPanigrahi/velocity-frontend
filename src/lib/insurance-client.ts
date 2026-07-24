import { insuranceCardSchema, type InsuranceCard, type NetworkMatch } from "@/lib/insurance"

export class InsuranceApiError extends Error {}

async function parseErrorMessage(response: Response): Promise<string> {
  const data = await response.json().catch(() => null)
  if (data && typeof data === "object" && "error" in data && typeof data.error === "string") return data.error
  return "Something went wrong. Please try again."
}

export async function extractInsuranceCard(file: File): Promise<InsuranceCard> {
  const formData = new FormData()
  formData.append("file", file)
  const response = await fetch("/api/insurance/extract", { method: "POST", body: formData })
  if (!response.ok) throw new InsuranceApiError(await parseErrorMessage(response))
  return insuranceCardSchema.parse(await response.json())
}

export async function matchNetworkHospitals(
  insurerName: string,
  hospitals: Array<{ placeId: string; name: string; address: string }>
): Promise<NetworkMatch[]> {
  const response = await fetch("/api/insurance/network-match", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ insurerName, hospitals }),
  })
  if (!response.ok) throw new InsuranceApiError(await parseErrorMessage(response))
  const data = await response.json()
  return data.matches
}
