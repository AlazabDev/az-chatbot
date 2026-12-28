# AZ-Chatbot — production deployment
Project: `/mnt/ai/az-chatbot`, domain: `https://chatbot.alazab.com`.
PM2 must run under the existing service account. Node/Nitro listens on 127.0.0.1:3200,
with a candidate probe at 3299, matching the tracked Nginx template. Confirm both
ports and PM2 process ownership on the host before release. The existing Docker
service at 3100 is not stopped.

## Environment and local inference
Back up any local .env to a private location before pulling this change: Git removes
the formerly tracked file. Inject server secrets and browser-public build variables
from your secrets manager into the same shell that starts PM2. Use .env.example
as a variable-name template only (it is not sourced by deploy.sh).
- SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, VITE_SUPABASE_URL,
  VITE_SUPABASE_PUBLISHABLE_KEY (and VITE_SUPABASE_ANON_KEY for legacy UI).
- SUPABASE_SECRET_KEY or SUPABASE_SERVICE_ROLE_KEY or SUPABASE_SECRET_KEYS
  (JSON dictionary with a default key).
- THREAD_SIGNING_SECRET and CHAT_GATEWAY_HASH_SECRET: two different stable secrets,
  each at least 32 characters; do not generate new values if existing sessions are valid.
- OLLAMA_BASE_URL: local loopback HTTP origin, default http://127.0.0.1:11434.
- OLLAMA_MODEL: exact name from `ollama list`. No automatic model downloads.
- CHAT_TRUSTED_IP_HEADER: optional; set only to a header overwritten by trusted ingress.
  The tracked nginx template overwrites X-Real-IP. Do not trust arbitrary incoming headers.

Run Ollama on the same host/network namespace, listen only on loopback, disable
Ollama cloud features on the host (OLLAMA_NO_CLOUD=1), and confirm the exact model
fits host memory/CPU. Do not expose port 11434 to the Internet. No Foundry price,
budget, key or endpoint is required. Inference requests are limited to two concurrent
per Node worker, bounded contexts/output, 90-second timeout, and existing DB quotas.

Existing active/public Foundry-marked agents use OLLAMA_MODEL with stored local
prompts/descriptions; no cloud call is made. Use /admin/agents to choose an actually
installed local model per agent, set public access, and test inference. Saving an
agent switches its provider to ollama; existing IDs/history remain untouched.
Cloud-side-only instructions, knowledge and tools are not automatically migrated.
Text and small TXT/CSV are supported; images require a vision-capable model.
PDF/Office and authenticated stored uploads are explicitly unsupported until local
extraction is implemented. Browser speech fallback replaces Foundry realtime.
Cloud training publication and external tool actions are disabled; training examples
remain in the database. Supabase Edge Functions are preserved and not deployed here.

## Release
This change is developed on dev. The actual production deployment still selects main.
Do not merge or deploy without approval and a staging smoke test.
```bash
hostname
cd /mnt/ai/az-chatbot
git status --short
pm2 status
ss -ltnp | grep -E ':(3100|3200|3299|11434)\b'
ollama list
bash -n deploy.sh
bash deploy.sh check
# After reviewed dev -> main merge and runtime configuration:
# git pull --ff-only origin main
# bash deploy.sh deploy
# curl -fsS http://127.0.0.1:3200/api/health
```
The check returns nonzero on missing variables or unavailable configured Ollama model.
The readiness endpoint also validates configured signing secrets, Supabase storage and
public-agent model availability. It does not generate a model response on every probe;
run the admin inference test before launch. Candidate health failure prevents switching.

## Reverse proxy / external prerequisites
Inspect `nginx -T` before applying deploy/nginx.chatbot.alazab.com.conf. Verify the
actual public ingress IP before setting the chatbot DNS record in Cloudflare. After
DNS/TLS are configured, test HTTPS health and same-origin chat plus iframe on target
hosts. Third-party-cookie restrictions can still block embedded cookies even with
SameSite=None; the application never falls back to unsigned visitor identifiers.
Enable leaked-password protection with the Supabase project administrator.
Do not run database reset or db push as part of this release.

## Recovery
`bash deploy.sh status`, `bash deploy.sh logs`, `bash deploy.sh rollback`.
The script builds an immutable worktree and does not modify the active checkout.
A previous release relying on Foundry may not be healthy with Ollama-only secrets.
