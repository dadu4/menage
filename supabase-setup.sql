-- À exécuter une fois dans Supabase : SQL Editor → New query → coller → Run.
-- 1) Remplacez les deux adresses ci-dessous par celles de David et Sandrine.

create table if not exists public.menage_members (email text primary key);
insert into public.menage_members (email) values
  ('adresse-de-david@exemple.ch'),
  ('adresse-de-sandrine@exemple.ch')
on conflict do nothing;

-- Vrai si la personne connectée fait partie du foyer.
create or replace function public.menage_is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.menage_members where lower(email) = lower(auth.jwt() ->> 'email'));
$$;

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

alter table public.menage_members enable row level security;
alter table public.menage_tasks enable row level security;
alter table public.menage_people enable row level security;
alter table public.menage_push enable row level security;

drop policy if exists "foyer" on public.menage_tasks;
drop policy if exists "foyer" on public.menage_people;
drop policy if exists "foyer" on public.menage_push;
create policy "foyer" on public.menage_tasks for all to authenticated using (public.menage_is_member()) with check (public.menage_is_member());
create policy "foyer" on public.menage_people for all to authenticated using (public.menage_is_member()) with check (public.menage_is_member());
create policy "foyer" on public.menage_push for all to authenticated using (public.menage_is_member()) with check (public.menage_is_member());

-- Mise à jour en direct quand l'autre personne coche une tâche.
do $$ begin
  alter publication supabase_realtime add table public.menage_tasks;
exception when duplicate_object then null; end $$;
