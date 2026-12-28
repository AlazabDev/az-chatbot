/** Local inference only. The browser cannot choose an endpoint, model or tools. */
export const LOCAL_AGENT_PROVIDERS = ["ollama", "foundry"] as const;
export const isLocalAgent = (provider: string) => provider === "ollama" || provider === "foundry";

export type LocalAgent = {
  provider: string;
  deployment?: string | null;
  name: string;
  description?: string | null;
  system_prompt?: string;
  temperature?: number;
  max_tokens?: number;
};
export type LocalMessage = { role: "system" | "user" | "assistant"; content: string; images?: string[] };

export function ollamaConfig() {
  const url = new URL(process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434");
  if (url.protocol !== "http:" || !["127.0.0.1", "[::1]", "localhost"].includes(url.hostname) ||
      url.username || url.password || url.pathname !== "/" || url.search || url.hash)
    throw new Error("OLLAMA_INVALID_ENDPOINT");
  const model = process.env.OLLAMA_MODEL?.trim();
  if (!model || !validModel(model)) throw new Error("OLLAMA_MODEL_NOT_CONFIGURED");
  return { base: url.origin, model };
}

function validModel(model: string) {
  return /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,199}$/.test(model) && !model.includes("..") && !/(?:[:_-]cloud)(?:[:_-]|$)/i.test(model);
}

/** Preserve existing agent IDs and prompts while ignoring legacy cloud deployment names. */
export function modelForAgent(agent: Pick<LocalAgent, "provider" | "deployment">) {
  const { model } = ollamaConfig();
  if (!isLocalAgent(agent.provider)) throw new Error("AGENT_UNAVAILABLE");
  const selected = agent.provider === "ollama" ? agent.deployment?.trim() || model : model;
  if (!validModel(selected)) throw new Error("OLLAMA_INVALID_MODEL");
  return selected;
}

export function agentPrompt(agent: LocalAgent) {
  return [
    agent.system_prompt?.trim() || `أنت ${agent.name} في شركة العزب. ${agent.description || ""}`,
    "أجب بلغة المستخدم. لا تخترع معلومات أو أسعاراً أو أرقام طلبات. لا تدّع تنفيذ إجراءات أو الوصول إلى سجلات؛ أدوات الأنظمة الخارجية غير متاحة.",
  ].join("\n").slice(0, 8500);
}

export async function ollamaModels(): Promise<string[]> {
  const { base } = ollamaConfig();
  const response = await fetch(base + "/api/tags", { redirect: "error", signal: AbortSignal.timeout(3000) });
  if (!response.ok) throw new Error("OLLAMA_UNAVAILABLE");
  const body = await response.json() as { models?: Array<{ name?: string; model?: string; remote_host?: string; remote_model?: string }> };
  if (!Array.isArray(body.models)) throw new Error("OLLAMA_UNAVAILABLE");
  return body.models.filter(m => !m.remote_host && !m.remote_model).map(m => m.name || m.model || "").filter(validModel);
}

export function modelInstalled(models: string[], model: string) {
  return models.includes(model) || (!model.includes(":") && models.includes(model + ":latest"));
}

let inFlight = 0;
export async function ollamaChat(agent: LocalAgent, messages: LocalMessage[]) {
  const { base } = ollamaConfig();
  const model = modelForAgent(agent);
  if (inFlight >= 2) throw new Error("RATE_LIMITED");
  inFlight++;
  try {
    if (!modelInstalled(await ollamaModels(), model)) throw new Error("OLLAMA_MODEL_UNAVAILABLE");
    const response = await fetch(base + "/api/chat", {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(90_000),
      body: JSON.stringify({
        model, stream: false, messages: [{ role: "system", content: agentPrompt(agent) }, ...messages],
        options: { num_ctx: 8192, num_predict: Math.max(64, Math.min(1024, Math.floor(agent.max_tokens || 800))),
          temperature: Math.max(0, Math.min(2, agent.temperature ?? 0.7)) },
      }),
    });
    if (!response.ok) throw new Error(response.status === 429 ? "RATE_LIMITED" : "OLLAMA_UNAVAILABLE");
    const body = await response.json() as { message?: { content?: string }; prompt_eval_count?: number; eval_count?: number };
    const reply = body.message?.content?.trim();
    if (!reply) throw new Error("OLLAMA_EMPTY_RESPONSE");
    return { reply: reply.slice(0, 32000), inputTokens: body.prompt_eval_count ?? null, outputTokens: body.eval_count ?? null };
  } finally {
    inFlight--;
  }
}
