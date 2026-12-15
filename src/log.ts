/** Minimal structured log. Never pass bodies, emails, file names, tokens or URLs. */
export function log(fields: { requestId: string; op: string; result: string; latencyMs?: number; issue?: number; errorClass?: string }) {
  console.log(JSON.stringify(fields));
}
