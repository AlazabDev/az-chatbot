import type { Operation, Dict, ToolResult } from "./types.ts";
import { isObject, toolResult } from "./types.ts";

type DaftraBodySchema = Record<string, true | { object: DaftraBodySchema } | { array: DaftraBodySchema }>;

function scalarFields(names: string[]): DaftraBodySchema {
  return Object.fromEntries(names.map((name) => [name, true])) as DaftraBodySchema;
}

function resourceFields(name: string, names: string[], nested: DaftraBodySchema = {}): DaftraBodySchema {
  return { [name]: { object: { ...scalarFields(names), ...nested } } };
}

const lineItemFields = scalarFields([
  "id", "item_id", "product_id", "service_id", "name", "item_name", "description", "quantity", "unit", "unit_id",
  "price", "unit_price", "rate", "amount", "discount", "discount_type", "tax1", "tax2", "tax_amount", "total",
]);

const invoiceFields = [
  "client_id", "supplier_id", "purchase_invoice_id", "invoice_id", "branch_id", "staff_id", "date", "due_date",
  "invoice_number", "reference", "currency_code", "currency_rate", "description", "notes", "terms", "status",
  "subtotal", "discount", "discount_type", "tax1", "tax2", "total", "payment_method", "is_draft",
];

const WRITE_BODY_SCHEMAS: Record<string, DaftraBodySchema> = {
  put_credit_notes_id_format: resourceFields("CreditNote", [
    ...invoiceFields, "client_id", "original_invoice_id", "reason",
  ], {
    items: { array: lineItemFields },
    CreditNoteItem: { array: lineItemFields },
  }),
  put_purchase_refunds_id_format: resourceFields("PurchaseRefund", [
    ...invoiceFields, "supplier_id", "purchase_invoice_id", "refund_number", "reason",
  ], {
    items: { array: lineItemFields },
    PurchaseRefundItem: { array: lineItemFields },
  }),
  post_site_payment_gateway: resourceFields("SitePaymentGateway", [
    "id", "name", "gateway", "gateway_id", "type", "description", "is_active", "enabled", "status", "mode",
    "currency", "sort_order", "show_on_checkout", "public_key",
  ], {
    settings: { object: scalarFields(["public_key", "merchant_id", "mode", "currency", "sandbox", "environment", "return_url", "cancel_url", "webhook_url"]) },
  }),
  post_invoices: resourceFields("Invoice", invoiceFields, {
    items: { array: lineItemFields },
    InvoiceItem: { array: lineItemFields },
  }),
  post_clients_format: resourceFields("Client", [
    "first_name", "last_name", "name", "email", "phone1", "phone2", "mobile", "address1", "address2", "city",
    "state", "country", "zip", "company", "website", "tax_number", "vat_number", "commercial_register", "notes", "type",
  ]),
  put_purchase_invoices_id_format: resourceFields("PurchaseInvoice", [
    ...invoiceFields, "supplier_id", "purchase_order_id", "reference_number",
  ], {
    items: { array: lineItemFields },
    PurchaseInvoiceItem: { array: lineItemFields },
  }),
  post_v2_api_bookings: scalarFields([
    "client_id", "customer_id", "service_id", "service_ids", "staff_id", "employee_id", "branch_id", "date", "time",
    "start_at", "end_at", "start_time", "end_time", "duration", "name", "phone", "phone_number", "email", "notes", "status",
  ]),
  post_bookings_add: scalarFields([
    "client_id", "customer_id", "service_id", "service_ids", "staff_id", "employee_id", "branch_id", "date", "time",
    "start_at", "end_at", "start_time", "end_time", "duration", "name", "phone", "phone_number", "email", "notes", "status",
  ]),
  post_credit_usage: resourceFields("CreditUsage", [
    "client_id", "credit_type_id", "credit_type_package_id", "quantity", "amount", "date", "reference", "notes",
    "status", "invoice_id", "branch_id",
  ]),
  post_charge_usage: resourceFields("ChargeUsage", [
    "client_id", "credit_type_id", "credit_type_package_id", "quantity", "amount", "date", "reference", "notes",
    "status", "invoice_id", "branch_id",
  ]),
  post_credit_type: resourceFields("CreditType", [
    "name", "description", "unit", "price", "amount", "quantity", "validity", "validity_days", "is_active", "type",
  ]),
  post_credit_type_package: resourceFields("CreditTypePackage", [
    "name", "description", "credit_type_id", "quantity", "price", "currency", "validity", "validity_days", "is_active",
    "duration", "unit",
  ]),
};

function sanitizeBodyObject(value: unknown, schema: DaftraBodySchema, path: string): Dict {
  if (!isObject(value)) throw new Error(`${path} must be an object`);
  const sanitized: Dict = {};
  for (const [key, entry] of Object.entries(value)) {
    const rule = schema[key];
    if (!rule) throw new Error(`Unsupported field in ${path}`);
    if (rule === true) {
      if (Array.isArray(entry)) {
        if (entry.length > 200 || entry.some((item) => item !== null && typeof item === "object"))
          throw new Error(`Invalid list in ${path}`);
      } else if (entry !== null && typeof entry === "object") {
        throw new Error(`Invalid value in ${path}`);
      }
      sanitized[key] = entry;
    } else if ("object" in rule) {
      sanitized[key] = sanitizeBodyObject(entry, rule.object, `${path}.${key}`);
    } else {
      if (!Array.isArray(entry) || entry.length > 200) throw new Error(`Invalid list in ${path}.${key}`);
      sanitized[key] = entry.map((item, index) => sanitizeBodyObject(item, rule.array, `${path}.${key}[${index}]`));
    }
  }
  if (Object.keys(sanitized).length === 0) throw new Error(`${path} must contain supported fields`);
  return sanitized;
}

export function sanitizeDaftraWriteBody(operationId: string, body: unknown): unknown {
  const schema = WRITE_BODY_SCHEMAS[operationId];
  if (!schema) return body;
  return sanitizeBodyObject(body, schema, "body");
}

/**
 * تنظيف البيانات بازالة الحقول الفارغة والـ null لتوفير التوكنز
 */
function pruneNulls(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(pruneNulls).filter((v) => v !== null && v !== undefined);
  }
  if (isObject(value)) {
    const cleaned: Dict = {};
    for (const [k, v] of Object.entries(value)) {
      if (v === null || v === undefined || v === "") continue;
      // تجاهل الحقول الداخلية التخطيطية غير الضرورية لدفترة
      if (["layout_id", "pos_shift_id", "created_by"].includes(k) && !v) continue;
      cleaned[k] = pruneNulls(v);
    }
    return cleaned;
  }
  return value;
}

/**
 * تقليص الكائن لحقول محددة فقط
 */
function pickFields(item: unknown, fields: string[]): unknown {
  if (!isObject(item)) return item;
  const picked: Dict = {};
  for (const field of fields) {
    if (field in item) picked[field] = item[field];
  }
  return picked;
}

/**
 * تحويل السجل لوضع العرض المختصر (Compact Mode)
 */
function makeCompact(data: unknown, fields?: string[]): unknown {
  const pruned = pruneNulls(data);
  if (fields && fields.length > 0) {
    if (Array.isArray(pruned)) return pruned.map((item) => pickFields(item, fields));
    if (isObject(pruned) && Array.isArray((pruned as Dict).data)) {
      return {
        ...(pruned as Dict),
        data: ((pruned as Dict).data as unknown[]).map((item) => pickFields(item, fields)),
      };
    }
    return pickFields(pruned, fields);
  }
  return pruned;
}

function buildUrl(op: Operation, args: Dict): URL {
  const base = Deno.env.get("DAFTRA_BASE_URL") || `https://${Deno.env.get("DAFTRA_SUBDOMAIN") || ""}.daftra.com`;
  const host = new URL(base).hostname;
  if (!/^[a-z0-9-]+\.daftra\.com$/i.test(host)) throw new Error("DAFTRA_BASE_URL must be a tenant on daftra.com");
  const pathArgs = isObject(args.path_params) ? args.path_params : {};
  let path = op.p.replaceAll("{format}", ".json");
  for (const match of path.matchAll(/\{([^}]+)\}/g)) {
    const v = pathArgs[match[1]] ?? pathArgs[match[1].toLowerCase()];
    if ((typeof v !== "string" && typeof v !== "number") || v === "")
      throw new Error(`Missing or invalid path parameter: ${match[1]}`);
    path = path.replace(match[0], encodeURIComponent(String(v)));
  }
  if (!path.startsWith("/") || path.includes("..") || path.includes("{")) throw new Error("Invalid operation path");
  const url = new URL(path.startsWith("/v2/") ? path : `/api2${path}`, `https://${host}`);
  const query = isObject(args.query) ? { ...args.query } : {};

  // حماية التصفح (Pagination Guard) لعمليات الـ GET القوائم
  if (op.m.toUpperCase() === "GET" && !url.pathname.match(/\/\d+\.json$/)) {
    if (!query.limit && !query.per_page) {
      query.limit = 20; // حد افتراضي ذكي
    } else if (Number(query.limit) > 50) {
      query.limit = 50; // حد أقصى لحماية السياق
    }
  }

  for (const [key, value] of Object.entries(query)) {
    if (value === null || value === undefined) continue;
    if (Array.isArray(value)) value.forEach((x) => url.searchParams.append(key + "[]", String(x)));
    else if (["string", "number", "boolean"].includes(typeof value)) url.searchParams.set(key, String(value));
    else throw new Error(`Invalid query parameter: ${key}`);
  }
  return url;
}

export async function callDaftra(op: Operation, args: Dict): Promise<ToolResult> {
  const url = buildUrl(op, args);
  const mode = (Deno.env.get("DAFTRA_AUTH_MODE") || "apikey").toLowerCase();
  const key = mode === "bearer" ? Deno.env.get("DAFTRA_ACCESS_TOKEN") : Deno.env.get("DAFTRA_API_KEY");
  if (!key) return toolResult(`Missing Daftra credential for ${mode}`, true);

  const headers: Record<string, string> = { Accept: "application/json" };
  if (mode === "bearer") headers.Authorization = `Bearer ${key}`;
  else headers.APIKEY = key;

  const timeout = Math.min(120000, Math.max(1000, Number(Deno.env.get("DAFTRA_TIMEOUT") || 60) * 1000));
  const method = op.m.toUpperCase();
  let requestBody: unknown;
  try {
    requestBody = args.body === undefined ? undefined : sanitizeDaftraWriteBody(op.id, args.body);
  } catch (error) {
    return toolResult(error instanceof Error ? error.message : "Invalid write body", true);
  }
  if (!["GET", "POST", "PUT", "PATCH", "DELETE"].includes(method)) return toolResult("Unsupported HTTP method", true);

  const isWrite = method !== "GET" || /update_|convert_to_|activate|\/lock|\/unlock|\/delete\//i.test(op.p);
  if (isWrite && Deno.env.get("ENABLE_WRITE_TOOLS") !== "true")
    return toolResult("Write tools disabled by ENABLE_WRITE_TOOLS", true);
  if (isWrite && Deno.env.get("DRY_RUN") === "true")
    return toolResult({ dry_run: true, method, url: url.toString(), body: requestBody }, false);

  try {
    let payload: string | undefined;
    if (method !== "GET" && requestBody !== undefined) {
      if (op.p === "/v2/oauth/token") {
        const form = new URLSearchParams();
        for (const [k, v] of Object.entries(requestBody as Dict)) form.set(k, String(v));
        payload = form.toString();
        headers["Content-Type"] = "application/x-www-form-urlencoded";
      } else {
        payload = JSON.stringify(requestBody);
        headers["Content-Type"] = "application/json";
      }
    }

    const res = await fetch(url, {
      method,
      headers,
      body: payload,
      signal: AbortSignal.timeout(timeout),
      redirect: "error",
    });

    const raw = await res.text();
    let data: unknown = raw;
    try {
      data = JSON.parse(raw);
    } catch {
      /* text response */
    }

    // تطبيق تقليص استهلاك السياق (Compact / Fields Filter)
    const view = typeof args.view === "string" ? args.view : "compact";
    const fields = Array.isArray(args.fields) ? (args.fields as string[]) : undefined;

    const processedData = view === "full" ? data : makeCompact(data, fields);

    const output = JSON.stringify({ status: res.status, data: processedData });
    return toolResult(
      output.length > 80000
        ? { status: res.status, truncated: true, preview: output.slice(0, 80000) }
        : { status: res.status, data: processedData },
      !res.ok
    );
  } catch (e) {
    return toolResult({ error: e instanceof Error ? e.message : String(e) }, true);
  }
}


/**
 * Compatibility adapter for the older named Daftra MCP modules.
 * Uses the same allowlisted host and ENABLE_WRITE_TOOLS / DRY_RUN guards as
 * the central catalog-driven callDaftra implementation.
 */
export function callDaftraApi(
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  relativePath: string,
  body?: unknown,
  query?: Record<string, string | number | boolean | null | undefined>,
): Promise<ToolResult> {
  const path = "/" + relativePath.replace(/^\/+/, "");
  const operation: Operation = {
    id: `legacy_${method.toLowerCase()}`,
    m: method,
    p: path,
    s: "",
    t: "",
    module: "legacy",
    params: [],
  };
  return callDaftra(operation, { body, query });
}
