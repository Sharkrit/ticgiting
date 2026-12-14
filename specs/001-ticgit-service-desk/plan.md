# ticgit Service Desk — Implementation Plan

## Architecture decisions

1. One deployment supports one product and one GitHub repository. There is no tenant or project registry.
2. Use a Cloudflare Pages SPA plus a small Pages Function in the same Pages project. Do not create a separate API service for MVP.
3. The Function holds the GitHub App private key and creates Issues. Browser code never receives GitHub credentials.
4. GitHub Issues are the authoritative store for ticket title/body, status, labels, assignees, and comments. Staff work directly in GitHub.
5. Use private R2 for screenshots and one minimal D1 table for idempotency. Use R2 object metadata for attachment association; do not store ticket content in D1.
6. Use TypeScript for Pages and Function. Defer Go CLI, MCP, queues, cron, and separate agent UI.
7. Use Just as the command interface over Wrangler and small maintenance scripts.

## Runtime responsibilities

### SPA

- Render branded form and disclaimer.
- Validate fields for user feedback, while treating all browser data as untrusted.
- Request upload authorization and upload file bytes directly to R2.
- Submit the form and display a receipt/reference.

### Pages Function

- Validate payload, file metadata, configured origin, rate limits, and anti-abuse token.
- Resolve the one configured repository from server-side environment/config only.
- Create the Issue with a GitHub App installation token.
- Issue short-lived R2 upload authorization and verify completed uploads.
- Send a basic ticket confirmation email, if the selected email provider is configured.
- Provide minimal GitHub OAuth sign-in and repository access/allowlist checks for staff downloading protected attachments.
- Return safe errors and minimal structured logs.

### GitHub

- Staff use Issues, labels, assignees, comments, sub-issues, and links directly.
- Keep a stable marker in each generated Issue to identify tickets created by this service.
- Use Markdown sections for submitted fields; do not include long-lived attachment URLs.

### R2

- Keep the bucket private.
- Use random object keys, file limits, allowed content types, and short-lived upload URLs.
- Require authorization through the Function for downloads.
- Define deletion/retention; never publish sensitive attachments from the bucket.

## MVP request flow

1. User opens hosted Pages form or configured iframe embed.
2. SPA fetches form configuration and validates input locally.
3. SPA calls `POST /api/attachments/init` with file type/size. The Function returns a random attachment ID, a server-issued `submissionId` (reused for every file of this submission), and an HMAC upload token bound to `{submissionId, attachmentId, type, size, exp}` (TTL 10 min).
4. SPA uploads the bytes with `PUT /api/attachments/upload/{id}` and the token. The Function enforces size/type, checks the file signature, and writes the object to private R2 under `pending/{id}`.
5. SPA calls `POST /api/attachments/complete`; the Function re-reads the object head, verifies it, and marks it `verified`.
6. SPA posts form fields, `submissionId`, attachment IDs, and an `Idempotency-Key` header to `/api/tickets`.
7. Function revalidates, confirms every attachment is verified and belongs to that `submissionId`, then creates the Issue (see Fix 2).
8. Function writes an `issue` sidecar (`meta/{id}.json`) linking each attachment to the issue number and sends the confirmation email.
9. Staff open attachment links from the Issue and sign in with GitHub; the Function checks repository access before streaming the private R2 object.

### Fix 1 — Attachment ordering

- The Issue is created only **after** all attachments are verified, so the Issue body can contain stable protected links `/api/attachments/{id}`. The link is valid before association because the ID is already final; no Issue edit is needed.
- Unlinked uploads live under `pending/`; on Issue creation they move to `att/{id}`. An R2 lifecycle rule deletes `pending/` after 1 day (orphan cleanup) and `att/` after the retention period. `just cleanup-attachments` configures these rules (dry-run by default).
- An attachment from a different `submissionId`, an unverified one, or an unknown one makes `/api/tickets` fail with `400 attachment_invalid`.

### Fix 2 — Idempotency without a crash gap

- Every Issue body carries a hidden marker `<!-- ticgiting:idem:{keyHash} -->`.
- `/api/tickets` first **claims** the key in D1 (`INSERT … ON CONFLICT DO NOTHING`, status `pending`).
  - Claim won → create Issue → update row to `done` with the issue reference.
  - Row already `done` → return the stored reference; no new Issue.
  - Row `pending` and younger than 60 s → `409 in_progress` (client retries later).
  - Row `pending` and older (crashed attempt) → search the repository for the marker; if found, finish the row with that issue; otherwise take over the claim and create.
- D1 idempotency is REQUIRED in MVP (not optional).

## Justfile contract

MVP recipes:

- `default` / `list`
- `dev` — run Pages locally with local bindings
- `check` — validate configuration and static assets
- `build`
- `deploy-preview`
- `deploy-prod` — require explicit production target/confirmation
- `doctor` — check required bindings/secrets are configured without printing values
- `health`
- `attachment-cleanup --dry-run` — list expired objects before deletion

Destructive operations MUST clearly identify the environment. No secrets may be echoed. Separate Go admin CLI is deferred.

## Deployment environments

- **Local:** Pages dev server, local/test GitHub adapter or dedicated test repository, local R2/D1 bindings if needed.
- **Preview:** isolated Pages deployment, test GitHub App/repository, separate bucket and email destination.
- **Production:** protected deployment, production GitHub App/repository, production bucket, explicit retention settings, rollback instructions.

## Deferred architecture additions

- D1 for SLA state and durable notification delivery if/when automation is added.
- GitHub webhooks and reconciliation for portal status views.
- Queues for reliable notification fan-out and malware scanning.
- Cron/Workflows for SLA timers, cleanup, and reconciliation.
- Google Chat, Discord, event-triggered Gmail, and inbound Gmail replies.
- Authenticated MCP endpoint and agent-specific tools.
- Multi-project and multi-tenant support only if later demand warrants it.
