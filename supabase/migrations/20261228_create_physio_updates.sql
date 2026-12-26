create table if not exists public.physio_updates (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  summary text,
  source_name text,
  category text not null default 'NEWS',
  published_at timestamptz,
  article_url text unique not null,
  source_feed_url text,
  verification_status text not null default 'AWAITING_VERIFICATION'
    check (verification_status in ('VERIFIED', 'AWAITING_VERIFICATION', 'ARCHIVED')),
  created_at timestamptz not null default now()
);

create index if not exists physio_updates_verification_status_idx
  on public.physio_updates (verification_status);
create index if not exists physio_updates_published_at_idx
  on public.physio_updates (published_at desc);

alter table public.physio_updates enable row level security;
grant select, update on public.physio_updates to authenticated;
grant select, insert, update on public.physio_updates to service_role;

drop policy if exists "portal users read verified or admins read all physio updates" on public.physio_updates;
create policy "portal users read verified or admins read all physio updates"
  on public.physio_updates for select to authenticated
  using (verification_status = 'VERIFIED' or public.is_current_user_admin());

drop policy if exists "admins update physio update verification" on public.physio_updates;
create policy "admins update physio update verification"
  on public.physio_updates for update to authenticated
  using (public.is_current_user_admin())
  with check (public.is_current_user_admin());
