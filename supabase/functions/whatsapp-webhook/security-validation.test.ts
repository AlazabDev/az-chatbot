import { verifyMetaSignature } from "../_shared/meta-signature.mjs";

Deno.test("WhatsApp webhook signature accepts only valid raw-body signatures", async () => {
  const body = "{\"object\":\"whatsapp_business_account\"}";
  const secret = "test-only-webhook-secret";
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body)));
  const signature = `sha256=${Array.from(mac, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
  if (!(await verifyMetaSignature(body, signature, secret))) throw new Error("Valid webhook signature was rejected");
  if (await verifyMetaSignature(body, null, secret)) throw new Error("Unsigned webhook was accepted");
  if (await verifyMetaSignature(body, signature, "wrong-test-secret")) throw new Error("Invalid webhook signature was accepted");
});