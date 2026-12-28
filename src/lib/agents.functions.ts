import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export interface BotAgent {
  id: string;
  name: string;
  description: string | null;
  provider: string;
  agent_name: string | null;
  agent_version: string;
  deployment: string | null;
  system_prompt: string;
  temperature: number;
  max_tokens: number;
  is_default: boolean;
  is_active: boolean;
  public_access: boolean;
  sort_order: number;
  updated_at: string;
}

const COLUMNS =
  "id,name,description,provider,agent_name,agent_version,deployment,system_prompt,temperature,max_tokens,is_default,is_active,public_access,sort_order,updated_at";

async function assertAdmin(context: { supabase: SupabaseClient<Database>; userId: string }) {
  const { data: isAdmin } = await context.supabase.rpc("has_role", {
    _user_id: context.userId,
    _role: "admin",
  });
  if (!isAdmin) throw new Error("غير مصرح لك بهذا الإجراء");
}

export const listAgents = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context as never);
    const { data, error } = await context.supabase
      .from("bot_agents")
      .select(COLUMNS)
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true });
    if (error) throw new Error("تعذر تحميل قائمة الوكلاء");
    return (data ?? []) as BotAgent[];
  });

interface SaveAgentInput {
  id?: string | null;
  name: string;
  description?: string | null;
  provider: string;
  agent_name?: string | null;
  agent_version?: string;
  deployment?: string | null;
  system_prompt?: string;
  temperature?: number;
  max_tokens?: number;
  is_default?: boolean;
  is_active?: boolean;
  public_access?: boolean;
  sort_order?: number;
}

function clamp(n: number, min: number, max: number, fallback: number) {
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

export const saveAgent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: SaveAgentInput) => {
    if (!data || typeof data.name !== "string" || !data.name.trim()) {
      throw new Error("اسم الوكيل مطلوب");
    }
    if (data.provider !== "ollama") throw new Error("Ollama هو المزوّد المتاح حالياً");
    const provider = "ollama";
    if (data.public_access === true && !/^[a-zA-Z0-9_-]{1,128}$/.test(data.agent_name?.trim() || ""))
      throw new Error("معرّف الوكيل العام مطلوب (حروف وأرقام وشرطات فقط)");
    return {
      id: typeof data.id === "string" && data.id ? data.id : null,
      name: data.name.trim().slice(0, 120),
      description: (data.description ?? "").toString().slice(0, 500) || null,
      provider,
      agent_name: (data.agent_name ?? "").toString().trim().slice(0, 200) || null,
      agent_version: (data.agent_version ?? "1").toString().trim().slice(0, 20) || "1",
      deployment: (data.deployment ?? "").toString().trim().slice(0, 200) || null,
      system_prompt: (data.system_prompt ?? "").toString().slice(0, 8000),
      temperature: clamp(Number(data.temperature), 0, 2, 0.7),
      max_tokens: Math.round(clamp(Number(data.max_tokens), 64, 16000, 800)),
      is_default: Boolean(data.is_default),
      is_active: data.is_active !== false,
      public_access: data.public_access === true,
      sort_order: Math.round(clamp(Number(data.sort_order), 0, 999, 0)),
    };
  })
  .handler(async ({ data, context }) => {
    await assertAdmin(context as never);
    const { id, ...fields } = data;

    const { ollamaModels, modelInstalled, modelForAgent } = await import("@/lib/ollama.server");
    if (fields.is_active && !modelInstalled(await ollamaModels(), modelForAgent(fields))) throw new Error("النموذج غير مثبت محلياً");
    if (fields.is_default) {
      await context.supabase
        .from("bot_agents")
        .update({ is_default: false })
        .neq("id", id ?? "00000000-0000-0000-0000-000000000000");
    }

    const res = id
      ? await context.supabase
          .from("bot_agents")
          .update(fields)
          .eq("id", id)
          .select(COLUMNS)
          .single()
      : await context.supabase.from("bot_agents").insert(fields).select(COLUMNS).single();

    if (res.error) throw new Error("تعذر حفظ الوكيل");
    return res.data as BotAgent;
  });

export const deleteAgent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { id: string }) => {
    if (!data || typeof data.id !== "string") throw new Error("معرّف غير صالح");
    return { id: data.id };
  })
  .handler(async ({ data, context }) => {
    await assertAdmin(context as never);
    const { error } = await context.supabase.from("bot_agents").delete().eq("id", data.id);
    if (error) throw new Error("تعذر حذف الوكيل");
    return { ok: true };
  });

export const getOllamaStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context as never);
    try {
      const { ollamaModels, ollamaConfig, modelInstalled } = await import("@/lib/ollama.server");
      const { model } = ollamaConfig();
      const models = await ollamaModels();
      return { ready: modelInstalled(models, model), model, models };
    } catch {
      return { ready: false, model: "", models: [] as string[] };
    }
  });

export const testOllamaInference = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context as never);
    const { ollamaChat, ollamaConfig } = await import("@/lib/ollama.server");
    const started = Date.now();
    const result = await ollamaChat({ provider: "ollama", name: "اختبار عزبوت", max_tokens: 64 },
      [{ role: "user", content: "رد بكلمة واحدة: جاهز" }]);
    return { model: ollamaConfig().model, latencyMs: Date.now() - started, reply: result.reply.slice(0, 200) };
  });
