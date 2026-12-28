import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { modelForAgent, modelInstalled, ollamaChat, ollamaConfig, ollamaModels } from "@/lib/ollama.server";

beforeEach(() => {
  vi.stubEnv("OLLAMA_BASE_URL", "http://127.0.0.1:11434");
  vi.stubEnv("OLLAMA_MODEL", "qwen3.5:4b");
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("Ollama local transport", () => {
  it("uses the local default for legacy Foundry agents; explicit Ollama agents can use another model", () => {
    expect(modelForAgent({ provider: "foundry", deployment: "old-cloud-agent" })).toBe("qwen3.5:4b");
    expect(modelForAgent({ provider: "ollama", deployment: "llama3.2:1b" })).toBe("llama3.2:1b");
    expect(() => modelForAgent({ provider: "azure-openai" })).toThrow("AGENT_UNAVAILABLE");
  });
  it("refuses arbitrary or nonlocal endpoints", () => {
    vi.stubEnv("OLLAMA_BASE_URL", "http://169.254.169.254");
    expect(ollamaConfig).toThrow("OLLAMA_INVALID_ENDPOINT");
  });
  it("matches installed models without downloading anything", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ models: [
      { name: "qwen3.5:4b" }, { name: "remote:latest", remote_host: "https://example.com" },
    ] })));
    expect(await ollamaModels()).toEqual(["qwen3.5:4b"]);
    expect(modelInstalled(["local:latest"], "local")).toBe(true);
  });
  it("sends server-selected model and bounded prompt, and extracts real response and usage", async () => {
    const mock = vi.fn()
      .mockResolvedValueOnce(Response.json({ models: [{ name: "qwen3.5:4b" }] }))
      .mockResolvedValueOnce(Response.json({ message: { content: "جاهز" }, prompt_eval_count: 10, eval_count: 3 }));
    vi.stubGlobal("fetch", mock);
    const result = await ollamaChat({ provider: "ollama", name: "عزبوت", max_tokens: 9000 }, [{ role: "user", content: "اختبار" }]);
    expect(result).toEqual({ reply: "جاهز", inputTokens: 10, outputTokens: 3 });
    expect(mock.mock.calls[1][0]).toBe("http://127.0.0.1:11434/api/chat");
    expect(JSON.parse(mock.mock.calls[1][1].body)).toMatchObject({ model: "qwen3.5:4b", stream: false, options: { num_predict: 1024 } });
  });
  it("does not invoke inference for a missing model", async () => {
    const mock = vi.fn().mockResolvedValue(Response.json({ models: [] }));
    vi.stubGlobal("fetch", mock);
    await expect(ollamaChat({ provider: "ollama", name: "Azabot" }, [{ role: "user", content: "Hello" }])).rejects.toThrow("OLLAMA_MODEL_UNAVAILABLE");
    expect(mock).toHaveBeenCalledTimes(1);
  });
});
