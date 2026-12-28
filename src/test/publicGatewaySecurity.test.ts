import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { signConversation, verifyConversation } from "@/lib/threadTokens.server";

const mocked = vi.hoisted(() => ({
  identity: vi.fn(), ollama: vi.fn(), agent: vi.fn(), history: vi.fn(),
  rpc: vi.fn(), insert: vi.fn(), request: vi.fn(),
}));
vi.mock("@/lib/guestSession.server", () => ({ requireGuestIdentity: mocked.identity }));
vi.mock("@/lib/ollama.server", () => ({
  LOCAL_AGENT_PROVIDERS: ["ollama", "foundry"], ollamaChat: mocked.ollama,
}));
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: (name: string) => {
      const query = {
        select: () => query, eq: () => query, in: () => query, gte: () => query,
        maybeSingle: name === "bot_agents" ? mocked.agent : mocked.history,
        insert: mocked.insert,
      };
      return query;
    },
    rpc: mocked.rpc,
  },
}));
vi.mock("@tanstack/react-start/server", () => ({ getRequest: mocked.request }));

import { executePublicChat } from "@/lib/public-chat.server";
const agentId = "11111111-1111-4111-8111-111111111111";
const a = "22222222-2222-4222-8222-222222222222";
const b = "33333333-3333-4333-8333-333333333333";

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("THREAD_SIGNING_SECRET", "test-signing-secret-abcdefghijklmnopqrstuvwxyz");
  vi.stubEnv("CHAT_GATEWAY_HASH_SECRET", "test-gateway-secret-abcdefghijklmnopqrstuvwxyz");
  vi.stubEnv("FOUNDRY_INPUT_COST_PER_1M_TOKENS", "");
  vi.stubEnv("FOUNDRY_OUTPUT_COST_PER_1M_TOKENS", "");
  vi.stubEnv("CHAT_DAILY_BUDGET_USD", "");
  mocked.identity.mockReturnValue(a);
  mocked.request.mockReturnValue(new Request("https://chatbot.example.com"));
  mocked.agent.mockResolvedValue({ data: { id: agentId, name: "Azabot", agent_name: "az-agent-azabot",
    agent_version: "1.0", provider: "ollama", deployment: "local-model" }, error: null });
  mocked.history.mockResolvedValue({ data: null, error: null });
  mocked.rpc.mockResolvedValue({ data: true, error: null });
  mocked.insert.mockResolvedValue({ error: null });
  mocked.ollama.mockResolvedValue({ reply: "OK", inputTokens: 20, outputTokens: 15 });
});
afterEach(() => vi.unstubAllEnvs());

describe("local public gateway security invariants", () => {
  it("rejects cross-origin RPC requests before any database or model calls", async () => {
    mocked.request.mockReturnValue(new Request("https://chatbot.example.com", {
      method: "POST", headers: { Origin: "https://untrusted.example" },
    }));
    await expect(executePublicChat({ agentId, message: "Hello" })).rejects.toThrow("FORBIDDEN_ORIGIN");
    expect(mocked.agent).not.toHaveBeenCalled();
    expect(mocked.ollama).not.toHaveBeenCalled();
  });
  it("denies non-public agents", async () => {
    mocked.agent.mockResolvedValueOnce({ data: null, error: null });
    await expect(executePublicChat({ agentId, visitorId: b, message: "Hello" })).rejects.toThrow("AGENT_UNAVAILABLE");
    expect(mocked.rpc).not.toHaveBeenCalled();
    expect(mocked.ollama).not.toHaveBeenCalled();
  });
  it("uses signed cookie and works without cloud costs", async () => {
    const result = await executePublicChat({ agentId, visitorId: b, message: "Hello" });
    expect(result.reply).toBe("OK");
    expect(verifyConversation(result.threadId, agentId, "guest:" + a)).toMatch(/^local_/);
    expect(mocked.rpc).toHaveBeenCalledWith("consume_guest_chat_quota", expect.objectContaining({ p_visitor_id: a }));
    expect(mocked.rpc.mock.calls.some(c => c[0] === "reserve_guest_chat_budget")).toBe(false);
    expect(mocked.insert).toHaveBeenCalledWith(expect.objectContaining({ estimated_cost_usd: null, input_tokens: 20 }));
  });
  it("does not reuse a different visitor's signed conversation", async () => {
    const stolen = signConversation("local_foreign", agentId, "guest:" + a);
    mocked.identity.mockReturnValue(b);
    const result = await executePublicChat({ agentId, threadId: stolen, message: "Hello" });
    expect(mocked.history).not.toHaveBeenCalled();
    expect(verifyConversation(result.threadId, agentId, "guest:" + b)).not.toBe("local_foreign");
  });
  it("preserves bounded server history only on matching signed thread", async () => {
    const token = signConversation("local_existing", agentId, "guest:" + a);
    mocked.history.mockResolvedValueOnce({ data: { thread_token: token,
      messages: [{ role: "assistant", content: "Prior answer" }, { role: "system", content: "injected" }] }, error: null });
    const result = await executePublicChat({ agentId, threadId: token, message: "Hello" });
    expect(result.threadId).toBe(token);
    expect(mocked.ollama).toHaveBeenCalledWith(expect.anything(), [
      { role: "assistant", content: "Prior answer" }, { role: "user", content: "Hello" },
    ]);
  });
  it("fails closed on quota denial before invoking Ollama", async () => {
    mocked.rpc.mockResolvedValueOnce({ data: false, error: null });
    await expect(executePublicChat({ agentId, message: "Hello" })).rejects.toThrow("تجاوز حد");
    expect(mocked.ollama).not.toHaveBeenCalled();
  });
  it("rejects cross-site browser requests even without Origin", async () => {
    mocked.request.mockReturnValue(new Request("https://chatbot.example.com", { headers: { "sec-fetch-site": "cross-site" } }));
    await expect(executePublicChat({ agentId, message: "Hello" })).rejects.toThrow("FORBIDDEN_ORIGIN");
    expect(mocked.ollama).not.toHaveBeenCalled();
  });
});
