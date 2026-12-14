import type { Env } from "./env";
import form from "../config/form.json";
import { randomId, sha256Hex, signToken, verifyToken } from "./crypto";
import { sniffImage } from "./files";
import { validateFields, type Field } from "./validate";
import { renderIssue } from "./issue";
import { claim, complete, release, takeOver } from "./idempotency";
import { createIssue, findByMarker, installationToken, UpstreamError } from "./github";
import { sendConfirmation } from "./email";
import * as auth from "./auth";
import { log } from "./log";

const fields = form.fields as Field[];
const limits = form.attachments;
const ID_RE = /^[A-Za-z0-9_-]{16,32}$/;

type AttMeta = { sid: string; type: string; size: number; verified: boolean; issue: number | null; createdAt: number };

const json = (data: unknown, status = 200, extra: HeadersInit = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...extra } });
const err = (status: number, code: string, details?: unknown) => json({ error: { code, details } }, status);

function originOk(req: Request, env: Env): boolean {
  const o = req.headers.get("origin");
  return !o || env.ALLOWED_ORIGINS.split(",").map((s) => s.trim()).includes(o);
}

// R2 layout: pending/{id} + pending/meta/{id}.json until linked (lifecycle deletes after 1 day = orphan cleanup);
// att/{id} + meta/{id}.json once linked to an Issue (lifecycle = retention period).
async function readMeta(env: Env, id: string, linked = false): Promise<AttMeta | null> {
  const o = await env.ATTACHMENTS.get(linked ? `meta/${id}.json` : `pending/meta/${id}.json`);
  return o ? ((await o.json()) as AttMeta) : null;
}
const writeMeta = (env: Env, id: string, m: AttMeta) => env.ATTACHMENTS.put(m.issue === null ? `pending/meta/${id}.json` : `meta/${id}.json`, JSON.stringify(m));

async function linkAttachment(env: Env, id: string, issue: number): Promise<void> {
  const [obj, meta] = await Promise.all([env.ATTACHMENTS.get(`pending/${id}`), readMeta(env, id)]);
  if (!obj || !meta) return;
  await env.ATTACHMENTS.put(`att/${id}`, obj.body, { httpMetadata: obj.httpMetadata, customMetadata: { issue: String(issue) } });
  await writeMeta(env, id, { ...meta, issue });
  await env.ATTACHMENTS.delete([`pending/${id}`, `pending/meta/${id}.json`]);
}

async function turnstileOk(env: Env, token: unknown, ip: string | null): Promise<boolean> {
  if (!env.TURNSTILE_SECRET) return true; // disabled in local dev only
  if (typeof token !== "string" || !token) return false;
  const body = new FormData();
  body.set("secret", env.TURNSTILE_SECRET);
  body.set("response", token);
  if (ip) body.set("remoteip", ip);
  const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body });
  return ((await r.json()) as { success: boolean }).success;
}

// ---- attachments (plan Fix 1) ----

async function attInit(req: Request, env: Env): Promise<Response> {
  const b = (await req.json().catch(() => ({}))) as { type?: string; size?: number; submissionToken?: string };
  if (!b.type || !limits.types.includes(b.type)) return err(400, "unsupported_type");
  if (typeof b.size !== "number" || b.size <= 0 || b.size > limits.maxBytes) return err(400, "too_large");
  let sid: string;
  if (b.submissionToken) {
    const s = await verifyToken<{ sid: string; exp: number }>(b.submissionToken, env.SESSION_SECRET);
    if (!s) return err(400, "submission_expired");
    sid = s.sid;
  } else sid = randomId();
  const id = randomId();
  const exp = Date.now() + 10 * 60_000;
  return json({
    attachmentId: id,
    submissionToken: await signToken({ sid, exp: Date.now() + 60 * 60_000 }, env.SESSION_SECRET),
    uploadToken: await signToken({ sid, id, type: b.type, size: b.size, exp }, env.SESSION_SECRET),
    uploadUrl: `/api/attachments/upload/${id}`,
  });
}

async function attUpload(req: Request, env: Env, id: string): Promise<Response> {
  const t = await verifyToken<{ sid: string; id: string; type: string; size: number; exp: number }>(req.headers.get("x-upload-token") ?? "", env.SESSION_SECRET);
  if (!t || t.id !== id) return err(403, "upload_unauthorized");
  if (await env.ATTACHMENTS.head(`pending/${id}`)) return err(409, "already_uploaded");
  const buf = new Uint8Array(await req.arrayBuffer());
  if (buf.byteLength !== t.size || buf.byteLength > limits.maxBytes) return err(400, "size_mismatch");
  const sniffed = sniffImage(buf.subarray(0, 16));
  if (!sniffed || sniffed !== t.type) return err(400, "signature_mismatch");
  await env.ATTACHMENTS.put(`pending/${id}`, buf, { httpMetadata: { contentType: sniffed }, customMetadata: { sid: t.sid } });
  await writeMeta(env, id, { sid: t.sid, type: sniffed, size: buf.byteLength, verified: false, issue: null, createdAt: Date.now() });
  return json({ ok: true });
}

async function attComplete(req: Request, env: Env): Promise<Response> {
  const b = (await req.json().catch(() => ({}))) as { attachmentId?: string; uploadToken?: string };
  const t = await verifyToken<{ sid: string; id: string; size: number; exp: number }>(b.uploadToken ?? "", env.SESSION_SECRET);
  if (!t || t.id !== b.attachmentId) return err(403, "upload_unauthorized");
  const [obj, meta] = await Promise.all([env.ATTACHMENTS.head(`pending/${t.id}`), readMeta(env, t.id)]);
  if (!obj || !meta || meta.sid !== t.sid || obj.size !== t.size || obj.customMetadata?.sid !== t.sid) return err(400, "attachment_invalid");
  await writeMeta(env, t.id, { ...meta, verified: true });
  return json({ ok: true });
}

async function attDownload(req: Request, env: Env, id: string): Promise<Response> {
  if (!(await auth.staff(req, env))) return Response.redirect(`${env.APP_ORIGIN}/api/auth/github/start?next=/api/attachments/${id}`, 302);
  const meta = await readMeta(env, id, true);
  if (!meta?.verified || meta.issue === null) return err(404, "not_found");
  const obj = await env.ATTACHMENTS.get(`att/${id}`);
  if (!obj) return err(404, "not_found");
  return new Response(obj.body, {
    headers: { "content-type": meta.type, "cache-control": "private, no-store", "content-disposition": `inline; filename="${id}"`, "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'" },
  });
}

// ---- tickets (plan Fix 2) ----

async function createTicket(req: Request, env: Env, rid: string): Promise<Response> {
  const key = req.headers.get("idempotency-key") ?? "";
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(key)) return err(400, "idempotency_key_required");
  const b = (await req.json().catch(() => null)) as { fields?: Record<string, unknown>; submissionToken?: string; attachmentIds?: unknown; turnstileToken?: string; disclaimerAccepted?: boolean } | null;
  if (!b?.fields) return err(400, "invalid_body");
  if (b.disclaimerAccepted !== true) return err(400, "disclaimer_required");
  if (!(await turnstileOk(env, b.turnstileToken, req.headers.get("cf-connecting-ip")))) return err(403, "challenge_failed");
  const { values, errors } = validateFields(fields, b.fields);
  if (Object.keys(errors).length) return err(422, "validation_failed", errors);

  const ids = Array.isArray(b.attachmentIds) ? b.attachmentIds : [];
  if (ids.length > limits.maxFiles || !ids.every((i) => typeof i === "string" && ID_RE.test(i))) return err(400, "attachment_invalid");
  let sid = randomId();
  if (ids.length) {
    const s = await verifyToken<{ sid: string; exp: number }>(b.submissionToken ?? "", env.SESSION_SECRET);
    if (!s) return err(400, "submission_expired");
    sid = s.sid;
    const metas = await Promise.all((ids as string[]).map((i) => readMeta(env, i)));
    if (metas.some((m) => !m || !m.verified || m.sid !== sid || m.issue !== null)) return err(400, "attachment_invalid");
  }

  const keyHash = await sha256Hex(`tickets:${key}`);
  let c = await claim(env.DB, keyHash, "tickets");
  if (c.kind === "done") return json({ issue: Number(c.ref), duplicate: true });
  if (c.kind === "in_progress") return err(409, "in_progress");

  const token = await installationToken(env);
  if (c.kind === "stale") {
    const found = await findByMarker(env, token, keyHash, Date.now() - 24 * 3600_000);
    if (found) { await complete(env.DB, keyHash, String(found)); return json({ issue: found, duplicate: true }); }
    if (!(await takeOver(env.DB, keyHash))) return err(409, "in_progress");
  }

  const priority = String(values.priority) as keyof typeof form.sla;
  const issue = renderIssue({ fields, values, attachmentIds: ids as string[], appOrigin: env.APP_ORIGIN, idemHash: keyHash, submissionId: sid, disclaimerVersion: form.branding.disclaimer.version, slaTarget: form.sla[priority] });
  let number: number;
  try {
    number = await createIssue(env, token, issue);
  } catch (e) {
    // Only release if GitHub definitely rejected it (4xx); on timeout keep the claim so recovery searches for the marker.
    if (e instanceof UpstreamError && /_4\d\d$/.test(e.errorClass)) await release(env.DB, keyHash);
    throw e;
  }
  await complete(env.DB, keyHash, String(number));
  await Promise.all((ids as string[]).map((i) => linkAttachment(env, i, number)));
  const mailed = await sendConfirmation(env, String(values.email), number, String(values.title)).catch(() => false);
  log({ requestId: rid, op: "ticket.email", result: mailed ? "sent" : "skipped", issue: number });
  return json({ issue: number, duplicate: false }, 201);
}

export async function handle(req: Request, env: Env): Promise<Response> {
  const rid = randomId(8);
  const t0 = Date.now();
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, "");
  const m = req.method;
  let op = "unknown";
  try {
    if (m !== "GET" && !originOk(req, env)) return err(403, "origin_not_allowed");
    let res: Response;
    let mm: RegExpMatchArray | null;
    if (m === "GET" && path === "/api/health") { op = "health"; res = json({ ok: true, d1: !!env.DB, r2: !!env.ATTACHMENTS, repo: `${env.GITHUB_OWNER}/${env.GITHUB_REPO}` }); }
    else if (m === "GET" && path === "/api/form-config") { op = "form-config"; res = json({ branding: form.branding, fields, attachments: limits }); }
    else if (m === "POST" && path === "/api/tickets") { op = "tickets.create"; res = await createTicket(req, env, rid); }
    else if (m === "POST" && path === "/api/attachments/init") { op = "att.init"; res = await attInit(req, env); }
    else if (m === "PUT" && (mm = path.match(/^\/api\/attachments\/upload\/([A-Za-z0-9_-]{16,32})$/))) { op = "att.upload"; res = await attUpload(req, env, mm[1]); }
    else if (m === "POST" && path === "/api/attachments/complete") { op = "att.complete"; res = await attComplete(req, env); }
    else if (m === "GET" && (mm = path.match(/^\/api\/attachments\/([A-Za-z0-9_-]{16,32})$/))) { op = "att.download"; res = await attDownload(req, env, mm[1]); }
    else if (m === "GET" && path === "/api/auth/github/start") { op = "auth.start"; res = await auth.start(req, env); }
    else if (m === "GET" && path === "/api/auth/github/callback") { op = "auth.callback"; res = await auth.callback(req, env); }
    else if (m === "POST" && path === "/api/auth/logout") { op = "auth.logout"; res = auth.logout(); }
    else res = err(404, "not_found");
    log({ requestId: rid, op, result: String(res.status), latencyMs: Date.now() - t0 });
    return res;
  } catch (e) {
    const errorClass = e instanceof UpstreamError ? e.errorClass : "internal";
    log({ requestId: rid, op, result: "error", latencyMs: Date.now() - t0, errorClass });
    return err(e instanceof UpstreamError ? e.status : 500, errorClass);
  }
}
