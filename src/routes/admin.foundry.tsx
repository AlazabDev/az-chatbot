import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/admin/foundry")({
  beforeLoad: () => { throw redirect({ to: "/admin/agents" }); },
});
