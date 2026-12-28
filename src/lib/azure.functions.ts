import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

async function assertAdmin(context: { supabase: SupabaseClient<Database>; userId: string }) {
  const { data, error } = await context.supabase.rpc("has_role", {
    _user_id: context.userId,
    _role: "admin",
  });
  if (error || !data) {
    throw new Error("Forbidden: admin role required.");
  }
}

interface AzureMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

interface AzureRequestData {
  endpoint: string;
  apiKey: string;
  deployment: string;
  apiVersion: string;
  temperature: number;
  maxTokens: number;
  messages: AzureMessage[];
}

export const callAzureOpenAI = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: AzureRequestData) => data)
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { ollamaChat } = await import("@/lib/ollama.server");
    const supplied = Array.isArray(data.messages) ? data.messages : [];
    const system = supplied.find(m => m?.role === "system" && typeof m.content === "string")?.content.slice(0, 8000);
    const messages = (Array.isArray(data.messages) ? data.messages : []).slice(-8)
      .filter(m => m && m.role !== "system" && typeof m.content === "string")
      .map(m => ({ role: "user" as const, content: m.content.slice(0, 1000) }));
    const result = await ollamaChat({ provider: "ollama", name: "عزبوت", system_prompt: system, temperature: data.temperature, max_tokens: data.maxTokens }, messages);
    return { reply: result.reply, usage: { total_tokens: (result.inputTokens ?? 0) + (result.outputTokens ?? 0) } };
  });

export const testAzureConnection = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: Omit<AzureRequestData, "messages" | "temperature" | "maxTokens">) => data)
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { ollamaModels, modelInstalled, ollamaConfig } = await import("@/lib/ollama.server");
    const ok = modelInstalled(await ollamaModels(), ollamaConfig().model);
    return { ok, status: ok ? 200 : 503, statusText: ok ? "Ollama ready" : "Model unavailable" };
  });
