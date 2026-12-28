// Ollama uses the existing browser speech fallback, not cloud WebRTC.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export type GuestRealtimeResult =
  | { supported: true; sdpAnswer: string; maxDurationSeconds: number }
  | { supported: false; reason: "not_configured" | "unavailable" };

export const guestRealtimeOffer = createServerFn({ method: "POST" })
  .inputValidator((data: { agentId: string; sdp: string }) =>
    z.object({ agentId: z.string().max(128), sdp: z.string().max(32000) }).parse(data))
  .handler(async (): Promise<GuestRealtimeResult> => ({ supported: false, reason: "not_configured" }));
