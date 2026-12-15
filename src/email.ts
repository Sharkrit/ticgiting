import type { Env } from "./env";

/**
 * Basic confirmation email via a generic JSON HTTP API (provider is an open decision).
 * Skipped when EMAIL_API_URL is unset. The body holds no ticket content, only the reference.
 */
export async function sendConfirmation(env: Env, to: string, issueNumber: number, title: string): Promise<boolean> {
  if (!env.EMAIL_API_URL || !env.EMAIL_API_KEY || !env.EMAIL_FROM) return false;
  const res = await fetch(env.EMAIL_API_URL, {
    method: "POST",
    signal: AbortSignal.timeout(8000),
    headers: { authorization: `Bearer ${env.EMAIL_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({
      from: env.EMAIL_FROM,
      to: [to],
      subject: `We received your request (#${issueNumber})`,
      text: `Thanks, your request "${title.slice(0, 120)}" was received.\nReference: #${issueNumber}\n\nReply-by-email is not monitored.`,
    }),
  });
  return res.ok;
}
