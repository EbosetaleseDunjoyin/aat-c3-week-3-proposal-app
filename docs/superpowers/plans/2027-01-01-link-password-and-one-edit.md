# Link password, client approval, one edit, writing on save: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Lock the client's link with a password, let the client approve there, edit all sections at once, and have saving the call details write the proposal.

**Architecture:** The password and the client's approval are three new columns on `proposals`, checked in `ProposalsService`. The client's browser sends the password as `Authorization: Bearer <password>` on every `/public` request, so there is no cookie and no new route for reading. Writing on save is the web app calling the existing `generate` request.

**Tech Stack:** NestJS 12, zod 4, Supabase SQL functions, Next.js 16, Vitest, Playwright. No new dependencies.

**Spec:** `docs/superpowers/specs/2027-01-01-link-password-and-one-edit-design.md`

## Global Constraints

- The password is never in an email, a log line or an answer to the client.
- Links without a password keep opening, and cannot be used to approve.
- 20 tries per link and address, 100 per link, in 15 minutes.
- Nothing is permanently deleted. No new dependencies. Changes are left uncommitted for Koya to review.

## Review Focus

- The client types the password in small letters, with a space or a long dash: it opens (Tasks 1 and 3).
- The client presses Approve twice, or while the email is still being sent: recorded once, and delivery still finishes (Task 1).
- The link is closed while the client has the page open: approving is refused with a clear message (Task 1).
- A section was left empty by Claude: the other sections can still be saved (Task 4).
- The page is reloaded while Claude writes: it does not start a second time (Task 5).

---

### Task 1: API, password and the client's approval

**Files:** create `api/src/proposals/password.ts`, `api/test/link.spec.ts`; modify `supabase/schema.sql`, `api/src/proposals/proposals.{service,controller}.ts`, `api/src/delivery/email.ts`, `api/test/approval.spec.ts`

**Produces:** `newPassword(): string`, `samePassword(a: string, b: string): boolean`; columns `share_password text`, `accepted_at timestamptz`, `accepted_by text`; `GET /public/:token`, `GET /public/:token/pdf`, `POST /public/:token/approve {name}`, all taking the password as a bearer token; the client's view gains `accepted_at`, `accepted_by`, `can_approve`; `GET /proposals` rows gain `accepted_at`

- [x] Tests in `link.spec.ts`: refused without and with a wrong password (401, no client name), opened with the right one however it is typed, 429 after 20 tries, old links open without one, same password after reopening, not in the email or the client's answer, approving once, twice at the same time, during delivery, on an old, archived or closed link, blocks reopening, owner told, admins told when the owner has left, failed email only logged
- [x] See them fail, implement, see them pass
- [x] Give the tests in `approval.spec.ts` that open a link the password

### Task 2: API, one save for many sections

**Files:** modify `api/src/proposals/proposals.{service,controller}.ts`, tests that use the old route

**Produces:** `PUT /proposals/:id/sections {version, content: Partial<Content>}`, which replaces `PUT /proposals/:id/sections/:section`

- [x] Tests in `drafting.spec.ts`: several sections saved with one log line that names them, a blank or unknown section or none at all is a 400 and saves nothing, a stale version is a 409
- [x] See them fail, implement, move the existing tests to the new route, see all pass

### Task 3: Web, the client's page and the staff panel

**Files:** create `web/components/client-proposal.tsx`; modify `web/app/p/[token]/page.tsx`, `web/lib/api.ts`, `web/lib/types.ts`, `web/components/next-step.tsx`, `web/components/activity.tsx`, `web/app/(app)/page.tsx`

**Consumes:** Task 1. **Produces:** `clientLink(token, password)` in `web/lib/api.ts`

### Task 4: Web, one edit

**Files:** modify `web/app/(app)/proposals/[id]/page.tsx`, `web/components/section.tsx`, `web/components/next-step.tsx`

**Consumes:** Task 2. Only sections that were touched are kept as edits and sent.

### Task 5: Web, writing on save

**Files:** modify `web/components/intake-form.tsx`, `web/app/(app)/proposals/new/page.tsx`, `web/app/(app)/proposals/[id]/page.tsx`

`onSave` gains a fourth argument, `write: boolean`. The new page opens the proposal at `#write`, which the proposal page removes before it starts writing.

### Task 6: Browser tests and docs

**Files:** modify `web/e2e/flow.spec.ts`, `docs/guide.md`, `docs/documentation.md`, `docs/design.md`, `docs/testing-evidence.md`

- [x] The full path, one edit, the conflict, and writing on save, in a real browser. Look at the new screens on a laptop and a phone
- [x] API tests, both builds and all browser tests pass
