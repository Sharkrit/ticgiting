import type { Env } from "./env";
import { randomId, signToken, verifyToken } from "./crypto";

const COOKIE = "tg_staff";
const STATE_COOKIE = "tg_oauth_state";

function cookie(name: string, value: string, maxAge: number) {
  return `${name}=${value}; Path=/api; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}
function readCookie(req: Request, name: string): string | null {
  const m = (req.headers.get("cookie") ?? "").match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return m ? m[1] : null;
}
function safeNext(next: string | null): string {
  return next && /^\/api\/attachments\/[A-Za-z0-9_-]+$/.test(next) ? next : "/";
}

export async function start(req: Request, env: Env): Promise<Response> {
  const state = randomId();
  const next = safeNext(new URL(req.url).searchParams.get("next"));
  const signed = await signToken({ state, next, exp: Date.now() + 600_000 }, env.SESSION_SECRET);
  const url = new URL("https://github.com/login/oauth/authorize");
  url.searchParams.set("client_id", env.GITHUB_OAUTH_CLIENT_ID);
  url.searchParams.set("redirect_uri", `${env.APP_ORIGIN}/api/auth/github/callback`);
  url.searchParams.set("state", state);
  url.searchParams.set("scope", "");
  return new Response(null, { status: 302, headers: { location: url.toString(), "set-cookie": cookie(STATE_COOKIE, signed, 600) } });
}

export async function callback(req: Request, env: Env): Promise<Response> {
  const u = new URL(req.url);
  const st = await verifyToken<{ state: string; next: string; exp: number }>(readCookie(req, STATE_COOKIE) ?? "", env.SESSION_SECRET);
  if (!st || st.state !== u.searchParams.get("state")) return new Response("Invalid sign-in state.", { status: 400 });
  const tokRes = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify({ client_id: env.GITHUB_OAUTH_CLIENT_ID, client_secret: env.GITHUB_OAUTH_CLIENT_SECRET, code: u.searchParams.get("code"), redirect_uri: `${env.APP_ORIGIN}/api/auth/github/callback` }),
  });
  const userToken = ((await tokRes.json()) as { access_token?: string }).access_token;
  if (!userToken) return new Response("Sign-in failed.", { status: 401 });
  const gh = { authorization: `Bearer ${userToken}`, accept: "application/vnd.github+json", "user-agent": "ticgiting-service-desk" };
  // Repository access check: the user must be able to see the repo and have at least triage rights.
  const repoRes = await fetch(`https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}`, { headers: gh });
  const repo = repoRes.ok ? ((await repoRes.json()) as { permissions?: { triage?: boolean; push?: boolean; admin?: boolean } }) : null;
  const p = repo?.permissions;
  if (!p || !(p.triage || p.push || p.admin)) return new Response("You do not have access to this repository.", { status: 403 });
  const login = ((await (await fetch("https://api.github.com/user", { headers: gh })).json()) as { login: string }).login;
  const session = await signToken({ login, exp: Date.now() + 8 * 3600_000 }, env.SESSION_SECRET);
  const h = new Headers({ location: st.next });
  h.append("set-cookie", cookie(COOKIE, session, 8 * 3600));
  h.append("set-cookie", cookie(STATE_COOKIE, "", 0));
  return new Response(null, { status: 302, headers: h });
}

export async function staff(req: Request, env: Env): Promise<string | null> {
  const s = await verifyToken<{ login: string; exp: number }>(readCookie(req, COOKIE) ?? "", env.SESSION_SECRET);
  return s?.login ?? null;
}

export function logout(): Response {
  return new Response(null, { status: 204, headers: { "set-cookie": cookie(COOKIE, "", 0) } });
}
