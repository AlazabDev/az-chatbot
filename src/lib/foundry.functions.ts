// Legacy RPC names retained for deployed clients. No Microsoft requests are made.
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

const schema = z.object({
  agentId: z.string().uuid().nullish(),
  threadId: z.string().max(512).nullish(),
  message: z.string().trim().min(1).max(8000),
  attachments: z.array(z.object({ url: z.string(), name: z.string(), type: z.string() })).max(10).optional(),
});

export const foundryChat = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: z.input<typeof schema>) => schema.parse(data))
  .handler(async ({ data, context }) => {
    if (data.attachments?.length) throw new Error("المرفقات المخزنة غير مدعومة في Ollama حالياً.");
    const { resolveAgent } = await import("@/lib/agents.server");
    const agent = await resolveAgent(data.agentId);
    if (!agent) throw new Error("AGENT_UNAVAILABLE");
    const { executePublicChat } = await import("@/lib/public-chat.server");
    return executePublicChat({ agentId: agent.id, threadId: data.threadId, message: data.message }, context.userId);
  });

export type FoundryRealtimeSessionResult =
  | { supported: true; client_secret?: { value: string; expires_at: number }; id?: string; webrtc_url?: string }
  | { supported: false; reason: "realtime_not_configured" | "realtime_not_supported" | "realtime_unavailable"; status?: number };

export const foundryRealtimeSession = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((_: unknown) => ({}))
  .handler(async (): Promise<FoundryRealtimeSessionResult> => ({ supported: false, reason: "realtime_not_configured" }));
