-- Tasks-only alternative stage completion (B023 slice 1). When the latest
-- check job of every required assignment of a stage is passed, the stage gets
-- a server row with outcome completed_alternative. Nothing here is a verified
-- quiz claim. The required list is versioned config in code
-- (stageAlternativeConfig) and comes in as an argument. Only the API role
-- writes, through the function below; no role gets a direct insert grant.
-- A server completed row is never changed or downgraded; any other row
-- (self_report, external_unverified, server incomplete/pending) is replaced.
create policy stage_progress_owner on public.stage_progress
  to current_user using (true) with check (true);
--> statement-breakpoint
create schema stage_alternative_private;
--> statement-breakpoint
revoke all on schema stage_alternative_private from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
-- Returns completed_alternative (row written), already_completed (a server
-- completed row exists) or not_completed (no write).
create function stage_alternative_private.complete(actor uuid, version_id uuid,
  stage_id uuid, item_keys text[])
returns text language plpgsql security definer set search_path = '' as $$
declare
  required integer;
  matched integer;
  passed integer;
begin
  if actor is null or version_id is null or stage_id is null then
    raise exception 'invalid stage alternative request';
  end if;
  if exists (select 1 from public.stage_progress p
      where p.user_id = actor and p.content_version_id = version_id
        and p.stage_version_id = stage_id and p.source = 'server'
        and p.outcome in ('completed_learning', 'completed_alternative')) then
    return 'already_completed';
  end if;
  select count(distinct k) into required from unnest(item_keys) k where k is not null;
  if required = 0 then
    return 'not_completed';
  end if;
  -- Every key must be an assignment of this stage in this version.
  select count(*) into matched from public.content_items i
    where i.content_version_id = version_id and i.stage_version_id = stage_id
      and i.kind = 'assignment' and i.item_key = any (item_keys);
  if matched <> required then
    return 'not_completed';
  end if;
  -- Only the latest job per item counts.
  select count(*) into passed from (
    select distinct on (j.content_item_id) j.state
    from public.assignment_check_jobs j
    join public.content_items i on i.id = j.content_item_id
    where j.user_id = actor and i.content_version_id = version_id
      and i.stage_version_id = stage_id and i.item_key = any (item_keys)
    order by j.content_item_id, j.created_at desc, j.id desc
  ) latest where latest.state = 'passed';
  if passed <> required then
    return 'not_completed';
  end if;
  insert into public.stage_progress
    (user_id, content_version_id, stage_version_id, source, outcome)
    values (actor, version_id, stage_id, 'server', 'completed_alternative')
    on conflict (user_id, content_version_id, stage_version_id) do update
      set source = 'server', outcome = 'completed_alternative'
      where stage_progress.source <> 'server'
        or stage_progress.outcome not in ('completed_learning', 'completed_alternative');
  if found then
    return 'completed_alternative';
  end if;
  if exists (select 1 from public.stage_progress p
      where p.user_id = actor and p.content_version_id = version_id
        and p.stage_version_id = stage_id and p.source = 'server'
        and p.outcome in ('completed_learning', 'completed_alternative')) then
    return 'already_completed';
  end if;
  return 'not_completed';
end
$$;
--> statement-breakpoint
revoke all on all functions in schema stage_alternative_private from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
grant usage on schema stage_alternative_private to elzero_api;
--> statement-breakpoint
grant execute on function stage_alternative_private.complete(uuid, uuid, uuid, text[])
  to elzero_api;
