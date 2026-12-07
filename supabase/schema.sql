-- Tête libre · base partagée (à coller dans Supabase > SQL Editor > New query > Run)

-- 1. Les éléments de l'app (documents, mails, rendez-vous, artisans, réglages)
create table if not exists public.items (
  id text primary key,
  kind text not null,
  data jsonb not null,
  deleted boolean not null default false,
  updated_at timestamptz not null default now()
);
create index if not exists items_updated_at on public.items (updated_at);

create or replace function public.items_touch() returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;
drop trigger if exists items_touch on public.items;
create trigger items_touch before insert or update on public.items
for each row execute function public.items_touch();

-- Seules les personnes connectées (les comptes que tu crées à la main) peuvent lire et écrire.
alter table public.items enable row level security;
drop policy if exists "foyer lit et écrit" on public.items;
create policy "foyer lit et écrit" on public.items
for all to authenticated using (true) with check (true);

-- 2. Les fichiers (PDF, photos, mails)
insert into storage.buckets (id, name, public) values ('docs', 'docs', false)
on conflict (id) do nothing;
drop policy if exists "foyer fichiers" on storage.objects;
create policy "foyer fichiers" on storage.objects
for all to authenticated using (bucket_id = 'docs') with check (bucket_id = 'docs');
