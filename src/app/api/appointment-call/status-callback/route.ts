import { NextResponse } from "next/server";

import { finalizeIncompleteCall, getCallState, markCallFailed } from "@/lib/appointment-call";

// Twilio's call-level status webhook — separate from /voice, which only fires once the call
// actually connects and TwiML starts running. This is what tells us the call is over by any
// route: never connected at all (no-answer/busy/rejected), or connected and then ended —
// normally (the agent said its piece and hung up, already resolved by then) or abruptly (the
// clinic side just hung up mid-conversation, which /voice never gets a last chance to react
// to). Either way, if our state is still "in_progress" once Twilio says the call is over, it
// needs to be resolved to *something* instead of leaving the UI stuck on "in progress" forever.
const NEVER_CONNECTED_STATUSES = new Set(["busy", "no-answer", "failed", "canceled"]);

export async function POST(request: Request) {
  const url = new URL(request.url);
  const callId = url.searchParams.get("callId");
  const form = await request.formData();
  const callStatus = form.get("CallStatus");

  if (callId && typeof callStatus === "string") {
    const state = getCallState(callId);
    if (state && state.status === "in_progress") {
      if (NEVER_CONNECTED_STATUSES.has(callStatus)) {
        console.log(`[appointment-call/status-callback] callId=${callId} ended before connecting: ${callStatus}`);
        markCallFailed(callId, `The call didn't go through (${callStatus.replace("-", " ")}). I'll try another nearby clinic.`);
      } else if (callStatus === "completed") {
        console.log(`[appointment-call/status-callback] callId=${callId} completed without a final turn — extracting best-effort summary`);
        await finalizeIncompleteCall(callId);
      }
    }
  }

  return new NextResponse(null, { status: 204 });
}
