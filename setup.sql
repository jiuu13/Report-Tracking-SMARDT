-- Run once in Supabase: SQL Editor > New query > paste > Run
create table if not exists public.docs (
  path text primary key,                 -- e.g. logs/<id> or config/main
  data jsonb not null default '{}',
  updated_at timestamptz default now()
);
alter table public.docs enable row level security;

-- Any signed-in team member can read and edit the shared log
create policy "team read"   on public.docs for select to authenticated using (true);
create policy "team insert" on public.docs for insert to authenticated with check (true);
create policy "team update" on public.docs for update to authenticated using (true) with check (true);
create policy "team delete" on public.docs for delete to authenticated using (true);

-- Live updates between devices
alter publication supabase_realtime add table public.docs;

-- Photo storage (public links; file names are random)
insert into storage.buckets (id, name, public) values ('evidence', 'evidence', true)
  on conflict (id) do nothing;
create policy "evidence upload" on storage.objects for insert to authenticated with check (bucket_id = 'evidence');
create policy "evidence read"   on storage.objects for select using (bucket_id = 'evidence');
