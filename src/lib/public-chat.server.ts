import { signConversation, verifyConversation } from "@/lib/threadTokens.server";
import { getRequest } from "@tanstack/react-start/server";
import { createHmac } from "node:crypto";
import { ollamaChat, LOCAL_AGENT_PROVIDERS, type LocalMessage } from "@/lib/ollama.server";
import { requireGuestIdentity } from "@/lib/guestSession.server";
import { guestDocumentContent, guestImageContent } from "@/lib/guestMedia.server";

/**
 * Resolve an address only from a header explicitly trusted by deployment configuration.
 * Without that configuration the global/visitor/agent DB quotas still apply.
 */
function clientIdentity(visitorId: string): string {
  const trustedHeader = process.env.CHAT_TRUSTED_IP_HEADER?.toLowerCase();
  const allowed = ["cf-connecting-ip", "x-real-ip", "x-forwarded-for"];
  let address: string | null = null;
  if (trustedHeader && allowed.includes(trustedHeader)) {
    const header = getRequest().headers.get(trustedHeader);
    address = header?.split(",")[0]?.trim() || null;
  }
  const secret = process.env.CHAT_GATEWAY_HASH_SECRET;
  if (!secret || secret.length < 32) throw new Error("Chat gateway signing secret is not configured");
  return createHmac("sha256", secret).update(address ? `ip:${address}` : `visitor:${visitorId}`).digest("hex");
}

async function enforceGuestLimit(visitorId: string, agentId: string): Promise<void> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin.rpc("consume_guest_chat_quota", {
    p_visitor_id: visitorId,
    p_ip_hash: clientIdentity(visitorId),
    p_agent_id: agentId,
  });
  if (error) {
    console.error("[chat-gateway] quota store unavailable", error.code);
    throw new Error("خدمة المحادثة غير متاحة مؤقتاً.");
  }
  if (data !== true) throw new Error("تم تجاوز حد استخدام المحادثة. حاول لاحقاً.");
}

export interface PublicChatInput {
  agentId: string;
  /** Legacy client hint only: the server uses its signed HttpOnly visitor cookie. */
  visitorId?: string;
  threadId?: string | null;
  message: string;
  attachments?: Array<{ url: string; name: string; type: string }>;
  images?: Array<{ dataUrl: string }>;
  documents?: Array<{ name: string; dataUrl: string }>;
}

export interface PublicChatResult {
  reply: string;
  threadId: string;
  agent: { id: string; name: string; version: string };
  requestId: string;
  latencyMs: number;
}

export async function executePublicChat(data: PublicChatInput, authenticatedUserId?: string): Promise<PublicChatResult> {
  const incoming = getRequest();
  const origin = incoming.headers.get("origin");
  if ((origin && origin !== new URL(incoming.url).origin) || incoming.headers.get("sec-fetch-site") === "cross-site") throw new Error("FORBIDDEN_ORIGIN");
  const guestKey = process.env.CHAT_GATEWAY_HASH_SECRET;
  const threadKey = process.env.THREAD_SIGNING_SECRET;
  if (!guestKey || guestKey.length < 32 || !threadKey || threadKey.length < 32 || guestKey === threadKey)
    throw new Error("CHAT_SECURITY_NOT_CONFIGURED");
  const requestId = crypto.randomUUID();
  const started = Date.now();
  if (data.attachments?.length) throw new Error("ATTACHMENTS_REQUIRE_AUTH");
  if ((data.images?.length || 0) > 2) throw new Error("TOO_MANY_IMAGES");
  if ((data.documents?.length || 0) > 1) throw new Error("TOO_MANY_DOCUMENTS");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: agent, error } = await supabaseAdmin.from("bot_agents")
    .select("id,name,description,agent_name,agent_version,provider,deployment,system_prompt,temperature,max_tokens")
    .eq("id", data.agentId).in("provider", [...LOCAL_AGENT_PROVIDERS])
    .eq("is_active", true).eq("public_access", true).maybeSingle();
  if (error || !agent) throw new Error("AGENT_UNAVAILABLE");

  const visitorId = authenticatedUserId || requireGuestIdentity();
  const visitorScope = authenticatedUserId ? `user:${visitorId}` : `guest:${visitorId}`;
  const verified = verifyConversation(data.threadId, agent.id, visitorScope);
  // Only bounded, server-owned history for this visitor and agent is sent to Ollama.
  await enforceGuestLimit(visitorId, data.agentId);
  const messages: LocalMessage[] = [];
  if (verified) {
    const { data: stored, error: historyReadError } = await supabaseAdmin.from("chat_guest_state")
      .select("thread_token,messages")
      .eq("visitor_id", visitorId).eq("agent_id", agent.id)
      .gte("updated_at", new Date(Date.now() - 30 * 86400_000).toISOString()).maybeSingle();
    if (historyReadError) throw new Error("CHAT_HISTORY_UNAVAILABLE");
    if (stored && stored.thread_token === data.threadId && Array.isArray(stored.messages)) {
      for (const item of stored.messages.slice(-8)) {
        if (item && typeof item === "object" && !Array.isArray(item) &&
          (item.role === "user" || item.role === "assistant") && typeof item.content === "string")
          messages.push({ role: item.role, content: item.content.slice(0, 1000) });
      }
    }
  }
  let content = data.message || "يرجى تحليل المرفق.";
  for (const doc of data.documents ?? []) {
    const validated = guestDocumentContent(doc);
    if (!/^data:text\/(plain|csv);base64,/.test(validated.file_data))
      throw new Error("UNSUPPORTED_LOCAL_DOCUMENT");
    const decoded = Buffer.from(validated.file_data.split(",")[1], "base64").toString("utf8");
    if (decoded.length > 8000) throw new Error("UNSUPPORTED_LOCAL_DOCUMENT");
    content += "\n\nمحتوى الملف:\n" + decoded;
  }
  const images = (data.images ?? []).map(item => guestImageContent(item).image_url.split(",")[1]);
  messages.push({ role: "user", content, ...(images.length ? { images } : {}) });
  const response = await ollamaChat(agent, messages);
  const { reply, inputTokens, outputTokens } = response;
  const latencyMs = Date.now() - started;
  // Local inference has no metered cloud API charge. Keep quota and usage accounting.
  const conversationId = verified?.startsWith("local_") ? verified : "local_" + crypto.randomUUID();
  const threadId = signConversation(conversationId, agent.id, visitorScope);
  const { error: metricError } = await supabaseAdmin.from("chat_gateway_usage").insert({
    request_id: requestId, agent_id: agent.id, outcome: "success", latency_ms: latencyMs,
    input_tokens: inputTokens, output_tokens: outputTokens, estimated_cost_usd: null,
  });
  if (metricError) console.warn("public_chat_usage_store_failed", requestId, metricError.code);
  const { error: historyError } = await supabaseAdmin.rpc("append_guest_chat_turn", {
    p_visitor_id: visitorId, p_agent_id: agent.id, p_thread_token: threadId,
    p_message: data.message, p_reply: reply,
  });
  if (historyError) console.warn("public_chat_history_failed", requestId, historyError.code);
  return {
    reply, threadId, agent: { id: agent.id, name: agent.agent_name || agent.name, version: agent.agent_version },
    requestId, latencyMs,
  };
}
