import { createFileRoute } from "@tanstack/react-router";

/** Readiness only; no credentials, model names or database rows are exposed. */
export const Route = createFileRoute("/api/health")({
  server: {
    handlers: {
      GET: async () => {
        const requestId = crypto.randomUUID();
        const headers = { "Cache-Control": "no-store", "X-Request-ID": requestId };
        try {
          const guest = process.env.CHAT_GATEWAY_HASH_SECRET;
          const thread = process.env.THREAD_SIGNING_SECRET;
          if (!guest || guest.length < 32 || !thread || thread.length < 32 || guest === thread)
            throw new Error("chat_security_environment_unavailable");
          const { ollamaModels, modelInstalled, modelForAgent, ollamaConfig } = await import("@/lib/ollama.server");
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { data, error } = await supabaseAdmin.from("bot_agents")
            .select("provider,deployment").in("provider", ["ollama", "foundry"])
            .eq("is_active", true).eq("public_access", true);
          if (error || !data?.length) throw new Error("database_or_agents_unavailable");
          const checks = await Promise.all([
            supabaseAdmin.from("chat_gateway_quota").select("bucket_key", { head: true }).limit(1),
            supabaseAdmin.from("chat_guest_state").select("visitor_id", { head: true }).limit(1),
            supabaseAdmin.from("chat_gateway_usage").select("request_id", { head: true }).limit(1),
          ]);
          if (checks.some(check => check.error)) throw new Error("chat_storage_unavailable");
          const models = await ollamaModels();
          if (!modelInstalled(models, ollamaConfig().model) ||
              data.some(agent => !modelInstalled(models, modelForAgent(agent))))
            throw new Error("ollama_model_unavailable");
          return Response.json({ status: "ok", service: "az-chatbot", provider: "ollama", requestId }, { headers });
        } catch {
          return Response.json({ status: "unavailable", requestId }, { status: 503, headers });
        }
      },
    },
  },
});
