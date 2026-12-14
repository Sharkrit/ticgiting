import { describe, expect, it } from "vitest";
import { signToken, verifyToken } from "../src/crypto";
import { sniffImage } from "../src/files";
import { validateFields, type Field } from "../src/validate";
import { renderIssue } from "../src/issue";
import { claim, complete, takeOver, STALE_MS } from "../src/idempotency";

describe("tokens", () => {
  it("round-trips and rejects tamper/expiry", async () => {
    const t = await signToken({ a: 1, exp: Date.now() + 1000 }, "s");
    expect(await verifyToken(t, "s")).toMatchObject({ a: 1 });
    expect(await verifyToken(t, "other")).toBeNull();
    expect(await verifyToken(t, "s", Date.now() + 5000)).toBeNull();
  });
});

describe("sniffImage", () => {
  it("detects formats and rejects others", () => {
    expect(sniffImage(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe("image/png");
    expect(sniffImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(sniffImage(new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 "))).toBe("image/webp");
    expect(sniffImage(new TextEncoder().encode("<svg xmlns="))).toBeNull();
  });
});

const fields: Field[] = [
  { id: "email", type: "email", label: "Email", required: true },
  { id: "title", type: "text", label: "Title", required: true, minLength: 3, maxLength: 10 },
  { id: "priority", type: "select", label: "P", required: true, options: ["p1"] },
];

describe("validateFields", () => {
  it("validates and drops unknown fields", () => {
    const r = validateFields(fields, { email: "a@b.co", title: "Hello", priority: "p1", repo: "evil/repo" });
    expect(r.errors).toEqual({});
    expect(r.values).toEqual({ email: "a@b.co", title: "Hello", priority: "p1" });
  });
  it("reports errors", () => {
    const r = validateFields(fields, { email: "x", title: "a\nb c d", priority: "p9" });
    expect(Object.keys(r.errors).sort()).toEqual(["email", "priority", "title"]);
  });
});

describe("renderIssue", () => {
  it("adds marker, labels, excludes email, neutralises mentions", () => {
    const r = renderIssue({
      fields: [...fields, { id: "type", type: "select", label: "Type", options: ["bug"] }, { id: "who", type: "text", label: "Who" }],
      values: { email: "a@b.co", title: "T", priority: "p1", type: "bug", who: "@org/team <b>" },
      attachmentIds: ["abc"], appOrigin: "https://x", idemHash: "h1", submissionId: "s1", disclaimerVersion: "1", slaTarget: "24h",
    });
    expect(r.body.startsWith("<!-- ticgiting:idem:h1 -->")).toBe(true);
    expect(r.body).not.toContain("a@b.co");
    expect(r.body).not.toContain("@org");
    expect(r.body).toContain("&lt;b&gt;");
    expect(r.body).toContain("https://x/api/attachments/abc");
    expect(r.labels).toEqual(["type:bug", "priority:p1", "status:new", "sla:p1-24h"]);
  });
});

/** Tiny in-memory stand-in for the three statements idempotency.ts uses. */
function fakeDb() {
  const rows = new Map<string, { status: string; result_ref: string | null; claimed_at: number }>();
  const db = {
    prepare(sql: string) {
      return {
        bind(...a: any[]) {
          return {
            async run() {
              if (sql.startsWith("INSERT")) { if (rows.has(a[0])) return { meta: { changes: 0 } }; rows.set(a[0], { status: "pending", result_ref: null, claimed_at: a[2] }); return { meta: { changes: 1 } }; }
              const r = rows.get(a[0]);
              if (sql.includes("status = 'done'")) { if (r) { r.status = "done"; r.result_ref = a[1]; } return { meta: { changes: r ? 1 : 0 } }; }
              if (sql.startsWith("UPDATE")) { if (r && r.status === "pending" && r.claimed_at < a[2]) { r.claimed_at = a[1]; return { meta: { changes: 1 } }; } return { meta: { changes: 0 } }; }
              if (sql.startsWith("DELETE")) { if (r?.status === "pending") rows.delete(a[0]); return { meta: { changes: 1 } }; }
              throw new Error(sql);
            },
            async first() { return rows.get(a[0]) ?? null; },
          };
        },
      };
    },
  };
  return db as unknown as D1Database;
}

describe("idempotency", () => {
  it("claims once, then returns done ref", async () => {
    const db = fakeDb();
    expect(await claim(db, "k", "t", 1000)).toEqual({ kind: "won" });
    expect(await claim(db, "k", "t", 1001)).toEqual({ kind: "in_progress" });
    await complete(db, "k", "42");
    expect(await claim(db, "k", "t", 1002)).toEqual({ kind: "done", ref: "42" });
  });
  it("detects stale claims and allows only one takeover", async () => {
    const db = fakeDb();
    await claim(db, "k", "t", 0);
    const later = STALE_MS + 10;
    expect(await claim(db, "k", "t", later)).toEqual({ kind: "stale" });
    expect(await takeOver(db, "k", later)).toBe(true);
    expect(await takeOver(db, "k", later)).toBe(false);
  });
});
