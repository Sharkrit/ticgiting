# ticgit Service Desk — SDD Task Breakdown

## MVP — Single-product ticket intake

### Decisions and setup

- [ ] Choose the single GitHub repository and set up a GitHub App with minimum required Issues permissions.
- [ ] Choose requester confirmation email transport and configure its secret.
- [ ] Configure staff GitHub OAuth and an allowlist/repository-access check for protected attachment downloads.
- [ ] Set screenshot file types, size/count limits, retention period, and R2 bucket policy.
- [ ] Confirm whether launch requires iframe embedding or hosted form only.
- [ ] Add local, preview, and production Pages environments with separate credentials/buckets.

### Pages SPA and form

- [ ] Create Pages SPA and a single configurable form schema.
- [ ] Add required fields, basic constraints, readable validation messages, branding, logo, disclaimer, and privacy notice.
- [ ] Make the form mobile-friendly and accessible.
- [ ] Add iframe embed and allowed-origin rules if required for launch.
- [ ] Add client-side anti-abuse support such as Turnstile token collection.

### Small Pages Function

- [ ] Implement `/api/form-config`, `/api/tickets`, attachment init/complete/download, and `/api/health`.
- [ ] Validate all fields server-side and apply origin, payload-size, and rate limits.
- [ ] Create GitHub App installation token only inside the Function.
- [ ] Create one Issue in the server-configured repository with a stable marker, Markdown body, and initial labels.
- [ ] Add required D1 idempotency: claim key as `pending`, hidden issue marker, stale-claim recovery by marker search (plan Fix 2).
- [ ] Create the minimal D1 idempotency table; keep all ticket content in GitHub Issues.
- [ ] Send the requester a basic confirmation/reference email.
- [ ] Add safe upstream timeouts, bounded retries, and non-sensitive error responses.

### Private R2 attachments

- [ ] Create private R2 bucket and narrow CORS to approved form origins.
- [ ] Implement short-lived upload authorization for an opaque object key.
- [ ] Restrict file type/count/size and verify uploaded object metadata.
- [ ] Issue server-side `submissionId`; create the Issue only after all attachments are verified; link via sidecar metadata (plan Fix 1).
- [ ] Delete orphan attachments (`pending/`, 1 day) via R2 lifecycle configured by `just cleanup-attachments` (dry-run default).
- [ ] Implement authenticated download through the Function.
- [ ] Add OAuth state/CSRF validation, secure session cookie, and staff authorization for attachment links.
- [ ] Add retention/deletion behavior and requesters' screenshot privacy notice.
- [ ] Keep formats restricted until malware scanning is available; document the accepted formats.

### Operations

- [ ] Add Just recipes for `dev`, `check`, `build`, `deploy-preview`, `deploy-prod`, `doctor`, `health`, and attachment cleanup dry-run.
- [ ] Ensure logs omit form bodies, requester email, file names/content, tokens, and signed URLs.
- [ ] Document GitHub App installation, Pages bindings, R2 setup, email setup, and rollback.

## Phase 1 — Workflow automation

- [ ] Add GitHub webhook signature verification, delivery deduplication, and retry-safe processing.
- [ ] Add status/assignment/comment notification events to Google Chat and Discord.
- [ ] Add configurable SLA response/resolution deadlines and breach labels/notifications.
- [ ] Add explicit sub-issue/link helpers if native GitHub UI is insufficient.
- [ ] Add outbound Gmail notifications for status and comments.

## Phase 2 — Customer and AI experience

- [ ] Add requester ticket view/reply using verified email or scoped capability links.
- [ ] Add authenticated MCP Streamable HTTP endpoint with read/write scopes.
- [ ] Publish stable JSON/OpenAPI schemas and agent usage guide.
- [ ] Add malware scanning and richer attachment lifecycle controls.

## Later only if needed

- [ ] Consider a separate Go admin CLI when Just/Wrangler no longer covers operator workflows.
- [ ] Consider multi-project or multi-tenant support only after validating product demand and isolation requirements.
- [ ] Consider inbound Gmail replies, business-hours SLA calendars, and an agent-facing ticket dashboard.
