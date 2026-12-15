import type { Env } from "./env";
import { b64url } from "./crypto";

const API = "https://api.github.com";
const UA = "ticgiting-service-desk";

export class UpstreamError extends Error {
  constructor(public status: number, public errorClass: string) { super(errorClass); }
}

/** fetch with timeout and bounded retries on 5xx / network errors / secondary rate limit. */
export async function ghFetch(url: string, init: RequestInit, tries = 3, timeoutMs = 8000): Promise<Response> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
      const retryable = res.status >= 500 || (res.status === 403 && res.headers.get("x-ratelimit-remaining") === "0") || res.status === 429;
      if (!retryable || i === tries - 1) return res;
    } catch (e) { last = e; if (i === tries - 1) throw new UpstreamError(504, "github_timeout"); }
    await new Promise((r) => setTimeout(r, 300 * 2 ** i));
  }
  throw last;
}

function pemToDer(pem: string): ArrayBuffer {
  const b = atob(pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, ""));
  return Uint8Array.from(b, (c) => c.charCodeAt(0)).buffer;
}

async function appJwt(env: Env): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const body = b64url(JSON.stringify({ iat: now - 60, exp: now + 540, iss: env.GITHUB_APP_ID }));
  const key = await crypto.subtle.importKey("pkcs8", pemToDer(env.GITHUB_APP_PRIVATE_KEY), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(`${head}.${body}`));
  return `${head}.${body}.${b64url(sig)}`;
}

/** Installation token limited to the single configured repository with issues:write. */
export async function installationToken(env: Env): Promise<string> {
  const res = await ghFetch(`${API}/app/installations/${env.GITHUB_APP_INSTALLATION_ID}/access_tokens`, {
    method: "POST",
    headers: { authorization: `Bearer ${await appJwt(env)}`, accept: "application/vnd.github+json", "user-agent": UA },
    body: JSON.stringify({ repositories: [env.GITHUB_REPO], permissions: { issues: "write" } }),
  });
  if (!res.ok) throw new UpstreamError(502, `github_token_${res.status}`);
  return ((await res.json()) as { token: string }).token;
}

function headers(token: string) {
  return { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "user-agent": UA, "x-github-api-version": "2022-11-28" };
}

export async function createIssue(env: Env, token: string, issue: { title: string; body: string; labels: string[] }): Promise<number> {
  const res = await ghFetch(`${API}/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/issues`, { method: "POST", headers: headers(token), body: JSON.stringify(issue) }, 1);
  if (!res.ok) throw new UpstreamError(502, `github_create_${res.status}`);
  return ((await res.json()) as { number: number }).number;
}

/** Find an issue created since `sinceMs` carrying the idempotency marker (stale-claim recovery). */
export async function findByMarker(env: Env, token: string, idemHash: string, sinceMs: number): Promise<number | null> {
  const marker = `<!-- ticgiting:idem:${idemHash} -->`;
  const since = new Date(sinceMs - 5 * 60_000).toISOString();
  for (let page = 1; page <= 3; page++) {
    const res = await ghFetch(`${API}/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/issues?state=all&sort=created&direction=desc&since=${since}&per_page=100&page=${page}`, { headers: headers(token) });
    if (!res.ok) throw new UpstreamError(502, `github_list_${res.status}`);
    const items = (await res.json()) as { number: number; body: string | null; pull_request?: unknown }[];
    const hit = items.find((i) => !i.pull_request && i.body?.startsWith(marker));
    if (hit) return hit.number;
    if (items.length < 100) break;
  }
  return null;
}
