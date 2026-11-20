-- Profiles keyed to the Supabase auth user. Each authenticated user can read,
-- create and update only their own row; anon gets no access.
create table public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
--> statement-breakpoint
alter table public.profiles enable row level security;
--> statement-breakpoint
alter table public.profiles force row level security;
--> statement-breakpoint
revoke all on public.profiles from public, anon, authenticated;
--> statement-breakpoint
grant select, insert, update on public.profiles to authenticated;
--> statement-breakpoint
create policy profiles_select_own on public.profiles
  for select to authenticated
  using (user_id = (select auth.uid()));
--> statement-breakpoint
create policy profiles_insert_own on public.profiles
  for insert to authenticated
  with check (user_id = (select auth.uid()));
--> statement-breakpoint
create policy profiles_update_own on public.profiles
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
--> statement-breakpoint
-- The API role. NOINHERIT means it has no table privileges until it runs
-- SET ROLE authenticated, so a forgotten role switch fails closed. Its
-- credentials are set by the owner outside the repository.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'elzero_api') then
    create role elzero_api nologin noinherit nobypassrls;
  end if;
end
$$;
--> statement-breakpoint
grant authenticated to elzero_api;
