import { NextResponse } from "next/server";

import { getCallState } from "@/lib/appointment-call";

// Polled by the UI every couple of seconds while a call is in progress — deliberately just a
// read of the in-memory state Twilio's webhooks are updating, no polling of Twilio itself.
export async function GET(request: Request) {
  const callId = new URL(request.url).searchParams.get("callId");
  const state = callId ? getCallState(callId) : undefined;

  if (!state) {
    return NextResponse.json({ error: "Unknown call" }, { status: 404 });
  }

  return NextResponse.json({
    status: state.status,
    transcript: state.transcript,
    summary: state.summary,
  });
}
