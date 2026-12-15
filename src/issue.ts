import type { Field } from "./validate";

/** Neutralise content that could break out of the Issue layout or ping people. */
function inline(s: string): string {
  return s.replace(/[<>]/g, (c) => (c === "<" ? "&lt;" : "&gt;")).replace(/@/g, "@​");
}

export function renderIssue(opts: {
  fields: Field[];
  values: Record<string, string | boolean>;
  attachmentIds: string[];
  appOrigin: string;
  idemHash: string;
  submissionId: string;
  disclaimerVersion: string;
  slaTarget: string;
}): { title: string; body: string; labels: string[] } {
  const { fields, values } = opts;
  const lines = [
    `<!-- ticgiting:idem:${opts.idemHash} -->`,
    `<!-- ticgiting:submission:${opts.submissionId} -->`,
    "> Submitted via **ticgiting** service desk.",
    "",
  ];
  for (const f of fields) {
    if (f.type === "file" || f.id === "title" || f.id === "email") continue;
    const v = values[f.id];
    if (v === undefined || v === "") continue;
    lines.push(`### ${f.label}`, "", f.type === "markdown" ? String(v).replace(/<!--|-->/g, "") : inline(String(v)), "");
  }
  if (opts.attachmentIds.length) {
    lines.push("### Attachments", "", ...opts.attachmentIds.map((id, i) => `- [Screenshot ${i + 1}](${opts.appOrigin}/api/attachments/${id}) (staff sign-in required)`), "");
  }
  lines.push("---", `SLA target: **${opts.slaTarget}** · Disclaimer acknowledged: v${opts.disclaimerVersion}`);
  return {
    title: String(values.title),
    body: lines.join("\n"),
    labels: [`type:${values.type}`, `priority:${values.priority}`, "status:new", `sla:${values.priority}-${opts.slaTarget}`],
  };
}
