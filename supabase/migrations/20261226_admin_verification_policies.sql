-- Admin-only verification access. Apply this migration in Supabase before using
-- the admin queue. Normal authenticated users can still read verified listings.

create table if not exists public.private_jobs (
  id uuid primary key default gen_random_uuid(),
  designation text not null,
  company text,
  location text,
  employment_type text,
  qualification text,
  salary_min numeric,
  salary_max numeric,
  status text not null default 'OPEN',
  apply_url text,
  source_url text,
  source_platform text not null default 'Unknown',
  verification_status text not null default 'AWAITING_VERIFICATION'
    check (verification_status in ('VERIFIED', 'AWAITING_VERIFICATION', 'ARCHIVED')),
  created_at timestamptz not null default now()
);

create or replace function public.is_current_user_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = (select auth.uid())
      and role = 'admin'
  );
$$;

revoke all on function public.is_current_user_admin() from public;
grant execute on function public.is_current_user_admin() to authenticated;

alter table public.govt_jobs enable row level security;
alter table public.private_jobs enable row level security;
alter table public.mpt_colleges enable row level security;

grant select, update on public.govt_jobs to authenticated;
grant select, update on public.private_jobs to authenticated;
grant select, update on public.mpt_colleges to authenticated;

-- Verified records are visible to signed-in portal users; admins can also
-- see all records awaiting verification and update their status.
drop policy if exists "portal users read verified or admins read all govt jobs" on public.govt_jobs;
create policy "portal users read verified or admins read all govt jobs"
  on public.govt_jobs for select to authenticated
  using (verification_status = 'VERIFIED' or public.is_current_user_admin());

drop policy if exists "admins update govt job verification" on public.govt_jobs;
create policy "admins update govt job verification"
  on public.govt_jobs for update to authenticated
  using (public.is_current_user_admin())
  with check (public.is_current_user_admin());

drop policy if exists "portal users read verified or admins read all private jobs" on public.private_jobs;
create policy "portal users read verified or admins read all private jobs"
  on public.private_jobs for select to authenticated
  using (verification_status = 'VERIFIED' or public.is_current_user_admin());

drop policy if exists "admins update private job verification" on public.private_jobs;
create policy "admins update private job verification"
  on public.private_jobs for update to authenticated
  using (public.is_current_user_admin())
  with check (public.is_current_user_admin());

drop policy if exists "portal users read verified or admins read all mpt colleges" on public.mpt_colleges;
create policy "portal users read verified or admins read all mpt colleges"
  on public.mpt_colleges for select to authenticated
  using (verification_status = 'VERIFIED' or public.is_current_user_admin());

drop policy if exists "admins update mpt college verification" on public.mpt_colleges;
create policy "admins update mpt college verification"
  on public.mpt_colleges for update to authenticated
  using (public.is_current_user_admin())
  with check (public.is_current_user_admin());
