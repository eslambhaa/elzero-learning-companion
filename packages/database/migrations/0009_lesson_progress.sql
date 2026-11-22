-- Self-reported lesson completions. A learner can read only their own rows.
-- Only the API role writes them, through the functions below, after the server
-- has checked stage access, so the Data API cannot bypass the stage gate.
create table public.lesson_progress (
  user_id uuid not null references auth.users (id) on delete cascade,
  content_version_id uuid not null,
  content_item_id uuid not null,
  stage_version_id uuid not null,
  evidence_source text not null check (evidence_source = 'self_report'),
  verification_status text not null check (verification_status = 'unverified'),
  completed_at timestamptz not null default now(),
  primary key (user_id, content_item_id, content_version_id),
  foreign key (content_item_id, content_version_id)
    references public.content_items (id, content_version_id) on delete restrict,
  foreign key (stage_version_id, content_version_id)
    references public.stage_versions (id, content_version_id) on delete restrict
);
--> statement-breakpoint
alter table public.lesson_progress enable row level security;
--> statement-breakpoint
alter table public.lesson_progress force row level security;
--> statement-breakpoint
-- Clear Supabase's automatic grants, including for the role that bypasses RLS.
revoke all on public.lesson_progress from public, anon, authenticated, elzero_api, service_role;
--> statement-breakpoint
grant select (user_id, content_version_id, content_item_id, stage_version_id,
  evidence_source, verification_status, completed_at)
  on public.lesson_progress to authenticated;
--> statement-breakpoint
create policy lesson_progress_select_own on public.lesson_progress
  for select to authenticated using (user_id = (select auth.uid()));
--> statement-breakpoint
-- The migration role owns the table. This policy lets the write functions work
-- under forced RLS if that owner does not have BYPASSRLS.
create policy lesson_progress_owner on public.lesson_progress
  to current_user using (true) with check (true);
--> statement-breakpoint
create schema lesson_progress_private;
--> statement-breakpoint
revoke all on schema lesson_progress_private from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
-- A key is scoped to its learner and names the one lesson it may complete.
create table lesson_progress_private.idempotency_keys (
  user_id uuid not null references auth.users (id) on delete cascade,
  idempotency_key text not null,
  content_item_id uuid not null,
  content_version_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (user_id, idempotency_key)
);
--> statement-breakpoint
alter table lesson_progress_private.idempotency_keys enable row level security;
--> statement-breakpoint
alter table lesson_progress_private.idempotency_keys force row level security;
--> statement-breakpoint
create policy idempotency_keys_owner on lesson_progress_private.idempotency_keys
  to current_user using (true) with check (true);
--> statement-breakpoint
-- Returns the version and stage of a lesson item in the one published
-- Front-End version, or no row.
create function lesson_progress_private.resolve_lesson(lesson_id uuid)
returns table (version_id uuid, stage_id uuid)
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select count(*) from (select 1 from public.content_versions v
    join public.tracks t on t.id = v.track_id
    where t.key = 'front-end' and v.status = 'published' limit 2) published) > 1 then
    raise exception 'conflicting publications';
  end if;
  return query select i.content_version_id, i.stage_version_id
    from public.content_items i
    join public.content_versions v on v.id = i.content_version_id
    join public.tracks t on t.id = v.track_id
    where i.id = lesson_id and i.kind = 'lesson'
      and t.key = 'front-end' and v.status = 'published';
end
$$;
--> statement-breakpoint
-- Records one self-reported, unverified completion and returns the stored row.
-- FOR SHARE keeps the version published until commit. It writes nothing else.
create function lesson_progress_private.record_completion(actor uuid, lesson_id uuid, request_key text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  published uuid[];
  version uuid;
  stage uuid;
  stored_item uuid;
  stored_version uuid;
  result jsonb;
begin
  if actor is null or lesson_id is null or request_key is null
    or request_key !~ '^[A-Za-z0-9_-]{8,128}$' then
    raise exception 'invalid completion request';
  end if;
  select array_agg(locked.id) into published from (select v.id from public.content_versions v
    join public.tracks t on t.id = v.track_id
    where t.key = 'front-end' and v.status = 'published' for share of v) locked;
  if cardinality(published) > 1 then raise exception 'conflicting publications'; end if;
  version := published[1];
  select i.stage_version_id into stage from public.content_items i
    where i.id = lesson_id and i.content_version_id = version and i.kind = 'lesson';
  if stage is null then return jsonb_build_object('outcome', 'not_found'); end if;
  insert into lesson_progress_private.idempotency_keys
    (user_id, idempotency_key, content_item_id, content_version_id)
    values (actor, request_key, lesson_id, version) on conflict do nothing;
  select k.content_item_id, k.content_version_id into stored_item, stored_version
    from lesson_progress_private.idempotency_keys k
    where k.user_id = actor and k.idempotency_key = request_key;
  if stored_item is distinct from lesson_id or stored_version is distinct from version then
    return jsonb_build_object('outcome', 'key_conflict');
  end if;
  insert into public.lesson_progress (user_id, content_version_id, content_item_id,
    stage_version_id, evidence_source, verification_status)
    values (actor, version, lesson_id, stage, 'self_report', 'unverified')
    on conflict do nothing;
  select jsonb_build_object('outcome', 'ok', 'lessonId', p.content_item_id,
    'evidenceSource', p.evidence_source, 'verificationStatus', p.verification_status,
    'completedAt', p.completed_at) into result
    from public.lesson_progress p
    where p.user_id = actor and p.content_item_id = lesson_id and p.content_version_id = version;
  if result is null then raise exception 'completion is not visible'; end if;
  return result;
end
$$;
--> statement-breakpoint
revoke all on all tables in schema lesson_progress_private from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
revoke all on all functions in schema lesson_progress_private from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
grant usage on schema lesson_progress_private to elzero_api;
--> statement-breakpoint
grant execute on function lesson_progress_private.resolve_lesson(uuid),
  lesson_progress_private.record_completion(uuid, uuid, text) to elzero_api;
