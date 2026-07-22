import Anthropic from "@anthropic-ai/sdk"

export const runtime = "nodejs"

const client = new Anthropic()

const SYSTEM_PROMPT =
  "You are a helpful assistant embedded in this app. Answer questions clearly and concisely."

function isValidMessages(value: unknown): value is Anthropic.MessageParam[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every(
      (message) =>
        message &&
        (message.role === "user" || message.role === "assistant") &&
        typeof message.content === "string"
    )
  )
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null)

  if (!isValidMessages(body?.messages)) {
    return new Response("Invalid request body", { status: 400 })
  }

  const anthropicStream = client.messages.stream({
    model: "claude-opus-4-8",
    max_tokens: 1024,
    system: SYSTEM_PROMPT,
    messages: body.messages,
  })

  const encoder = new TextEncoder()
  const responseStream = new ReadableStream<Uint8Array>({
    start(controller) {
      anthropicStream.on("text", (delta) => {
        controller.enqueue(encoder.encode(delta))
      })
      anthropicStream.on("end", () => controller.close())
      anthropicStream.on("error", (error) => controller.error(error))
    },
    cancel() {
      anthropicStream.abort()
    },
  })

  return new Response(responseStream, {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  })
}
