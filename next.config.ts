import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Next blocks cross-origin requests to dev-only assets/RSC data by default — the dev server
  // binds to localhost, so loading the app through the ngrok tunnel domain (used for Twilio's
  // webhooks, see PUBLIC_BASE_URL) would otherwise load the initial HTML fine but silently fail
  // to hydrate (no JS chunks, no interactivity — a static, unclickable page).
  allowedDevOrigins: ["*.ngrok-free.dev", "*.ngrok-free.app", "*.ngrok.io", "*.ngrok.app"],
};

export default nextConfig;
