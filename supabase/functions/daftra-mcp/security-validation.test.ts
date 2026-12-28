import { sanitizeDaftraWriteBody } from "./daftra-client.ts";

Deno.test("client creation keeps only approved Daftra fields", () => {
  const safe = sanitizeDaftraWriteBody("post_clients_format", {
    Client: { first_name: "Test", phone1: "+15550000000" },
  });
  if (JSON.stringify(safe) !== JSON.stringify({ Client: { first_name: "Test", phone1: "+15550000000" } })) {
    throw new Error("Allowed client fields were not preserved");
  }
});

Deno.test("Daftra writes reject caller-supplied fields outside the operation schema", () => {
  let rejected = false;
  try {
    sanitizeDaftraWriteBody("post_clients_format", {
      Client: { first_name: "Test", is_admin: true },
    });
  } catch {
    rejected = true;
  }
  if (!rejected) throw new Error("An unapproved write field was accepted");
});