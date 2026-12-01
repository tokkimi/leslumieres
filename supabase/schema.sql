-- Les Lumières · caisse, commande à table, écrans
-- À exécuter une fois dans Supabase (SQL Editor). Puis définir dans Vercel :
--   VITE_SUPABASE_URL = https://<projet>.supabase.co
--   VITE_SUPABASE_KEY = <clé publique "anon" / publishable>
do $$
declare t text;
begin
  foreach t in array array['ll_orders','ll_screens','ll_playlists','ll_media','ll_settings'] loop
    execute format('create table if not exists public.%I (id text primary key, data jsonb not null, updated_at timestamptz not null default now())', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "ll_all" on public.%I', t);
    execute format('create policy "ll_all" on public.%I for all to anon, authenticated using (true) with check (true)', t);
    begin execute format('alter publication supabase_realtime add table public.%I', t); exception when duplicate_object then null; end;
  end loop;
end $$;

create index if not exists ll_orders_day on public.ll_orders ((data->>'day'));

-- stockage des photos / vidéos des écrans
insert into storage.buckets (id, name, public, file_size_limit)
values ('ll-media', 'll-media', true, 524288000)
on conflict (id) do update set public = true;
drop policy if exists "ll_media_read" on storage.objects;
drop policy if exists "ll_media_write" on storage.objects;
drop policy if exists "ll_media_delete" on storage.objects;
create policy "ll_media_read" on storage.objects for select to anon, authenticated using (bucket_id = 'll-media');
create policy "ll_media_write" on storage.objects for insert to anon, authenticated with check (bucket_id = 'll-media');
create policy "ll_media_delete" on storage.objects for delete to anon, authenticated using (bucket_id = 'll-media');
