-- À exécuter une fois dans Supabase : SQL Editor → New query → coller → Run.
-- Pas de compte ni de connexion : l'accès est protégé par un code secret du foyer,
-- généré ci-dessous et affiché à la fin. Gardez-le pour vous deux.

create table if not exists public.menage_secret (id int primary key default 1 check (id = 1), code text not null);
insert into public.menage_secret (code)
  values (substr(replace(gen_random_uuid()::text, '-', ''), 1, 16))
  on conflict do nothing;

-- Vrai si la requête envoie le bon code (en-tête x-menage-code).
create or replace function public.menage_code_ok() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.menage_secret
    where code = current_setting('request.headers', true)::json ->> 'x-menage-code'
  );
$$;
-- Permet à l'application de vérifier un code saisi.
create or replace function public.menage_check() returns boolean
language sql stable security definer set search_path = public as $$ select public.menage_code_ok(); $$;
grant execute on function public.menage_check() to anon, authenticated;

create table if not exists public.menage_tasks (
  id text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
create table if not exists public.menage_people (
  id text primary key,
  data jsonb not null default '{}'
);
create table if not exists public.menage_push (
  endpoint text primary key,
  person text not null,
  subscription jsonb not null,
  created_at timestamptz not null default now()
);

alter table public.menage_secret enable row level security;
alter table public.menage_tasks enable row level security;
alter table public.menage_people enable row level security;
alter table public.menage_push enable row level security;

drop policy if exists "foyer" on public.menage_tasks;
drop policy if exists "foyer" on public.menage_people;
drop policy if exists "foyer" on public.menage_push;
create policy "foyer" on public.menage_tasks for all to anon, authenticated using (public.menage_code_ok()) with check (public.menage_code_ok());
create policy "foyer" on public.menage_people for all to anon, authenticated using (public.menage_code_ok()) with check (public.menage_code_ok());
create policy "foyer" on public.menage_push for all to anon, authenticated using (public.menage_code_ok()) with check (public.menage_code_ok());

-- Droits d'accès pour l'application (les règles « foyer » ci-dessus filtrent ensuite par code).
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.menage_tasks, public.menage_people, public.menage_push to anon, authenticated;

-- Votre code secret du foyer :
select code as "Code du foyer (à garder)" from public.menage_secret;
