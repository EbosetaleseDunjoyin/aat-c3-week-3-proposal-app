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
-- What the client types to open the link. Null on links from before there were passwords, which open without one
alter table proposals add column if not exists share_password text;
-- The client's own approval, given on their page. It is not Koya's approval (approved_by), which comes first
alter table proposals add column if not exists accepted_at timestamptz;
alter table proposals add column if not exists accepted_by text; -- the name they typed
-- Or the change they asked for instead. Cleared when Koya approves the next version, which they can answer again. The log keeps it
alter table proposals add column if not exists client_asked_at timestamptz;
alter table proposals add column if not exists client_asked_by text;
alter table proposals add column if not exists client_request text;
-- They said no, instead of asking for a change. client_asked_by and client_request then hold who, and why if they said
alter table proposals add column if not exists client_rejected boolean not null default false;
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
create index if not exists proposal_events_recent on proposal_events (created_at);

-- Up to when someone has seen their notifications, which are worked out from the log and the problems (see notices)
alter table profiles add column if not exists notices_seen_at timestamptz not null default now();

-- What went wrong on the server, and what colleagues reported. Never a password, a link's token or proposal text
create table if not exists problems (
  id          uuid primary key default gen_random_uuid(),
  reference   text unique,                       -- what the person saw with the error
  step        text not null default '',
  message     text not null default '',
  route       text not null default '',          -- the request, or the page it was reported from
  user_id     uuid references profiles (user_id), -- null when it was a client
  proposal_id uuid references proposals (id),
  note        text,                              -- what the person said about it
  noted_at    timestamptz,
  solved_at   timestamptz,
  solved_by   uuid references profiles (user_id),
  created_at  timestamptz not null default now()
);
create index if not exists problems_recent on problems (created_at);

-- Each answer from Claude that has to be paid for
create table if not exists claude_uses (
  id            bigint generated always as identity primary key,
  user_id       uuid not null references profiles (user_id),
  proposal_id   uuid references proposals (id),  -- null when a file is read before there is a proposal
  kind          text not null check (kind in ('read', 'generate', 'regenerate')),
  model         text not null,
  input_tokens  integer not null,                -- the whole prompt
  output_tokens integer not null,
  cost_usd      numeric,                         -- at the price of that day. Null for a model without a known price
  created_at    timestamptz not null default now()
);
create index if not exists claude_uses_recent on claude_uses (created_at);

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
alter table problems        enable row level security;
alter table claude_uses     enable row level security;
revoke all on profiles, proposals, materials, proposal_events, rate_limits, problems, claude_uses from anon, authenticated;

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
      p.created_at, p.updated_at, p.sent_at, p.archived_at, p.accepted_at, p.client_asked_at, p.client_rejected, p.last_error is not null as has_error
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
        select case when can_see(x, p_user, p_role) then x.id end as id, xo.full_name as owner_name, x.company_name, x.status, x.archived_at, x.accepted_at, x.client_asked_at, x.client_rejected, x.updated_at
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
-- after sending it can be closed on its own. Reopened after the client asked for a change or said no, it stays open to say so, without the text:
-- nobody has approved that yet.
create or replace function proposal_by_token(p_token text) returns jsonb language sql stable as $$
  select case when p.status in ('approved', 'sending', 'sent') then to_jsonb(p) else to_jsonb(p) || '{"content": null}' end
  from proposals p
  where p.share_token = p_token and p.link_closed_at is null
    and (p.status in ('approved', 'sending', 'sent') or (p.client_asked_at is not null and p.archived_at is null))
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

-- ---- notifications, problems and reports

-- An approver hears of a proposal for as long as it waits. The owner hears what came of it, or the admins once the owner has left.
-- Admins also hear of problems that are not solved. Nobody hears of what they did themselves.
create or replace function notices(p_user uuid, p_role text) returns jsonb language sql stable as $$
  select jsonb_build_object('items', coalesce(jsonb_agg(to_jsonb(n) || jsonb_build_object('fresh', n.created_at > me.notices_seen_at) order by n.created_at desc), '[]'))
  from profiles me cross join lateral (
    select 'e' || e.id as id, e.action || case when e.outcome = 'failed' then ' failed' else '' end as kind,
      p.id as proposal_id, p.company_name, u.full_name as actor_name, e.detail, e.created_at
    from proposal_events e join proposals p on p.id = e.proposal_id join profiles o on o.user_id = p.owner_id left join profiles u on u.user_id = e.actor_id
    where e.created_at > now() - interval '60 days' and e.actor_id is distinct from p_user and case
      when e.action = 'submit' then p_role in ('approver', 'admin') and p.owner_id <> p_user and p.status = 'pending_approval' and p.archived_at is null
        and not exists (select from proposal_events later where later.proposal_id = p.id and later.action = 'submit' and later.id > e.id)
      when p.owner_id = p_user or (o.role = 'removed' and p_role = 'admin') then
        case when e.outcome = 'ok' then e.action in ('request_changes', 'sent', 'accept', 'ask_change', 'reject') else e.action = 'send' and e.outcome = 'failed' end
      else false end
    union all
    select 'p' || x.id, case when x.note is null then 'problem' else 'report' end, p.id, p.company_name, u.full_name, coalesce(x.note, x.message), coalesce(x.noted_at, x.created_at)
    from problems x left join proposals p on p.id = x.proposal_id left join profiles u on u.user_id = x.user_id
    -- A failure on their own proposal is already in the list above, or was on their screen
    where p_role = 'admin' and x.solved_at is null and x.user_id is distinct from p_user and (x.note is not null or p.owner_id is distinct from p_user)
      and coalesce(x.noted_at, x.created_at) > now() - interval '60 days'
    order by created_at desc limit 50
  ) n
  where me.user_id = p_user
$$;

create or replace function seen_notices(p_user uuid, p_until timestamptz) returns void language sql as $$
  update profiles set notices_seen_at = greatest(notices_seen_at, least(p_until, now())) where user_id = p_user
$$;

create or replace function log_problem(p_reference text, p_step text, p_message text, p_route text, p_user uuid default null, p_proposal uuid default null)
returns void language sql as $$
  insert into problems (reference, step, message, route, user_id, proposal_id)
  values (p_reference, p_step, left(p_message, 1000), p_route, p_user, (select id from proposals where id = p_proposal))
$$;

-- Added to the error it is about when that was theirs, and otherwise kept on its own
create or replace function report_problem(p_user uuid, p_role text, p_note text, p_reference text default null, p_page text default '', p_proposal uuid default null)
returns void language plpgsql as $$
begin
  update problems set note = concat_ws(E'\n', note, p_note), noted_at = now(), solved_at = null, solved_by = null where reference = p_reference and user_id = p_user;
  if not found then
    insert into problems (route, user_id, proposal_id, note, noted_at)
    values (p_page, p_user, (select p.id from proposals p where p.id = p_proposal and can_see(p, p_user, p_role)), p_note, now());
  end if;
end $$;

-- shortcut: the newest 500, because the web app filters what it gets. Filter and page here when there are more
create or replace function list_problems() returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(r order by r.created_at desc), '[]') from (
    select x.id, x.reference, x.step, x.message, x.route, x.note, x.noted_at, x.solved_at, s.full_name as solved_by, x.created_at,
      u.full_name as user_name, x.proposal_id, p.company_name
    from problems x left join profiles u on u.user_id = x.user_id left join profiles s on s.user_id = x.solved_by left join proposals p on p.id = x.proposal_id
    order by x.created_at desc limit 500
  ) r
$$;

create or replace function solve_problem(p_id uuid, p_user uuid, p_solved boolean) returns boolean language plpgsql as $$
begin
  update problems set solved_at = case when p_solved then now() end, solved_by = case when p_solved then p_user end where id = p_id;
  return found;
end $$;

create or replace function log_use(p_user uuid, p_kind text, p_use jsonb, p_proposal uuid default null) returns void language sql as $$
  insert into claude_uses (user_id, proposal_id, kind, model, input_tokens, output_tokens, cost_usd)
  select p_user, p_proposal, p_kind, model, input_tokens, output_tokens, cost_usd from jsonb_populate_record(null::claude_uses, p_use)
$$;

-- A proposal belongs to the period in which Koya first approved it, because from then on the client can open it. It counts once, as
-- where it stands now, so the four parts add up to "approved".
create or replace function report_proposals(p_from timestamptz, p_to timestamptz) returns jsonb language sql stable as $$
  with first as (
    select proposal_id, min(created_at) filter (where action = 'approve') as approved_at,
      min(created_at) filter (where action in ('accept', 'ask_change', 'reject')) as answered_at
    from proposal_events where action in ('approve', 'accept', 'ask_change', 'reject') group by proposal_id
  ), counted as (
    select o.user_id, o.full_name, (p.created_at >= p_from and p.created_at < p_to) as is_new,
      coalesce(f.approved_at >= p_from and f.approved_at < p_to, false) as is_out, extract(epoch from f.answered_at - f.approved_at) / 86400 as days,
      case when p.accepted_at is not null then 'accepted' when p.client_asked_at is null then 'waiting' when p.client_rejected then 'rejected' else 'changes' end as stands
    from proposals p join profiles o on o.user_id = p.owner_id left join first f on f.proposal_id = p.id
  ), totals as (
    select user_id, full_name, count(*) filter (where is_new) as created, count(*) filter (where is_out) as approved,
      count(*) filter (where is_out and stands = 'accepted') as accepted, count(*) filter (where is_out and stands = 'changes') as changes,
      count(*) filter (where is_out and stands = 'rejected') as rejected, count(*) filter (where is_out and stands = 'waiting') as waiting,
      avg(days) filter (where is_out) as days_to_answer, grouping(user_id) = 1 as everyone
    from counted where is_new or is_out group by grouping sets ((user_id, full_name), ())
  )
  select (select to_jsonb(t) - '{user_id, full_name, everyone}'::text[] from totals t where everyone) || jsonb_build_object(
    'people', (select coalesce(jsonb_agg(to_jsonb(t) - '{user_id, full_name, everyone, days_to_answer}'::text[] || jsonb_build_object('name', full_name) order by approved desc, created desc, full_name), '[]') from totals t where not everyone),
    'rejections', (
      select coalesce(jsonb_agg(r order by r.created_at desc), '[]') from (
        select e.proposal_id, p.company_name, e.detail, e.created_at from proposal_events e join proposals p on p.id = e.proposal_id
        where e.action = 'reject' and e.created_at >= p_from and e.created_at < p_to order by e.created_at desc limit 50
      ) r
    )
  )
$$;

create or replace function report_claude(p_from timestamptz, p_to timestamptz) returns jsonb language sql stable as $$
  with used as (
    select c.*, u.full_name from claude_uses c join profiles u on u.user_id = c.user_id where c.created_at >= p_from and c.created_at < p_to
  )
  select jsonb_build_object(
    'uses', count(*), 'cost', coalesce(sum(cost_usd), 0), 'unpriced', count(*) filter (where cost_usd is null),
    'input_tokens', coalesce(sum(input_tokens), 0), 'output_tokens', coalesce(sum(output_tokens), 0),
    'people', (select coalesce(jsonb_agg(g order by g.cost desc, g.uses desc, g.name), '[]') from (select full_name as name, count(*) as uses, coalesce(sum(cost_usd), 0) as cost from used group by user_id, full_name) g),
    'kinds', (select coalesce(jsonb_agg(g order by g.cost desc, g.uses desc, g.name), '[]') from (select kind as name, count(*) as uses, coalesce(sum(cost_usd), 0) as cost from used group by kind) g)
  ) from used
$$;

-- New functions are open to everyone until this runs
revoke execute on function get_profile, list_profiles, create_profile, set_role, can_see, list_proposals, get_proposal,
  proposal_by_token, log_events, create_proposal, change_proposal, use_limit,
  notices, seen_notices, log_problem, report_problem, list_problems, solve_problem, log_use, report_proposals, report_claude from public, anon, authenticated;
grant execute on function get_profile, list_profiles, create_profile, set_role, can_see, list_proposals, get_proposal,
  proposal_by_token, log_events, create_proposal, change_proposal, use_limit,
  notices, seen_notices, log_problem, report_problem, list_problems, solve_problem, log_use, report_proposals, report_claude to service_role;
grant select, insert, update, delete on profiles, proposals, materials, rate_limits to service_role;
grant select, insert on proposal_events, claude_uses to service_role;
grant select, insert, update on problems to service_role;
notify pgrst, 'reload schema';
