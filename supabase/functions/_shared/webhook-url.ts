function isIpv4(value: string): boolean {
  const parts = value.split(".");
  return parts.length === 4 && parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255);
}

function isPublicIpv4(value: string): boolean {
  if (!isIpv4(value)) return false;
  const parts = value.split(".").map(Number);
  const first = parts[0];
  const second = parts[1];
  const third = parts[2];
  if (first === undefined || second === undefined || third === undefined) return false;
  if (first === 0 || first === 10 || first === 127 || first >= 224) return false;
  if (first === 100 && second >= 64 && second <= 127) return false;
  if (first === 169 && second === 254) return false;
  if (first === 172 && second >= 16 && second <= 31) return false;
  if (first === 192 && (second === 168 || (second === 0 && third === 0) || (second === 0 && third === 2))) return false;
  if (first === 198 && (second === 18 || second === 19 || (second === 51 && third === 100))) return false;
  if (first === 203 && second === 0 && third === 113) return false;
  return true;
}

function isPublicIpv6(value: string): boolean {
  const firstGroup = value.toLowerCase().split(":", 1)[0];
  const first = Number.parseInt(firstGroup || "0", 16);
  if (!Number.isFinite(first) || first < 0x2000 || first > 0x3fff) return false;
  return !value.toLowerCase().startsWith("2001:db8:");
}

function isPublicAddress(value: string): boolean {
  return value.includes(":") ? isPublicIpv6(value) : isPublicIpv4(value);
}

export async function validateWebhookUrl(value: unknown): Promise<string> {
  if (typeof value !== "string" || value.length > 2048) throw new Error("Invalid webhook URL");
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Invalid webhook URL");
  }

  const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
  const literalHost = hostname.replace(/^\[|\]$/g, "");
  if (
    url.protocol !== "https:" ||
    (url.port !== "" && url.port !== "443") ||
    url.username !== "" ||
    url.password !== "" ||
    url.hash !== "" ||
    !hostname ||
    literalHost === "localhost" ||
    literalHost.endsWith(".localhost") ||
    literalHost.endsWith(".local") ||
    literalHost.endsWith(".internal") ||
    isIpv4(literalHost) ||
    literalHost.includes(":")
  ) {
    throw new Error("Webhook URL must use a public HTTPS hostname");
  }

  const addressResults = await Promise.allSettled([
    Deno.resolveDns(hostname, "A"),
    Deno.resolveDns(hostname, "AAAA"),
  ]);
  const addresses = addressResults.flatMap((result) => result.status === "fulfilled" ? result.value : []);
  if (addresses.length === 0 || addresses.some((address) => !isPublicAddress(address))) {
    throw new Error("Webhook URL must resolve only to public addresses");
  }
  return url.toString();
}