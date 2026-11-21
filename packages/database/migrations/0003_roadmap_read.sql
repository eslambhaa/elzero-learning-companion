-- Authenticated learners may read only the published stage summary columns.
grant select (id, key) on public.tracks to authenticated;
--> statement-breakpoint
grant select (id, track_id, label, status) on public.content_versions to authenticated;
--> statement-breakpoint
grant select (content_version_id, stage_key, position, title_ar, title_en) on public.stage_versions to authenticated;
--> statement-breakpoint
create policy tracks_published_read on public.tracks for select to authenticated
  using (exists (select 1 from public.content_versions v where v.track_id = tracks.id and v.status = 'published'));
--> statement-breakpoint
create policy versions_published_read on public.content_versions for select to authenticated
  using (status = 'published');
--> statement-breakpoint
create policy stages_published_read on public.stage_versions for select to authenticated
  using (exists (select 1 from public.content_versions v where v.id = content_version_id and v.status = 'published'));
