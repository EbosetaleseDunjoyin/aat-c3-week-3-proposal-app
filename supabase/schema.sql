-- Koya proposals: run in Supabase → SQL Editor, and again whenever this file changes. Safe to run again.
-- Only the API server uses these tables and functions, with the secret key. The publishable key can reach nothing.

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
-- Separate from status, so a restored proposal is where it was
alter table proposals add column if not exists archived_at timestamptz;
-- Set when a sent proposal's link should no longer open, for example because it went to the wrong person
alter table proposals add column if not exists link_closed_at timestamptz;
create index if not exists proposals_owner on proposals (owner_id, updated_at desc);
create index if not exists proposals_client on proposals (client_email);
create index if not exists proposals_company on proposals (lower(company_name));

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

create table if not exists rate_limits (
  key       text primary key, -- what is limited, and for whom
  used      integer not null,
  resets_at timestamptz not null
);

create or replace function refuse_event_change() returns trigger language plpgsql as
$$ begin raise exception 'proposal_events is append-only'; end $$;
drop trigger if exists proposal_events_append_only on proposal_events;
create trigger proposal_events_append_only before update or delete on proposal_events
  for each row execute function refuse_event_change();

alter table profiles        enable row level security;
alter table proposals       enable row level security;
alter table materials       enable row level security;
alter table proposal_events enable row level security;
alter table rate_limits     enable row level security;
revoke all on profiles, proposals, materials, proposal_events, rate_limits from anon, authenticated;

-- Private file storage for attachments and approved PDFs
insert into storage.buckets (id, name, public) values ('proposals', 'proposals', false)
on conflict (id) do nothing;

-- What the API calls. Each call is one transaction: all of it is saved, or none of it.

create or replace function get_profile(p_id uuid) returns jsonb language sql stable as $$
  select jsonb_build_object('id', user_id, 'full_name', full_name, 'email', email, 'role', role) from profiles where user_id = p_id
$$;

create or replace function list_profiles() returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(get_profile(user_id) order by full_name), '[]') from profiles
$$;

create or replace function create_profile(p_id uuid, p_full_name text, p_email text, p_role text) returns jsonb language sql as $$
  insert into profiles (user_id, full_name, email, role) values (p_id, p_full_name, p_email, p_role);
  select get_profile(p_id);
$$;

create or replace function set_role(p_id uuid, p_role text) returns jsonb language sql as $$
  update profiles set role = p_role where user_id = p_id;
  select get_profile(p_id);
$$;

create or replace function can_see(p proposals, p_user uuid, p_role text) returns boolean language sql immutable as $$
  select p_role = 'admin' or p.owner_id = p_user or (p_role = 'approver' and p.submitted_at is not null)
$$;

-- shortcut: newest 1000 only, because the web app filters what it gets. Filter and page here when the register outgrows that
-- Archived ones come last, so they never take the place of one in use
create or replace function list_proposals(p_user uuid, p_role text) returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(r order by r.updated_at desc), '[]') from (
    select p.id, p.owner_id, o.full_name as owner_name, p.client_name, p.company_name, p.salesperson_name, p.date_of_call, p.status,
      p.created_at, p.updated_at, p.sent_at, p.archived_at, p.last_error is not null as has_error
    from proposals p join profiles o on o.user_id = p.owner_id where can_see(p, p_user, p_role)
    order by p.archived_at is not null, p.updated_at desc limit 1000
  ) r
$$;

-- same_client: other proposals for this client, so two people do not send competing ones. A client is an email address, or a
-- company name. Everyone who can open this proposal sees whose the others are, but gets an id only for those they may open.
create or replace function get_proposal(p_id uuid, p_user uuid, p_role text) returns jsonb language sql stable as $$
  select to_jsonb(p) || jsonb_build_object(
    'owner_name', o.full_name, 'owner_email', o.email, 'owner_role', o.role, 'approved_by_name', a.full_name,
    'same_client', (
      select coalesce(jsonb_agg(s order by s.updated_at desc), '[]') from (
        select case when can_see(x, p_user, p_role) then x.id end as id, xo.full_name as owner_name, x.company_name, x.status, x.archived_at, x.updated_at
        from proposals x join profiles xo on xo.user_id = x.owner_id
        where x.id <> p.id and ((p.client_email <> '' and x.client_email = p.client_email) or lower(x.company_name) = lower(p.company_name))
        order by x.updated_at desc limit 5
      ) s
    ),
    'materials', (select coalesce(jsonb_agg(m order by m.created_at, m.id), '[]') from materials m where m.proposal_id = p.id),
    'events', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', e.id, 'action', e.action, 'step', e.step, 'outcome', e.outcome, 'detail', e.detail, 'created_at', e.created_at, 'actor_name', u.full_name
      ) order by e.id desc), '[]')
      from proposal_events e left join profiles u on u.user_id = e.actor_id where e.proposal_id = p.id
    )
  )
  from proposals p join profiles o on o.user_id = p.owner_id left join profiles a on a.user_id = p.approved_by
  where p.id = p_id and can_see(p, p_user, p_role)
$$;

-- The client's link opens once the proposal is approved, so it can also be sent by hand. Reopening the proposal closes it, and
-- after sending it can be closed on its own.
create or replace function proposal_by_token(p_token text) returns jsonb language sql stable as $$
  select to_jsonb(p) from proposals p where p.share_token = p_token and p.status in ('approved', 'sending', 'sent') and p.link_closed_at is null
$$;

-- KLOG1 tells the API that it was the log that failed
create or replace function log_events(p_id uuid, p_actor uuid, p_events jsonb) returns void language plpgsql as $$
begin
  insert into proposal_events (proposal_id, actor_id, action, step, outcome, detail)
  select p_id, p_actor, e ->> 'action', e ->> 'step', coalesce(e ->> 'outcome', 'ok'), coalesce(e ->> 'detail', '')
  from jsonb_array_elements(p_events) with ordinality as list (e, n) order by n;
exception when others then
  raise exception using errcode = 'KLOG1', message = 'The activity log could not be written: ' || sqlerrm;
end $$;

-- p_set is {column: value}, for the columns to save. The API picks the id, so sending the same request twice creates one proposal.
-- Another proposal for the same client and call date is most likely this one, typed in again. It is refused with KDUP1 and what
-- was found, unless p_set has "separate". shortcut: two people saving in the same instant both succeed, and same_client tells them.
create or replace function create_proposal(p_actor uuid, p_set jsonb) returns uuid language plpgsql as $$
declare
  new_id uuid;
  found_one jsonb;
begin
  if not p_set ? 'separate' then
    select jsonb_build_object('id', case when can_see(x, p_actor, me.role) then x.id end, 'owner_name', o.full_name, 'company_name', x.company_name, 'status', x.status, 'archived', x.archived_at is not null)
    into found_one
    from proposals x join profiles o on o.user_id = x.owner_id join profiles me on me.user_id = p_actor
    where x.id <> (p_set ->> 'id')::uuid and x.date_of_call = (p_set ->> 'date_of_call')::date
      and (x.client_email = p_set ->> 'client_email' or lower(x.company_name) = lower(p_set ->> 'company_name'))
    order by can_see(x, p_actor, me.role) desc, x.created_at limit 1;
    if found_one is not null then raise exception using errcode = 'KDUP1', message = found_one::text; end if;
  end if;
  execute (
    select format('insert into proposals (%1$s) select %1$s from jsonb_populate_record(null::proposals, $1) on conflict (id) do nothing returning id', string_agg(quote_ident(k), ', '))
    from jsonb_object_keys(p_set - 'separate') k
  ) into new_id using p_set;
  if new_id is not null then perform log_events(new_id, p_actor, '[{"action": "create"}]'); end if;
  return (p_set ->> 'id')::uuid;
end $$;

-- Saves nothing and returns null if the proposal has changed since p_seen (its updated_at when the API checked it).
-- That is what makes a double click send one email.
create or replace function change_proposal(
  p_id uuid, p_actor uuid, p_seen timestamptz, p_set jsonb, p_events jsonb,
  p_keep_version boolean default false, p_attach jsonb default null, p_detach uuid default null
) returns jsonb language plpgsql as $$
declare
  saved proposals;
begin
  execute 'update proposals p set updated_at = now(), version = p.version + $4'
    || coalesce((select string_agg(format(', %1$I = r.%1$I', k), '') from jsonb_object_keys(p_set) k), '')
    || ' from jsonb_populate_record(null::proposals, $3) r where p.id = $1 and p.updated_at = $2 returning p.*'
    into saved using p_id, p_seen, p_set, case when p_keep_version then 0 else 1 end;
  if saved.id is null then return null; end if;

  if p_attach is not null then
    insert into materials (id, proposal_id, name, kind, text, storage_path, size_bytes)
    select id, p_id, name, kind, text, storage_path, size_bytes from jsonb_populate_record(null::materials, p_attach);
  end if;
  delete from materials where id = p_detach and proposal_id = p_id;
  perform log_events(p_id, p_actor, p_events);
  return to_jsonb(saved);
end $$;

-- Counts one use. Returns 0 while within the limit, and otherwise the seconds to wait.
create or replace function use_limit(p_key text, p_max integer, p_seconds integer) returns integer language plpgsql as $$
declare
  r rate_limits;
begin
  delete from rate_limits where resets_at <= now();
  insert into rate_limits values (p_key, 1, now() + make_interval(secs => p_seconds))
    on conflict (key) do update set used = rate_limits.used + 1 returning * into r;
  return case when r.used > p_max then ceil(extract(epoch from r.resets_at - now())) else 0 end;
end $$;

-- New functions are open to everyone until this runs
revoke execute on function get_profile, list_profiles, create_profile, set_role, can_see, list_proposals, get_proposal,
  proposal_by_token, log_events, create_proposal, change_proposal, use_limit from public, anon, authenticated;
grant execute on function get_profile, list_profiles, create_profile, set_role, can_see, list_proposals, get_proposal,
  proposal_by_token, log_events, create_proposal, change_proposal, use_limit to service_role;
grant select, insert, update, delete on profiles, proposals, materials, rate_limits to service_role;
grant select, insert on proposal_events to service_role;
notify pgrst, 'reload schema';
