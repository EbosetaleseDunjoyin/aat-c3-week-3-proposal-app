-- Koya proposals: run once in Supabase → SQL Editor. Safe to run again.
-- Only the API server reads these tables. Nothing is readable with the publishable key.

create table if not exists profiles (
  user_id    uuid primary key references auth.users (id),
  full_name  text not null,
  email      text not null unique,
  role       text not null check (role in ('salesperson', 'approver', 'admin', 'removed')),
  created_at timestamptz not null default now()
);

create table if not exists proposals (
  id                   uuid primary key default gen_random_uuid(),
  owner_id             uuid not null references profiles (user_id),
  -- intake fields (assets/intake-form-fields.md)
  client_name          text not null,
  client_email         text not null default '',
  company_name         text not null,
  date_of_call         date,
  salesperson_name     text not null,
  client_needs_summary text not null default '',
  project_scope        text not null default '',
  goals_and_objectives text not null default '',
  recommended_services text not null default '',
  proposed_timeline    text not null default '',
  estimated_pricing    text not null default '',
  -- draft
  status               text not null default 'draft'
                       check (status in ('draft', 'pending_approval', 'changes_requested', 'approved', 'sending', 'sent')),
  version              integer not null default 1,  -- goes up on every change, so a stale edit or approval is refused
  content              jsonb,                       -- {section key: text}; null until generated
  gaps                 jsonb not null default '[]', -- [{section, question}]
  materials_used       jsonb not null default '[]', -- [{name, how}]
  ai_model             text,
  -- approval and delivery
  submitted_at         timestamptz,
  review_comment       text,
  approved_by          uuid references profiles (user_id),
  approved_at          timestamptz,
  share_token          text not null unique,
  pdf_path             text,
  sent_at              timestamptz,
  last_error           jsonb,                       -- {step, message, maybe_sent}
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  -- The app checks this too. Here, a bug in the app still cannot skip approval.
  constraint approved_before_delivery check (
    status not in ('approved', 'sending', 'sent') or (approved_by is not null and approved_at is not null)
  )
);
create index if not exists proposals_owner on proposals (owner_id, updated_at desc);

create table if not exists materials (
  id           uuid primary key default gen_random_uuid(),
  proposal_id  uuid not null references proposals (id),
  name         text not null,
  kind         text not null check (kind in ('text', 'pdf')),
  text         text,   -- pasted text, TXT and MD files
  storage_path text,   -- PDFs
  size_bytes   integer not null,
  created_at   timestamptz not null default now(),
  check ((kind = 'text') = (text is not null) and (kind = 'pdf') = (storage_path is not null))
);
create index if not exists materials_proposal on materials (proposal_id);

create table if not exists proposal_events (
  id          bigint generated always as identity primary key,
  proposal_id uuid not null references proposals (id),
  actor_id    uuid references profiles (user_id),
  action      text not null,
  step        text,
  outcome     text not null default 'ok' check (outcome in ('ok', 'failed', 'refused')),
  detail      text not null default '',
  created_at  timestamptz not null default now()
);
create index if not exists proposal_events_proposal on proposal_events (proposal_id, id);

create or replace function refuse_event_change() returns trigger language plpgsql as
$$ begin raise exception 'proposal_events is append-only'; end $$;
drop trigger if exists proposal_events_append_only on proposal_events;
create trigger proposal_events_append_only before update or delete on proposal_events
  for each row execute function refuse_event_change();

alter table profiles        enable row level security;
alter table proposals       enable row level security;
alter table materials       enable row level security;
alter table proposal_events enable row level security;
revoke all on profiles, proposals, materials, proposal_events from anon, authenticated;

-- Private file storage for attachments and approved PDFs
insert into storage.buckets (id, name, public) values ('proposals', 'proposals', false)
on conflict (id) do nothing;
