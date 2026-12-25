-- What the devices of one account share, one row for each part: see src/lib/sync.ts.
create table public.shared_parts (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  part text not null check (part in ('likes', 'playlists', 'artists', 'wanted', 'plays')),
  -- Goes up by one at every change: a device writes only over the version it has read.
  version bigint not null check (version > 0),
  -- JSON kept as text: the database never looks inside, and gives it back exactly as it was.
  data text not null check (octet_length(data) <= 5000000),
  updated_at timestamptz not null default now(),
  primary key (user_id, part)
);

alter table public.shared_parts enable row level security;
revoke all on public.shared_parts from anon, authenticated;
grant select, insert, update on public.shared_parts to authenticated;

create policy "own rows are read" on public.shared_parts
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "own rows are added" on public.shared_parts
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own rows are changed" on public.shared_parts
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- The site is public, the accounts are not: only the emails written here can have one. They are
-- added by hand in the database, never in this repository.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table private.allowed_emails (
  email text primary key check (email = lower(email))
);
alter table private.allowed_emails enable row level security;

create function private.only_allowed_emails() returns trigger
  language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from private.allowed_emails a where a.email = lower(new.email)) then
    raise exception 'email not allowed';
  end if;
  -- Whoever wrote the email in the list has already vouched for it.
  new.email_confirmed_at := coalesce(new.email_confirmed_at, now());
  return new;
end;
$$;
revoke all on function private.only_allowed_emails() from public, anon, authenticated;

create trigger only_allowed_emails before insert on auth.users
  for each row execute function private.only_allowed_emails();
