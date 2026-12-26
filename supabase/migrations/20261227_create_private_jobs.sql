-- Canonical schema used by scripts/scrape_private_jobs.py.
-- Additive ALTERs below also adapt the older dashboard's hospital_name/city/state schema.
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

alter table public.private_jobs add column if not exists designation text;
alter table public.private_jobs add column if not exists company text;
alter table public.private_jobs add column if not exists location text;
alter table public.private_jobs add column if not exists employment_type text;
alter table public.private_jobs add column if not exists qualification text;
alter table public.private_jobs add column if not exists salary_min numeric;
alter table public.private_jobs add column if not exists salary_max numeric;
alter table public.private_jobs add column if not exists status text default 'OPEN';
alter table public.private_jobs add column if not exists apply_url text;
alter table public.private_jobs add column if not exists source_url text;
alter table public.private_jobs add column if not exists source_platform text default 'Unknown';
alter table public.private_jobs add column if not exists verification_status text default 'AWAITING_VERIFICATION';
alter table public.private_jobs add column if not exists created_at timestamptz default now();

-- Migrate values from the earlier portal column names, if those columns exist.
do $$
declare
  legacy_column text;
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'private_jobs' and column_name = 'hospital_name'
  ) then
    execute 'update public.private_jobs set company = coalesce(company, hospital_name)';
  end if;

  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'private_jobs' and column_name = 'city'
  ) and exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'private_jobs' and column_name = 'state'
  ) then
    execute $query$
      update public.private_jobs
      set location = coalesce(location, concat_ws(', ', nullif(city, ''), nullif(state, '')))
    $query$;
  elsif exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'private_jobs' and column_name = 'state'
  ) then
    execute 'update public.private_jobs set location = coalesce(location, state)';
  end if;

  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'private_jobs' and column_name = 'source'
  ) then
    execute $query$
      update public.private_jobs
      set source_platform = coalesce(nullif(source_platform, 'Unknown'), source)
    $query$;
  end if;

  -- New inserts use company/location/salary fields. Relax legacy-only fields
  -- that older portal schemas may have marked NOT NULL.
  foreach legacy_column in array array['hospital_name', 'city', 'state', 'is_salary_verified'] loop
    if exists (
      select 1
      from information_schema.columns
      where table_schema = 'public'
        and table_name = 'private_jobs'
        and column_name = legacy_column
        and is_nullable = 'NO'
    ) then
      execute format(
        'alter table public.private_jobs alter column %I drop not null',
        legacy_column
      );
    end if;
  end loop;
end;
$$;

update public.private_jobs
set verification_status = 'AWAITING_VERIFICATION'
where verification_status is null;
update public.private_jobs set status = 'OPEN' where status is null;
update public.private_jobs set source_platform = 'Unknown' where source_platform is null;
update public.private_jobs set created_at = now() where created_at is null;

create index if not exists private_jobs_verification_status_idx
  on public.private_jobs (verification_status);
create index if not exists private_jobs_created_at_idx
  on public.private_jobs (created_at desc);
create index if not exists private_jobs_apply_url_idx
  on public.private_jobs (apply_url) where apply_url is not null;

alter table public.private_jobs enable row level security;
grant select, update on public.private_jobs to authenticated;

drop policy if exists "portal users read verified or admins read all private jobs" on public.private_jobs;
create policy "portal users read verified or admins read all private jobs"
  on public.private_jobs for select to authenticated
  using (verification_status = 'VERIFIED' or public.is_current_user_admin());

drop policy if exists "admins update private job verification" on public.private_jobs;
create policy "admins update private job verification"
  on public.private_jobs for update to authenticated
  using (public.is_current_user_admin())
  with check (public.is_current_user_admin());
