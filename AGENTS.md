<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project rules

- Chat replies use the local Ollama server via the Node/Nitro gateway; legacy Foundry RPC names are retained only for compatibility. Supabase Edge Functions are not used on this stack.
- `src/lib/supabase/client.ts` only re-exports the generated Cloud client so the app has a single auth session.
- Signed conversation tokens bind both the authenticated visitor and selected agent to prevent cross-account or cross-agent reuse.
- Embedded agent menus report their layout to the host iframe, which verifies both message origin and source before resizing.
- Legacy Azure settings never persist private API keys in browser storage; production credentials belong in server secrets.
- Content routes use per-page metadata, sharing the pageHead helper when no custom metadata exists.
- Keep the OpenAI v4 SDK installed for type resolution of the preserved legacy Supabase edge-runtime declarations; it is not the application's chat provider.
- Guest and conversation signatures use separate, dedicated server secrets; never fall back to a general database credential.
- WhatsApp media downloads share a bounded reader and strict MIME allowlist across archive, sync, webhook, and worker paths.
- Tenant webhook URLs are validated both when configured and immediately before delivery, because stored destinations can outlive validation code.
