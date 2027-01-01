# Client change requests: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The client can ask for a change on their page, the team can revise and send again, and the list tracks every client's answer.

**Spec:** `docs/superpowers/specs/2027-01-01-client-change-requests-design.md`

**Constraints:** no approval between a request and the next approved version; unapproved text never leaves the API on `/public`; nothing is permanently deleted; no new dependencies; left uncommitted.

**Review focus:** a stale client tab answers after an update; both answers at the same moment; a request while the email is still going out; a changed client email or a closed link when revising; an archived proposal that was being revised.

### Task 1: API (`supabase/schema.sql`, `api/src/proposals/*`, `api/src/delivery/email.ts`, `api/test/link.spec.ts`)

Produces: columns `client_asked_at`, `client_asked_by`, `client_request`; `POST /public/:token/approve {name, edition}`; `POST /public/:token/request-change {name, edition, request}`; the client's view gains `edition` (Koya's `approved_at`), `client_asked_at`, `client_request`, `can_answer` (was `can_approve`), and `content` is null while revising; `POST /proposals/:id/reopen` also takes a sent proposal with an open request; list rows and `same_client` gain `accepted_at` and `client_asked_at`

- [x] Tests first, see them fail, implement, see all pass

### Task 2: Web (`lib/types.ts`, `lib/api.ts`, `client-proposal.tsx`, `next-step.tsx`, `status-badge.tsx`, `activity.tsx`, the list and the proposal page)

Produces: `stageOf(p): Stage` in `lib/types.ts`, used by the list, the badge and "This client has other proposals"

### Task 3: Browser test of the whole loop, screens on laptop and phone, docs

- [x] API tests, type checks, build and all browser tests pass
