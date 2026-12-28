import type { ChatApiRequestMeta, ChatApiResponse, ChatFile } from "@/types/chat";
import { supabase } from "@/integrations/supabase/client";
import { listPublicAgents } from "@/lib/agents/dispatcher.functions";
import { foundryAgentChat } from "@/lib/foundry-live.functions";
import { getChatVisitorId } from "@/lib/chatStorage";

export interface SendMessageArgs {
  message: string;
  conversationId: string;
  files: File[];
  metadata: ChatApiRequestMeta;
  signal?: AbortSignal;
  agentId?: string;
}

export async function sendChatMessage({
  message,
  conversationId,
  files,
  agentId,
}: SendMessageArgs): Promise<ChatApiResponse> {
  const images: Array<{ dataUrl: string }> = [];
  const documents: Array<{ name: string; dataUrl: string }> = [];
  const inlineImages = files.length > 0 && files.every((file) =>
    ["image/jpeg", "image/png", "image/webp"].includes(file.type)
  );
  if (inlineImages && files.length <= 2 && files.every((file) => file.size <= 1_000_000)) {
    for (const file of files) {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error("تعذر قراءة الصورة."));
        reader.readAsDataURL(file);
      });
      images.push({ dataUrl });
    }
  } else if (
    files.length === 1 &&
    files[0].size <= 8000 &&
    [
      ["text/plain", ".txt"],
      ["text/csv", ".csv"],
    ].some(([mime, extension]) =>
      files[0].type === mime && files[0].name.toLowerCase().endsWith(extension))
  ) {
    const file = files[0];
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error("تعذر قراءة المرفق."));
      reader.readAsDataURL(file);
    });
    documents.push({ name: file.name, dataUrl });
  } else if (files.length > 0) {
    if (files.some(file => /\.(pdf|docx|xlsx)$/i.test(file.name))) throw new Error("تحليل PDF وOffice غير متاح في Ollama حالياً.");
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !authData.user) {
      throw new Error("الصور للزوار حتى 1MB للصورة (بحد أقصى صورتين)، وملف TXT أو CSV واحد حتى 8KB. الملفات الأخرى تتطلب تسجيل الدخول ولا يدعمها Ollama حالياً.");
    }
    throw new Error("Ollama لا يدعم المرفقات المخزنة حالياً. استخدم نصاً أو صورة صغيرة.");
  }

  const threadId = conversationId && conversationId.includes(".") ? conversationId : null;

  const agents = await listPublicAgents();
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const chosen = agents.find((agent) => agent.id === agentId || agent.slug === agentId);
  const selected = chosen ?? (!agentId || agentId === "az-agent-azabot"
    ? (agents.find((agent) => agent.isDefault) ?? agents[0])
    : null);
  if (!selected || (agentId && uuidPattern.test(agentId) && selected.id !== agentId)) {
    throw new Error("الوكيل المطلوب غير متاح للزوار.");
  }

  const visitorId = getChatVisitorId();

  const result = await foundryAgentChat({
    data: { agentId: selected.id, visitorId, threadId, message, attachments: [], images, documents },
  });
  return {
    reply: result.reply,
    conversationId: result.threadId,
    sources: [],
    actions: [],
  };
}

export function fileToChatFile(file: File): Promise<ChatFile> {
  return new Promise((resolve) => {
    const base: ChatFile = {
      id: crypto.randomUUID(),
      name: file.name,
      size: file.size,
      type: file.type,
    };
    if (file.type.startsWith("image/")) {
      const reader = new FileReader();
      reader.onload = () => resolve({ ...base, dataUrl: reader.result as string });
      reader.onerror = () => resolve(base);
      reader.readAsDataURL(file);
    } else {
      resolve(base);
    }
  });
}
