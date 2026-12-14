# ticgiting Service Desk — Product Specification

**Status:** Draft for review  
**Version:** 0.1.0  
**Date:** 2026-12-15  
**Method:** Spec-Driven Development (SDD)

## 1. Summary

ticgiting is a ticketing service desk for software and platform engineering teams. It provides a branded request form as a Cloudflare Pages SPA and uses a small Pages Function for server-side validation and GitHub API calls. GitHub Issues are the authoritative ticket records: one ticket maps to one Issue. Private Cloudflare R2 stores sensitive attachments. Just provides repeatable development and deployment recipes. The Pages Function is written in TypeScript; Go is reserved for an optional operator CLI.

## 2. Problem and goals

Teams that deliver software on GitHub need a customer-facing request channel without creating a separate issue database and operational interface. Requesters should not need GitHub accounts. Support engineers need assignment, SLA tracking, notifications, attachments, and a clear route from support ticket to engineering work.

### Goals

- Provide one configurable, branded form hosted on Pages and embeddable in third-party websites.
- Create exactly one GitHub Issue for every submitted ticket.
- Let customers submit requests without a GitHub account, upload screenshots privately, and receive a ticket reference by email.
- Keep GitHub Issues as the source of truth for ticket content, status, comments, assignees, and issue links.
- Keep the first release small; add SLA automation, outbound integrations, and MCP after ticket intake is proven.
- Run the service on Cloudflare primitives and keep deployment/maintenance operations simple through Just.
- Keep logs small and free of customer content and secrets.

### Non-goals for v1

- Replacing all Jira Service Management/ITSM capabilities, CMDB, asset management, or change management.
- Building a general-purpose identity provider.
- Storing a second copy of ticket content as the authoritative record in D1.
- Supporting arbitrary Git providers in the first release.
- Multi-tenant accounts or self-service project provisioning.
- A separate agent dashboard; staff can manage tickets directly in GitHub Issues during MVP.
- Automated SLA calculations, Gmail integration, external chat notifications, and MCP in MVP; these are later phases.
- Public anonymous access to ticket content or attachments by guessable identifiers.

## 3. Users and roles

| Role | Capabilities |
|---|---|
| Requester | Submit a ticket and upload permitted attachments without creating a GitHub account. Receive a confirmation/reference by email. |
| Support engineer | Sign in with GitHub when opening protected attachment links; manage ticket content and workflow directly in GitHub Issues. |
| Project administrator | Configure the single GitHub repository, form, branding, allowed origins, and secrets. |
| Platform operator | Deploy the Pages site and Function, configure bindings/secrets, run Just recipes, and inspect health. |
| AI agent | MCP access is a later phase; MVP agents may use GitHub's native interface/API with their own permissions. |

## 4. Scope and deployment model

- One deployment serves one product/project and maps to exactly one configured GitHub repository.
- Repository owner/name, GitHub App credentials, branding, form schema, and allowed origins are deployment configuration. The browser MUST NOT choose an arbitrary repository.
- No tenant registry, project provisioning UI, tenant ID, or cross-tenant authorization layer is required in MVP.
- The Pages SPA serves the form. A small Pages Function handles only server-side operations that require secrets or trusted validation.
- GitHub Issues is the staff-facing ticket interface. No custom ticket-management dashboard is required for MVP.
- Use one small D1 database only for idempotency keys. Do not add ticket records or upload metadata there; R2 object metadata can link attachments to an Issue.

## 5. Functional requirements

### FR-001 Custom forms

The system MUST support a single configurable form schema with text, long text/Markdown, email, select, boolean, and file fields. Forms MUST support required/optional fields, basic length constraints, help text, and validation messages. The Pages Function MUST repeat all security-relevant validation server-side. Complex conditional forms are deferred.

### FR-002 Hosting and embedding

The form MUST be available as a standalone Pages route. An iframe embed and documented allowed-origin configuration SHOULD be included in MVP if required by the launch site. A JavaScript embed helper is deferred. The form MUST not receive GitHub credentials or privileged API tokens.

### FR-003 Ticket creation

On valid submission, the Pages Function MUST create one GitHub Issue in the single configured repository using a GitHub App installation token. The Issue MUST include a stable product marker, submitted fields in readable Markdown, a small set of type/priority/status labels, a due date or SLA target field, and protected application links for attachments. The Function MUST use an idempotency key so request retries do not create duplicate issues. On success, the requester receives a confirmation/reference by email. The browser MUST never receive the GitHub App key or installation token.

### FR-004 Issue synchronization

GitHub is authoritative for issue title/body, issue state, labels, assignees, comments, sub-issues, and linked issue relationships. MVP does not mirror issues into another ticket database. GitHub webhooks and automatic reconciliation are deferred unless requester-facing status display is included in the first release.

### FR-005 Assignment and status

Support engineers MUST be assignable using GitHub's native assignees. MVP states are represented by GitHub open/closed state and labels such as `status:new`, `status:in-progress`, and `status:waiting`. Status MUST be visible in GitHub Issues search/listing. A custom status UI is deferred.

### FR-006 Sub-issues and links

Sub-issue creation and issue linking are supported through GitHub's native UI in MVP. A custom API/UI for these operations is deferred. Each child remains a separate GitHub Issue.

### FR-007 SLA

MVP MUST record a simple response/resolution target on the Issue using a due date or configured labels; support engineers can track it in GitHub. Automated business-hour calculations, pause/resume, and breach notifications are deferred. A later phase may add D1 state and scheduled checks.

### FR-008 Requester access without an account

Ticket submission MUST NOT require creating a user account. MVP sends an email confirmation with the GitHub issue reference; it does not provide a separate requester portal. If requester self-service viewing/replying is added later, it MUST require verified email or a high-entropy, revocable capability link. Ticket IDs alone MUST never authorize access.

### FR-009 Attachments

The system MUST support screenshot upload to a private R2 bucket in MVP because screenshots may contain personal data. Upload MUST use a short-lived, single-object authorization flow scoped to the pending submission. The Pages Function MUST enforce file count/size/type limits, verify MIME type and file signature, assign an opaque object key, and associate the file only after successful upload verification. Files MUST NOT be placed in a public bucket or exposed through permanent public URLs.

Downloads MUST pass through an authenticated Pages Function. Staff MUST authenticate with GitHub and pass a configured allowlist/repository access check before downloading. The Issue MUST link to the protected application route, not to a permanent R2 URL. MVP MUST define a simple retention/deletion policy. Until malware scanning is integrated, uploads MUST be limited to raster image formats and remain unavailable to staff until upload verification succeeds. The product MUST warn requesters not to include unnecessary personal data in screenshots. EXIF stripping SHOULD be applied to supported image types.

GitHub Issue bodies MUST contain opaque attachment references, not raw public R2 links, filenames containing personal data, or long-lived presigned URLs. Issue repository visibility MUST be treated as a security boundary: all repository collaborators may be able to view issue content and comments.

### FR-010 Notifications

MVP sends a basic requester confirmation email after issue creation. Google Chat/Discord event notifications and status/comment-triggered Gmail notifications are deferred. When added, destinations MUST be secrets, delivery MUST be retryable/idempotent, and messages MUST omit requester PII and comment bodies by default. Inbound Gmail reply synchronization remains out of scope.

### FR-011 MCP

MCP is deferred beyond MVP. A later MCP endpoint MUST require authentication and expose only tools authorized for the configured repository, with separate read/write scopes and idempotent mutations.

### FR-012 Markdown and AI interoperability

Issue bodies and comments MUST use Markdown. API responses MUST offer stable JSON schemas, pagination, explicit state values, and machine-readable errors. Public-facing Markdown MUST be sanitized/rendered safely in the web UI. The system MUST not treat Markdown as trusted HTML.

### FR-013 Branding and disclaimer

The deployment MUST configure name, logo, theme colors, support contact, privacy notice, and disclaimer. The disclaimer MUST be displayed before submission; required acknowledgement MUST be included with the ticket, including the disclaimer version. Branding assets MUST be validated and served from approved origins.

### FR-014 Admin CLI and Just

The repository MUST include a `Justfile` with documented recipes for local development, validation, build, preview deploy, production deploy, configuration check, health check, and attachment cleanup. Destructive recipes MUST offer `--dry-run` where practical. A separate Go CLI is not required for MVP; add one only when operator workflows outgrow Just and Wrangler.

### FR-015 Logging and audit

The system MUST emit minimal structured logs for request ID, operation, issue reference where available, result, latency, and upstream error class. Logs MUST NOT include request/response bodies, comments, requester email, attachment names/content, tokens, signed URLs, GitHub private keys, or webhook URLs. Avoid a separate audit database in MVP; retain only operational/security events that are necessary to investigate failures.

## 6. Architecture

### Components

1. **Cloudflare Pages SPA** — one branded request form for the product.
2. **Pages Function** — small server-side API for validation, GitHub App auth, Issue creation, R2 upload/download authorization, minimal staff GitHub OAuth for protected attachments, confirmation email, and rate limiting.
3. **GitHub App** — least-privilege access to the single configured repository; private key stays in Function secrets.
4. **Private R2 bucket** — screenshot attachments with opaque keys and a defined retention policy.
5. **D1** — one minimal idempotency table to avoid duplicate Issues on request retry; never a ticket-content store. R2 object metadata holds attachment-to-issue association for MVP.
6. **Just + Wrangler** — local development, config checks, preview/production deploy, health checks, and attachment maintenance.

### Technology decision

Pages Functions run on the Workers runtime. Use TypeScript for the Function and SPA integration. The Go operator CLI is deferred; compiling the Function to Wasm would add complexity without helping the MVP.

## 7. Data model

No tenant/project registry is required. D1 contains only:

- `idempotency_records(key_hash, operation, result_ref, expires_at)`

GitHub remains authoritative for the issue and comments. D1 must not become the only place where a ticket's title, description, comments, assignment, or status can be recovered.

## 8. API outline

### Pages Function API

- `GET /api/form-config` — return configured form schema and branding.
- `POST /api/tickets` — validate submission and create an Issue in the one configured repository.
- `POST /api/attachments/init` — authorize a bounded upload to private R2.
- `POST /api/attachments/complete` — verify upload and associate it with the pending submission/ticket.
- `GET /api/attachments/{id}` — authorize and serve/download an attachment.
- `GET /api/auth/github/start` and `/api/auth/github/callback` — staff sign-in for protected attachment download only.
- `POST /api/auth/logout` — clear the staff session.
- `GET /api/health` — report readiness without exposing secrets.

MVP has no ticket listing, staff management UI, tenant/project administration, GitHub webhook, or MCP endpoint. Staff use GitHub Issues directly. GitHub OAuth is limited to authorization for attachment downloads. Function endpoints MUST use explicit input validation and MUST never accept an arbitrary repository name.

## 9. Security, privacy, and abuse controls

- GitHub App installation tokens MUST be scoped to the single configured repository; app private key lives only in Function secrets.
- Use per-IP and per-email rate limits; use Turnstile for the public form.
- Protect OAuth state/CSRF, use secure HttpOnly cookies, and limit attachment downloads to authorized staff.
- Scope every R2 object key to this deployment and ticket reference.
- Keep R2 private; use opaque keys; short TTL signed operations; narrow bucket CORS to configured Pages/embed origins.
- Keep attachments unavailable until upload verification and allowed-format checks complete; enforce retention and deletion workflows.
- Sanitize Markdown at render time and prevent stored XSS.
- Store GitHub App private key and email credentials as platform secrets; rotate and redact them.
- Repository visibility is inherited by Issues/comments. Sensitive customer data MUST only be sent to repositories approved for that data classification.
- Define privacy retention, data export/deletion, and incident response procedures before production launch.

## 10. Reliability and operational requirements

- GitHub and R2 calls MUST have timeouts, bounded retries, and upstream rate-limit handling.
- All side effects MUST be idempotent or protected by deduplication keys.
- Provide a health endpoint and a `just doctor` recipe for binding/config checks.
- Deploy through preview and production environments with separate GitHub Apps/repositories/secrets.
- If D1 is enabled, migrations MUST be versioned. R2 retention settings MUST be documented.

## 11. Acceptance criteria

1. A user without a GitHub account can submit a valid form and receives one ticket mapped to exactly one Issue in the configured repository.
2. Repeating a submission with the same idempotency key does not create another Issue.
3. A client cannot select a different repository or obtain a GitHub credential from the browser.
4. Uploaded files are stored in private R2 using opaque keys; public or expired URLs do not expose objects.
5. Oversized, unsupported, or malformed attachments are rejected.
6. Support staff can assign and manage the created Issue using native GitHub Issues.
7. The form displays configured branding, disclaimer, and privacy notice and works on mobile.
8. Logs contain request/failure context but no ticket body, comment text, requester email, attachment URL, or secret.
9. Just recipes for local development, configuration validation, preview deploy, production deploy, and health check are documented and repeatable.

## 12. Delivery phases

### Phase 0 — MVP

MVP includes:

- One product deployment connected to one GitHub repository; no multi-tenant or multi-project layer.
- Branded, mobile-friendly custom form SPA with server-side validation, disclaimer, and privacy notice.
- Small Pages Function that creates one GitHub Issue per submission using a server-side GitHub App credential.
- Markdown issue body, initial type/priority/status labels, native GitHub assignment/status/comments, and a simple SLA target recorded on the Issue.
- Private R2 screenshot upload with file limits, opaque keys, protected download links, and minimal GitHub sign-in for staff who open attachments.
- Basic requester confirmation email, rate limiting/Turnstile, minimal redacted logs, and Just recipes for local work and deployment.

The form may be embedded with an iframe if required at launch. Ticket portal, inbound replies, automated SLA timers, chat/status webhooks, MCP, custom agent UI, and multi-tenant support are deferred.

### Phase 1 — Workflow improvements

GitHub webhooks, richer ticket form fields, explicit sub-issue/link actions, automated SLA tracking, and status/comment-triggered Google Chat/Discord/Gmail notifications.

### Phase 2 — Requester and AI features

Requester ticket portal/replies, authenticated MCP endpoint, agent workflow helpers, and expanded attachment scanning/retention controls.

### Phase 3 — Scale and operations

Optional Go admin CLI, richer audit/observability, advanced SLA business calendars, and multi-project/multi-tenant support only if product demand requires it.

## 13. Open decisions

- What confirmation email provider should be used for the MVP receipt?
- Which attachment scanning service and supported file types/sizes are required?
- Are support repositories always private, and what customer data classification may they contain?
- Should the initial form be embedded by iframe at launch, or is a hosted Pages URL enough?
- What attachment types, maximum size, and retention period are acceptable for MVP?
- Which part of SLA tracking is required on day one versus the first follow-up release?
- Should public customer comments be written to GitHub Issues, or should customer-visible replies be separated from staff-only notes in D1?
- Which confirmation mail transport should be used: Gmail API or a transactional email provider?
- Which Just recipes are safe for production and what operator confirmation is required for destructive maintenance?

## 14. Reference documentation

- Cloudflare Workers languages: https://developers.cloudflare.com/workers/languages/
- Cloudflare Workers WebAssembly: https://developers.cloudflare.com/workers/runtime-apis/webassembly/
- Cloudflare R2 presigned URLs: https://developers.cloudflare.com/r2/api/s3/presigned-urls/
- Cloudflare Agents MCP server: https://developers.cloudflare.com/agents/model-context-protocol/apis/handler-api/
- Cloudflare Workers logging: https://developers.cloudflare.com/workers/observability/logs/workers-logs/
- GitHub REST API sub-issues: https://docs.github.com/en/rest/issues/sub-issues
- Gmail API sending: https://developers.google.com/workspace/gmail/api/guides/sending
- Gmail API push notifications: https://developers.google.com/workspace/gmail/api/guides/push
