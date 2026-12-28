// Shared local inference. No external tools are executed from model output.
import type { AgentDefinition, AgentRunResult, HistoryMessage } from "./types";
import { ollamaChat } from "@/lib/ollama.server";

export async function runAgent(agent: AgentDefinition, message: string, history: HistoryMessage[] = []): Promise<AgentRunResult> {
  try {
    const result = await ollamaChat({ provider: "ollama", name: agent.name, system_prompt: agent.prompt },
      [...history.slice(-8).map(m => ({ role: m.role, content: m.content.slice(0, 1000) })), { role: "user", content: message }]);
    return { reply: result.reply };
  } catch {
    return { reply: "تعذر معالجة الرسالة حالياً، يرجى المحاولة لاحقاً." };
  }
}
