# Rejecting, notifications, reports and the sidebar: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The client can reject, staff are told in the app, admins see reports, Claude usage and problems, and the app has a responsive sidebar.

**Spec:** `docs/superpowers/specs/2027-01-01-reject-notices-reports-sidebar-design.md`

## Global constraints

- No new dependencies, no Supabase settings in the web app, no permanent delete.
- No password, link token or proposal text in `problems`, notifications or logs.
- `supabase/schema.sql` stays safe to run again. New functions only for `service_role`.
- Commit only when the user asks.

## Review focus

- The database fails while a problem is being saved: the person still gets their error, quickly.
- A client rejects twice, or in a tab that shows an older version: one answer, or refused.
- Claude refuses or is cut off: it was paid for, so it is counted.
- A salesperson asks for a report, the problems, or someone else's proposal through a report: refused, and nothing shown.
- 1280 px wide with the sidebar, and a 360 px phone: nothing sticks out.

### Task 1: The client rejects

`proposals.client_rejected boolean`; `POST /public/:token/reject {name, edition, reason?}`; log action `reject`; `client_rejected` in the client's view, `list_proposals` and `same_client`; `rejectedEmail`. Tests in `api/test/link.spec.ts`.

- [x] Tests first, then implement

### Task 2: Problems, notifications, usage and reports in the API

`api/src/reports/problems.ts` (`Problems.log`), `api/src/reports/reports.controller.ts`, `api/src/ai/price.ts` (`costOf(model, usage): number | null`), `Writer` methods take `used?: (use: Use) => Promise<void>`, permission `report.view` for admins. Routes: `GET /notices`, `POST /notices/seen {until}`, `GET /problems`, `POST /problems {note, reference?, page?}`, `POST /problems/:id/solved {solved}`, `GET /reports/proposals?from&to`, `GET /reports/claude?from&to`. Tests in `api/test/reports.spec.ts` and `claude.spec.ts`.

- [x] Tests first, then implement

### Task 2b: The client's email

`asHtml(text)` and `attached` in `api/src/delivery/email.ts`; `password?` on `PdfInput`; `Email.attachments`; `detail().email.attached`. Tests in `mailer.spec.ts`, `pdf.spec.ts` and `link.spec.ts`.

- [x] Tests first, then implement

### Task 3: Web: sidebar and the new pages

`components/app-nav.tsx`, `components/notices.tsx`, `components/report-problem.tsx`, `components/period.tsx`; pages `/notifications`, `/reports`, `/usage`, `/problems`; `lg` and `xl` move up by the width of the sidebar.

- [x] Type check

### Task 4: Web: rejecting and the design fixes

Client's page, next step, list, call details form.

- [x] Type check

### Task 5: Browser tests, screens on three sizes, docs

- [x] API tests, type checks, build and all browser tests pass
