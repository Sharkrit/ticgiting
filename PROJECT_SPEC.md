# ticgit — Git-Centric Ticket System

## Abstract

`ticgit` คือระบบรับและติดตามคำขอแบบ Service Desk ที่สร้างขึ้นสำหรับทีมซอฟต์แวร์และทีมปฏิบัติการ โดยใช้ GitHub Issues เป็นแหล่งข้อมูลหลัก แทนการสร้างฐานข้อมูล ticket แยกต่างหาก ผู้ใช้ส่งคำขอผ่านเว็บพอร์ทัลหรือ API แล้วระบบสร้าง GitHub Issue ใน repository ที่กำหนด พร้อมจัดประเภท มอบหมาย ติดตามสถานะ และแจ้งเตือน ทีมงานสามารถทำงานผ่านหน้าเว็บหรือ GitHub โดยข้อมูลสำคัญยังอยู่ใน workflow และประวัติของ GitHub

ระบบพัฒนาด้วย Go เน้นติดตั้งง่าย ดูแลได้เอง และเปิดให้ปรับใช้กับ GitHub.com หรือ GitHub Enterprise Server ได้ ส่วน `just` (Just command runner) ใช้เป็นทางลัดมาตรฐานสำหรับงานพัฒนา ติดตั้ง ตรวจสอบ และดูแลระบบ เช่น `just dev`, `just check`, `just install` และ `just doctor` โดยไม่ใช่ส่วน runtime หรือฐานข้อมูลของระบบ

แนวคิดหลักคือ “service desk ที่อยู่ใกล้กับงานพัฒนา” ไม่ใช่การทำ Jira JSM ให้ครบทุกโมดูลตั้งแต่ต้น เป้าหมายรุ่นแรกคือพอร์ทัลรับคำขอที่ใช้ง่ายสำหรับผู้ขอ และ workflow ที่เชื่อมกับ GitHub โดยตรง

## Product goals

- รับ incident, service request, bug และ feature request ผ่านฟอร์มที่กำหนดเองได้
- สร้างและติดตาม GitHub Issue โดยอัตโนมัติ พร้อมเก็บลิงก์ระหว่าง ticket กับ issue
- ให้เจ้าหน้าที่จัดคิว มอบหมาย จัดลำดับความสำคัญ และเปลี่ยนสถานะได้จากหน้าเดียว
- ใช้ GitHub เป็นระบบบันทึกหลัก ลดการทำข้อมูลซ้ำในฐานข้อมูลแยก
- ติดตั้ง self-hosted ได้ด้วยไฟล์ config และคำสั่ง `just`
- เปิด API และ webhook ให้เชื่อมกับระบบอื่นในอนาคต

## Non-goals for MVP

- ทำซ้ำความสามารถ ITSM เต็มรูปแบบ เช่น CMDB, asset management, change management และ billing
- รับประกัน SLA แบบปฏิทินธุรกิจ วันหยุด และหลายเขตเวลาที่ซับซ้อน
- รองรับ GitLab, Jira หรือระบบ ticket backend อื่นในรุ่นแรก
- เก็บไฟล์แนบหรือข้อมูลลูกค้าละเอียดอ่อนใน public repository

## Users and roles

- **Requester:** สร้างคำขอ ดู ticket ของตน และตอบกลับ
- **Agent:** ดูคิวทั้งหมด จัดหมวดหมู่ มอบหมาย เปลี่ยนสถานะ และตอบผู้ขอ
- **Admin:** ตั้งค่า repository, forms, labels, permissions, webhooks และผู้ดูแล
- **GitHub operator:** บัญชี GitHub App ที่ ticgit ใช้สร้าง/อ่าน issues, comments, labels และ assignments ตามสิทธิ์ขั้นต่ำ

## MVP capabilities

1. **Request portal:** ฟอร์มตามประเภทคำขอ รองรับ title, description, requester identity, category, urgency และ custom fields เบื้องต้น
2. **Ticket inbox:** ค้นหา/กรองตาม status, type, priority, assignee, label และวันที่ พร้อมหน้ารายละเอียดและ timeline
3. **GitHub synchronization:** สร้าง Issue จาก ticket, บันทึกหมายเลขและ URL, sync สถานะ/labels/assignees/comments และรับ webhook เมื่อมีการเปลี่ยนจาก GitHub
4. **Workflow:** สถานะเริ่มต้น `new`, `triaged`, `in_progress`, `waiting`, `resolved`, `closed`; ปรับ mapping ไปยัง GitHub open/closed state และ labels ได้
5. **Notifications:** อีเมลแจ้งรับเรื่อง/อัปเดต/มอบหมาย (ผ่าน SMTP ที่ตั้งค่าได้); ป้องกันการแจ้งซ้ำจาก webhook retry
6. **Admin:** ตั้งค่า GitHub App, owner/repository, mapping ของ labels, แบบฟอร์ม, base URL และ SMTP ผ่าน config หรือ environment variables
7. **Auditability:** แสดง event timeline จาก issue events/comments และบันทึก operation ID เพื่อทำ retry อย่างปลอดภัย

## Key data model

Ticket เป็นมุมมอง/ตัวแทนของ GitHub Issue ไม่ใช่สำเนาอิสระ โดยมีฟิลด์ที่อ่านจาก GitHub ได้แก่ `number`, `node_id`, `url`, `title`, `body`, `state`, `labels`, `assignees`, `author`, `created_at`, `updated_at`, `closed_at` และฟิลด์ ticgit ที่จำเป็นต่อการเชื่อมโยง เช่น `requester identity`, `form type`, `priority mapping`, `sync cursor`.

ถ้าต้องการให้ GitHub Issues เป็น backend จริง ควรจำกัด metadata ที่จำเป็นต่อการทำงานไว้ใน Issue body/labels และตั้งค่าระบบเสริมให้น้อยที่สุด หากต้องเก็บข้อมูลลับ, internal notes, identity mapping หรือ SLA state ที่ละเอียด จะต้องมีที่เก็บเสริม (เช่น SQLite/PostgreSQL) และยอมรับว่าเป็น hybrid backend อย่างชัดเจน

## Security and privacy boundary

GitHub Issue และ comment มีสิทธิ์การมองเห็นตาม repository: Issue ใน public repository เปิดเผยต่อสาธารณะ และ comment ไม่มีแนวคิด private/internal note ต่อ ticket ดังนั้น ticgit ต้องเตือนและบล็อกการส่งข้อมูลอ่อนไหวไปยัง public repo; รุ่น MVP ควรใช้ private repository เท่านั้นสำหรับ service request ภายใน และไม่แสดงช่อง internal note จนกว่าจะมี secure side store หรือกลไก private ที่ตรวจสอบได้ ห้ามใส่ access token ใน URL, log หรือ config ที่ commit เข้า repository; ใช้ GitHub App และเก็บ private key ใน secret manager/environment ที่จำกัดสิทธิ์

การเปิดพอร์ทัลให้บุคคลภายนอกโดยไม่เป็นสมาชิก repository ต้องทดสอบ authorization แยกจาก GitHub: requester ต้องเห็นเฉพาะ ticket ที่ตนมีสิทธิ์ แม้ service account ของ ticgit จะอ่าน Issues ได้ทั้งหมด

## Proposed architecture

- **Web/API:** Go HTTP service, server-rendered HTML สำหรับ MVP (หรือแยก frontend เมื่อมีเหตุผล), REST API `/api/v1`
- **Domain/service layer:** ticket workflow, authorization, validation, notification orchestration
- **GitHub adapter:** ใช้ GitHub REST API สำหรับ issues/comments/labels/assignees และ webhooks; ทำ retry, rate-limit handling, idempotency และ backoff
- **Webhook receiver:** ตรวจ HMAC signature, ตอบรับเร็ว, ป้องกัน event ซ้ำ และทำ reconciliation เป็นระยะเพื่อกู้กรณี webhook หาย
- **Persistence:** stateless mode ใช้ GitHub เป็น source of truth; optional SQLite/PostgreSQL สำหรับ session, cache, job queue, audit/idempotency metadata เมื่อจำเป็น
- **Operations:** structured logs, health/readiness endpoints, graceful shutdown, config validation และ container image

## Suggested stack

- Go (latest supported stable version at implementation time)
- Go `net/http` (or a small router such as chi), `html/template` for a small server-rendered MVP
- GitHub App authentication; REST API first, GraphQL only where it reduces round trips materially
- SQLite as optional single-node operational store; PostgreSQL only when multi-instance/queue needs justify it
- `just` as developer/operator command runner; Docker Compose as optional local deployment

## API sketch

- `GET /api/v1/tickets` — list/filter tickets
- `POST /api/v1/tickets` — validate request and create GitHub Issue
- `GET /api/v1/tickets/{id}` — ticket details and timeline
- `POST /api/v1/tickets/{id}/comments` — add requester/agent reply
- `PATCH /api/v1/tickets/{id}` — change mapped fields/status/assignee
- `POST /webhooks/github` — receive GitHub issue/comment events
- `GET /healthz`, `GET /readyz` — liveness/readiness

## Configuration sketch

```yaml
server:
  address: "127.0.0.1:8080"
  public_url: "https://support.example.com"
github:
  app_id: "${TICGIT_GITHUB_APP_ID}"
  installation_id: "${TICGIT_GITHUB_INSTALLATION_ID}"
  private_key_file: "${TICGIT_GITHUB_PRIVATE_KEY_FILE}"
  webhook_secret: "${TICGIT_GITHUB_WEBHOOK_SECRET}"
  repositories:
    - "acme/support"
workflow:
  default_labels: ["ticgit", "status:new"]
  status_labels:
    in_progress: "status:in-progress"
notifications:
  smtp_url: "${TICGIT_SMTP_URL}"
```

Config is illustrative: secrets should be resolved from environment/secret storage, and validation should fail closed when required values are missing.

## Justfile sketch

```just
set dotenv-load

default:
  @just --list

dev:
  go run ./cmd/ticgit serve --config config.local.yaml

build:
  go build -o ./bin/ticgit ./cmd/ticgit

check:
  gofmt -w .
  go vet ./...

test:
  go test ./...

run *ARGS:
  go run ./cmd/ticgit {{ARGS}}

doctor:
  go run ./cmd/ticgit doctor --config config.yaml
```

The final recipes should avoid printing secrets, distinguish read-only checks from mutating tasks, and use explicit confirmation/`--dry-run` for bulk changes.

## Delivery plan

1. **Foundation:** Go CLI/server skeleton, config validation, GitHub App setup guide, `just` recipes.
2. **Issue adapter:** create/list/get/update/comment issues; unit tests with a fake HTTP server.
3. **Portal MVP:** requester form, ticket detail, agent inbox, basic auth/authorization.
4. **Webhooks and notifications:** signature verification, deduplication, retry/reconciliation, SMTP templates.
5. **Hardening:** deployment docs, backup/restore guidance for optional store, rate-limit handling, accessibility, security review.

## Acceptance criteria for MVP

- A requester can submit a valid form and receive a ticket URL tied to exactly one GitHub Issue.
- Agent updates from ticgit appear on GitHub; relevant GitHub updates appear in ticgit after webhook delivery or reconciliation.
- Duplicate webhook delivery does not duplicate comments, notifications, or issue creation.
- Unauthorized requesters cannot enumerate or view another requester's tickets through the portal/API.
- Public repository mode warns that all issue contents/comments may be public and requires explicit acknowledgement.
- `just --list`, `just dev`, `just build`, and `just doctor` provide clear, repeatable operator workflows.

## Existing projects and differentiation

There are adjacent projects, so the broad idea is not entirely new:

- **ticgithub** converts a Gmail shared inbox to GitHub Issues and uses GitHub Actions for assignment/reminder workflows. It is a lightweight email-to-issue automation, rather than a full Go web service desk portal. [Repository](https://github.com/omsf-eco-infra/ticgithub)
- **Woden Desk / Service Desk & Project Sync** describes a customer portal backed by GitHub Issues and GitHub Projects, with replies, internal notes, SLA/timeline and feature voting. Its model is close to this product direction, though the public description presents it as a GitHub App/service. [GitHub Marketplace listing](https://github.com/apps/service-desk-project-sync)
- **TicGit** is also the name of an existing Git-native ticket tracker that stores tickets as Git metadata and currently has a Rust CLI/TUI. It is a different backend and product shape, but the exact name already has active use; choose another project name or obtain clarity on naming rights before publishing. [GitHub repository](https://github.com/schacon/ticgit), [project documentation](https://ticgit.dev/)
- **GLPI, Zammad, Request Tracker, and others** are broader open-source helpdesk/ITSM platforms, but they do not share the defining constraint of using GitHub Issues as the primary record store.

The defensible niche for ticgit is a self-hostable, Go-based, GitHub-native service desk with a clear privacy model, simple operations via `just`, and a deliberately small footprint. Before adopting the name, check existing `ticgit` projects carefully: “ticgit” has historical use as a Git ticketing tool, which could cause discoverability or namespace conflict.

## Open questions for product decisions

- Is the target internal IT support, customer support for software products, or both?
- Must requesters be able to submit tickets without GitHub accounts?
- Is a private GitHub repository acceptable as the only durable store, or are internal notes and customer identities required?
- Should email replies be in scope for MVP, or should the portal be the only requester channel initially?
- Which authentication should the portal support first: GitHub OAuth, OIDC, or email magic link?
