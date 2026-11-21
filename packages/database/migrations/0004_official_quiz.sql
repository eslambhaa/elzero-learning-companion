-- Source-attributed availability, scoped to an immutable content version.
create table public.official_quiz_availability (
  stage_version_id uuid not null,
  content_version_id uuid not null,
  state text not null check (state in ('available', 'absent')),
  quiz_url text,
  source_url text not null check (char_length(source_url) between 9 and 2048 and source_url ~ '^https://[^ /?#]+'),
  source_name text not null check (char_length(trim(source_name)) between 1 and 200),
  retrieved_on date not null,
  primary key (stage_version_id, content_version_id),
  foreign key (stage_version_id, content_version_id) references public.stage_versions (id, content_version_id) on delete cascade,
  check ((state = 'available' and quiz_url is not null and char_length(quiz_url) <= 2048 and quiz_url ~ '^https://[^ /?#]+') or (state = 'absent' and quiz_url is null))
);
--> statement-breakpoint
create trigger official_quiz_guard before insert or update or delete on public.official_quiz_availability for each row execute function public.content_rows_guard();
--> statement-breakpoint
alter table public.official_quiz_availability enable row level security;
--> statement-breakpoint
alter table public.official_quiz_availability force row level security;
--> statement-breakpoint
revoke all on public.official_quiz_availability from public, anon, authenticated;
--> statement-breakpoint
grant select (stage_version_id, content_version_id, state, quiz_url, source_url, source_name, retrieved_on) on public.official_quiz_availability to authenticated;
--> statement-breakpoint
create policy official_quiz_published_read on public.official_quiz_availability for select to authenticated using (exists (select 1 from public.content_versions v where v.id = content_version_id and v.status = 'published'));
--> statement-breakpoint
grant select (id) on public.stage_versions to authenticated;
