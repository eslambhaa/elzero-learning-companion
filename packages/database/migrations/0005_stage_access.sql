-- Progress retains the stage and content version to which the evidence applies.
create table public.stage_progress (
  user_id uuid not null references auth.users (id) on delete cascade,
  content_version_id uuid not null,
  stage_version_id uuid not null,
  source text not null check (source in ('server', 'self_report', 'external_unverified')),
  outcome text not null check (outcome in ('incomplete', 'pending', 'completed_learning', 'completed_alternative')),
  primary key (user_id, content_version_id, stage_version_id),
  foreign key (stage_version_id, content_version_id)
    references public.stage_versions (id, content_version_id) on delete restrict
);
--> statement-breakpoint
alter table public.stage_progress enable row level security;
--> statement-breakpoint
alter table public.stage_progress force row level security;
--> statement-breakpoint
-- Clear Supabase's automatic grants, including for the role that bypasses RLS.
revoke all on public.stage_progress from public, anon, authenticated, elzero_api, service_role;
--> statement-breakpoint
grant select (user_id, content_version_id, stage_version_id, source, outcome)
  on public.stage_progress to authenticated;
--> statement-breakpoint
create policy stage_progress_select_own on public.stage_progress
  for select to authenticated using (user_id = (select auth.uid()));
--> statement-breakpoint
-- A reviewed rule with zero edges is distinct from a missing or pending rule.
create table public.stage_prerequisite_rules (
  content_version_id uuid not null,
  stage_version_id uuid not null,
  review_state text not null check (review_state in ('pending', 'reviewed')),
  primary key (content_version_id, stage_version_id),
  foreign key (stage_version_id, content_version_id)
    references public.stage_versions (id, content_version_id) on delete cascade
);
--> statement-breakpoint
create table public.stage_prerequisites (
  content_version_id uuid not null,
  stage_version_id uuid not null,
  prerequisite_stage_version_id uuid not null,
  primary key (content_version_id, stage_version_id, prerequisite_stage_version_id),
  foreign key (content_version_id, stage_version_id)
    references public.stage_prerequisite_rules (content_version_id, stage_version_id) on delete cascade,
  -- Deleting a draft prerequisite must not silently empty another stage's rule.
  foreign key (prerequisite_stage_version_id, content_version_id)
    references public.stage_versions (id, content_version_id)
);
--> statement-breakpoint
create trigger stage_prerequisite_rules_guard
  before insert or update or delete on public.stage_prerequisite_rules
  for each row execute function public.content_rows_guard();
--> statement-breakpoint
create trigger stage_prerequisites_guard
  before insert or update or delete on public.stage_prerequisites
  for each row execute function public.content_rows_guard();
--> statement-breakpoint
alter table public.stage_prerequisite_rules enable row level security;
--> statement-breakpoint
alter table public.stage_prerequisite_rules force row level security;
--> statement-breakpoint
alter table public.stage_prerequisites enable row level security;
--> statement-breakpoint
alter table public.stage_prerequisites force row level security;
--> statement-breakpoint
revoke all on public.stage_prerequisite_rules, public.stage_prerequisites
  from public, anon, authenticated, elzero_api, service_role;
--> statement-breakpoint
grant select (content_version_id, stage_version_id)
  on public.stage_prerequisite_rules to authenticated;
--> statement-breakpoint
grant select (content_version_id, stage_version_id, prerequisite_stage_version_id)
  on public.stage_prerequisites to authenticated;
--> statement-breakpoint
create policy stage_prerequisite_rules_reviewed_read on public.stage_prerequisite_rules
  for select to authenticated using (
    review_state = 'reviewed' and exists (
      select 1 from public.content_versions v
      where v.id = content_version_id and v.status = 'published'
    )
  );
--> statement-breakpoint
create policy stage_prerequisites_reviewed_read on public.stage_prerequisites
  for select to authenticated using (
    exists (
      select 1 from public.stage_prerequisite_rules r
      where r.content_version_id = stage_prerequisites.content_version_id
        and r.stage_version_id = stage_prerequisites.stage_version_id
    )
  );
