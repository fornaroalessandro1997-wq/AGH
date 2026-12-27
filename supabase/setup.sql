-- Da eseguire una volta in Supabase (SQL Editor), DOPO aver creato i due utenti in Authentication > Users.
-- Si puo' rieseguire senza perdere dati.
begin;

do $$ declare n int; begin
  select count(*) into n from auth.users;
  if n = 0 then raise exception 'Prima crea i due utenti in Authentication > Users, poi riesegui.'; end if;
  if n > 2 then raise exception 'Ci sono % utenti: devono essere al massimo 2. Elimina quelli che non riconosci e riesegui.', n; end if;
end $$;

-- Le uniche persone che possono entrare: gli utenti presenti adesso.
create table if not exists public.membri (user_id uuid primary key references auth.users(id) on delete cascade);
insert into public.membri select id from auth.users on conflict do nothing;

create or replace function public.e_membro() returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.membri where user_id = (select auth.uid())) $$;
revoke all on function public.e_membro() from public, anon;
grant execute on function public.e_membro() to authenticated, service_role;

-- Tutti i dati dell'app.
create table if not exists public.docs (
  coll text not null check (coll in ('settings','bins','giri','bills','events','floors','rooms','things','shop','care')),
  id text not null check (id ~ '^[A-Za-z0-9_-]{1,120}$'),
  data jsonb not null check (jsonb_typeof(data) = 'object' and pg_column_size(data) < 60000),
  primary key (coll, id)
);

-- Notifiche: telefoni registrati, chiavi, giorni gia' avvisati.
create table if not exists public.push_subs (
  endpoint text primary key check (endpoint ~ '^https://' and length(endpoint) < 2000),
  user_id uuid not null references auth.users(id) on delete cascade,
  dati jsonb not null
);
create table if not exists public.push_pubblica (uno int primary key default 1 check (uno = 1), chiave text not null);
create table if not exists public.push_segreta (uno int primary key default 1 check (uno = 1), chiave text not null);
create table if not exists public.avvisi (giorno date primary key);

alter table public.membri enable row level security;
alter table public.docs enable row level security;
alter table public.push_subs enable row level security;
alter table public.push_pubblica enable row level security;
alter table public.push_segreta enable row level security;
alter table public.avvisi enable row level security;

revoke all on public.membri, public.docs, public.push_subs, public.push_pubblica, public.push_segreta, public.avvisi from anon, authenticated;
grant select, insert, update, delete on public.docs to authenticated;
grant select, delete on public.push_subs to authenticated;
grant select on public.push_pubblica to authenticated;
grant all on public.membri, public.docs, public.push_subs, public.push_pubblica, public.push_segreta, public.avvisi to service_role;

drop policy if exists "membri: tutto" on public.docs;
create policy "membri: tutto" on public.docs for all to authenticated
  using ((select public.e_membro())) with check ((select public.e_membro()));
drop policy if exists "propri telefoni: vedi" on public.push_subs;
create policy "propri telefoni: vedi" on public.push_subs for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "propri telefoni: togli" on public.push_subs;
create policy "propri telefoni: togli" on public.push_subs for delete to authenticated using (user_id = (select auth.uid()));
drop policy if exists "membri: chiave pubblica" on public.push_pubblica;
create policy "membri: chiave pubblica" on public.push_pubblica for select to authenticated using ((select public.e_membro()));

-- Registra il telefono di chi ha fatto l'accesso (anche se prima era dell'altra persona).
create or replace function public.registra_push(p_endpoint text, p_dati jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.e_membro() then raise exception 'non autorizzato' using errcode = '42501'; end if;
  insert into public.push_subs (endpoint, user_id, dati) values (p_endpoint, auth.uid(), p_dati)
  on conflict (endpoint) do update set user_id = excluded.user_id, dati = excluded.dati;
end $$;
revoke all on function public.registra_push(text, jsonb) from public, anon;
grant execute on function public.registra_push(text, jsonb) to authenticated;

-- Aggiornamenti in tempo reale tra i due telefoni.
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'docs') then
    alter publication supabase_realtime add table public.docs;
  end if;
end $$;

-- Foto e PDF delle bollette: archivio privato, 32 MB a file.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('bollette', 'bollette', false, 33554432, array['image/jpeg','application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists "membri: vedi bollette" on storage.objects;
create policy "membri: vedi bollette" on storage.objects for select to authenticated using (bucket_id = 'bollette' and (select public.e_membro()));
drop policy if exists "membri: carica bollette" on storage.objects;
create policy "membri: carica bollette" on storage.objects for insert to authenticated with check (bucket_id = 'bollette' and (select public.e_membro()));
drop policy if exists "membri: togli bollette" on storage.objects;
create policy "membri: togli bollette" on storage.objects for delete to authenticated using (bucket_id = 'bollette' and (select public.e_membro()));

-- Calendario dei rifiuti, valido fino al 31 ottobre 2027. Non sovrascrive quello che avete gia' cambiato.
insert into public.docs (coll, id, data) values
  ('bins','organico','{"days":[1,4],"every":1,"anchor":""}'),
  ('bins','secco','{"days":[5],"every":1,"anchor":""}'),
  ('bins','plastica','{"days":[3],"every":2,"anchor":"2026-12-30"}'),
  ('bins','vetro','{"days":[6],"every":2,"anchor":"2027-01-02"}'),
  ('bins','carta','{"days":[2],"every":2,"anchor":"2027-01-05"}'),
  ('giri','2026-12-25','{"types":[]}'),
  ('giri','2026-12-26','{"types":["secco"]}'),
  ('giri','2027-01-01','{"types":[]}'),
  ('giri','2027-01-02','{"types":["vetro","secco"]}'),
  ('giri','2027-10-28','{"types":[]}'),
  ('giri','2027-10-29','{"types":["organico"]}'),
  ('giri','2027-10-30','{"types":["secco"]}')
on conflict do nothing;

commit;
