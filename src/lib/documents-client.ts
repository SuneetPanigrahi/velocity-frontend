import { askResponseSchema, uploadResponseSchema, type UploadResponse } from "@/lib/documents"

// Thrown with the backend's own {error} message where available — e.g. "Document not found",
// "Failed to process file: TIKA-198: ..." — so callers can show it to the user as-is, the same
// convention as AuthApiError in auth-client.ts.
export class DocumentApiError extends Error {}

async function parseErrorMessage(response: Response): Promise<string> {
  const data = await response.json().catch(() => null)
  if (data && typeof data === "object" && "error" in data && typeof data.error === "string") {
    return data.error
  }
  return "Something went wrong. Please try again."
}

export async function uploadDocument(file: File): Promise<UploadResponse> {
  const formData = new FormData()
  formData.append("file", file)
  const response = await fetch("/api/documents/upload", { method: "POST", body: formData })
  if (!response.ok) throw new DocumentApiError(await parseErrorMessage(response))
  return uploadResponseSchema.parse(await response.json())
}

export async function askDocument(documentId: number, question: string): Promise<string> {
  const response = await fetch("/api/documents/ask", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ documentId, question }),
  })
  if (!response.ok) throw new DocumentApiError(await parseErrorMessage(response))
  return askResponseSchema.parse(await response.json()).answer
}
