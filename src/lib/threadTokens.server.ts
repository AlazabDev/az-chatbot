import { createHmac, timingSafeEqual } from "node:crypto";

function secret(): string {
  const value = process.env.THREAD_SIGNING_SECRET;
  if (!value || value.length < 32) throw new Error("Server thread signing secret is missing or too short");
  return value;
}

export function signConversation(id: string, agentId: string, userId: string): string {
  const signature = createHmac("sha256", secret())
    .update("conversation-v1:" + JSON.stringify([userId, agentId, id])).digest("hex");
  return `${id}.${signature}`;
}

export function verifyConversation(token: string | null | undefined, agentId: string, userId: string): string | null {
  if (!token || token.length > 512) return null;
  const index = token.lastIndexOf(".");
  const id = token.slice(0, index);
  const signature = token.slice(index + 1);
  if (index < 1 || !/^[a-zA-Z0-9_-]+$/.test(id) || !/^[0-9a-f]{64}$/.test(signature)) return null;
  const expected = createHmac("sha256", secret())
    .update("conversation-v1:" + JSON.stringify([userId, agentId, id])).digest();
  const supplied = Buffer.from(signature, "hex");
  return supplied.length === expected.length && timingSafeEqual(supplied, expected) ? id : null;
}