-- Private per-user preferences and daily goals. Same security model as
-- profiles: each authenticated user can read, create and update only their
-- own row; nobody can delete through the API role and anon gets no access.
-- Goals are only checked for being positive here; their upper bounds are
-- provisional and enforced by the API contract.
create table public.user_preferences (
  user_id uuid primary key references auth.users (id) on delete cascade,
  locale text null check (locale in ('ar', 'en')),
  theme text null check (theme in ('light', 'dark')),
  time_zone text null check (char_length(time_zone) between 1 and 64),
  daily_minutes_goal integer null check (daily_minutes_goal > 0),
  daily_tasks_goal integer null check (daily_tasks_goal > 0),
  onboarding_completed_at timestamptz null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
--> statement-breakpoint
alter table public.user_preferences enable row level security;
--> statement-breakpoint
alter table public.user_preferences force row level security;
--> statement-breakpoint
revoke all on public.user_preferences from public, anon, authenticated;
--> statement-breakpoint
grant select, insert, update on public.user_preferences to authenticated;
--> statement-breakpoint
create policy user_preferences_select_own on public.user_preferences
  for select to authenticated
  using (user_id = (select auth.uid()));
--> statement-breakpoint
create policy user_preferences_insert_own on public.user_preferences
  for insert to authenticated
  with check (user_id = (select auth.uid()));
--> statement-breakpoint
create policy user_preferences_update_own on public.user_preferences
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
