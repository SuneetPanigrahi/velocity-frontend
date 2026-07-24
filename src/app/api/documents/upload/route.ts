import { NextResponse } from "next/server"

const REQUEST_TIMEOUT_MS = 30_000

// Forwards the browser's FormData straight through to the backend, unmodified — passing a
// FormData object as fetch's body sets the correct multipart boundary automatically; setting
// Content-Type manually here would break it.
export async function POST(request: Request) {
  const backendBaseUrl = process.env.BACKEND_BASE_URL
  if (!backendBaseUrl) {
    console.error("[documents/upload] missing BACKEND_BASE_URL")
    return NextResponse.json({ error: "Document upload isn't available right now." }, { status: 503 })
  }

  const formData = await request.formData()
  const file = formData.get("file")
  if (!(file instanceof File) || file.size === 0) {
    console.error("[documents/upload] no file in request")
    return NextResponse.json({ error: "Choose a file to upload." }, { status: 400 })
  }

  try {
    const response = await fetch(`${backendBaseUrl}/api/v1/documents/upload`, {
      method: "POST",
      body: formData,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
    const data = await response.json()
    return NextResponse.json(data, { status: response.status })
  } catch (error) {
    console.error("[documents/upload] backend request failed", error)
    return NextResponse.json({ error: "Could not reach the document service." }, { status: 502 })
  }
}
