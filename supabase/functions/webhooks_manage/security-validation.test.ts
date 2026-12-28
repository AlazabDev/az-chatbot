import { validateWebhookUrl } from "../_shared/webhook-url.ts";

Deno.test("webhook destinations reject local and non-HTTPS targets", async () => {
  for (const url of ["http://example.com/hook", "https://127.0.0.1/hook", "https://localhost/hook", "https://[::1]/hook"]) {
    let rejected = false;
    try {
      await validateWebhookUrl(url);
    } catch {
      rejected = true;
    }
    if (!rejected) throw new Error(`Unsafe webhook target was accepted: ${url}`);
  }
});