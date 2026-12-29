begin;

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create schema if not exists hr_private;
revoke all on schema hr_private from public, anon, authenticated;

create table if not exists public.hr_admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table public.hr_admins enable row level security;
revoke all on public.hr_admins from public, anon, authenticated;
grant select on public.hr_admins to authenticated;
drop policy if exists own_admin_membership on public.hr_admins;
create policy own_admin_membership on public.hr_admins for select to authenticated using (user_id = (select auth.uid()));

create table if not exists public.hr_employees (
  id uuid primary key default gen_random_uuid(),
  employee_code text not null unique check (length(trim(employee_code)) between 1 and 50),
  first_name text not null check (length(trim(first_name)) between 1 and 150),
  last_name text not null check (length(trim(last_name)) between 1 and 150),
  nickname text not null default '',
  birth_date date,
  department text not null check (length(trim(department)) between 1 and 150),
  position text not null default '',
  start_date date,
  phone text not null default '',
  email text not null default '',
  status text not null default 'active' check(status in ('active','inactive')),
  photo_data text not null default '' check (photo_data = '' or (photo_data like 'data:image/jpeg;base64,%' and length(photo_data) <= 400000)),
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.hr_leaves (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.hr_employees(id) on delete restrict,
  leave_year integer not null check(leave_year between 2027 and 2057),
  leave_type text not null check(leave_type in ('sick','vacation','personal','other')),
  other_type text not null default '',
  start_date date not null,
  end_date date not null,
  days numeric(7,2) not null check(days >= 0.5 and mod(days,0.5)=0),
  reason text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check(end_date >= start_date and days <= (end_date-start_date+1)),
  check(extract(year from start_date)=leave_year and extract(year from end_date)=leave_year),
  check(leave_type <> 'other' or length(trim(other_type)) > 0)
);
create index if not exists hr_leaves_employee_year on public.hr_leaves(employee_id,leave_year);
create index if not exists hr_leaves_year_date on public.hr_leaves(leave_year,start_date desc);
create table if not exists public.hr_leave_rules (
  leave_year integer primary key check(leave_year between 2027 and 2057),
  sick_limit numeric(6,2) not null default 30 check(sick_limit >= 0),
  vacation_limit numeric(6,2) not null default 7 check(vacation_limit >= 0),
  personal_limit numeric(6,2) check(personal_limit >= 0)
);
insert into public.hr_leave_rules(leave_year) values(2027) on conflict do nothing;

create or replace function hr_private.is_admin()
returns boolean language sql stable security definer set search_path = ''
as $$ select exists(select 1 from public.hr_admins where user_id = (select auth.uid())) $$;
revoke all on function hr_private.is_admin() from public, anon, authenticated;

alter table public.hr_employees enable row level security;
alter table public.hr_leaves enable row level security;
alter table public.hr_leave_rules enable row level security;
revoke all on public.hr_employees,public.hr_leaves,public.hr_leave_rules from public,anon,authenticated;
grant select,insert,update,delete on public.hr_employees,public.hr_leaves,public.hr_leave_rules to authenticated;

do $$
declare t text;
begin
  foreach t in array array['hr_employees','hr_leaves','hr_leave_rules'] loop
    execute format('drop policy if exists hr_admin_select on public.%I',t);
    execute format('drop policy if exists hr_admin_insert on public.%I',t);
    execute format('drop policy if exists hr_admin_update on public.%I',t);
    execute format('drop policy if exists hr_admin_delete on public.%I',t);
    execute format('create policy hr_admin_select on public.%I for select to authenticated using (exists(select 1 from public.hr_admins where user_id = (select auth.uid())))',t);
    execute format('create policy hr_admin_insert on public.%I for insert to authenticated with check (exists(select 1 from public.hr_admins where user_id = (select auth.uid())))',t);
    execute format('create policy hr_admin_update on public.%I for update to authenticated using (exists(select 1 from public.hr_admins where user_id = (select auth.uid()))) with check (exists(select 1 from public.hr_admins where user_id = (select auth.uid())))',t);
    execute format('create policy hr_admin_delete on public.%I for delete to authenticated using (exists(select 1 from public.hr_admins where user_id = (select auth.uid())))',t);
  end loop;
end $$;

create table if not exists hr_private.employee_credentials (
  employee_id uuid primary key references public.hr_employees(id) on delete cascade,
  activation_hash text,
  password_hash text,
  issued_at timestamptz not null default now(),
  activated_at timestamptz
);
create table if not exists hr_private.portal_attempts (
  name_key text primary key,
  window_start timestamptz not null,
  attempts integer not null check(attempts > 0)
);
alter table hr_private.employee_credentials enable row level security;
alter table hr_private.portal_attempts enable row level security;
revoke all on all tables in schema hr_private from public,anon,authenticated;

create or replace function hr_private.normal_name(p_name text)
returns text language sql immutable strict set search_path = ''
as $$ select lower(regexp_replace(btrim(p_name), '[[:space:]]+', ' ', 'g')) $$;
revoke all on function hr_private.normal_name(text) from public,anon,authenticated;

create or replace function hr_private.take_attempt(k text)
returns boolean language plpgsql set search_path = ''
as $$
declare n integer;
begin
  delete from hr_private.portal_attempts where window_start < now() - interval '1 day';
  insert into hr_private.portal_attempts as a(name_key,window_start,attempts) values(k,now(),1)
  on conflict(name_key) do update
  set attempts = case when a.window_start < now()-interval '15 minutes' then 1 else a.attempts+1 end,
      window_start = case when a.window_start < now()-interval '15 minutes' then now() else a.window_start end
  returning attempts into n;
  return n <= 8;
end $$;
revoke all on function hr_private.take_attempt(text) from public,anon,authenticated;

create or replace function hr_private.portal_data(p_employee_id uuid)
returns jsonb language sql stable set search_path = ''
as $$
  select jsonb_build_object(
    'ok',true,
    'employee', to_jsonb(e),
    'leaves', coalesce((select jsonb_agg(to_jsonb(l) order by l.start_date desc,l.id) from public.hr_leaves l where l.employee_id=e.id),'[]'::jsonb),
    'rules', coalesce((select jsonb_agg(to_jsonb(r) order by r.leave_year) from public.hr_leave_rules r),'[]'::jsonb)
  )
  from public.hr_employees e where e.id=p_employee_id
$$;
revoke all on function hr_private.portal_data(uuid) from public,anon,authenticated;

create or replace function public.hr_admin_issue_activation(p_employee_id uuid)
returns text language plpgsql security definer set search_path = ''
as $$
declare code text;
begin
  if not hr_private.is_admin() then raise exception 'not authorized' using errcode='42501'; end if;
  if not exists(select 1 from public.hr_employees where id=p_employee_id) then raise exception 'employee not found'; end if;
  code := upper(encode(extensions.gen_random_bytes(6),'hex'));
  insert into hr_private.employee_credentials(employee_id,activation_hash,password_hash,issued_at,activated_at)
  values(p_employee_id,extensions.crypt(code,extensions.gen_salt('bf',10)),null,now(),null)
  on conflict(employee_id) do update set activation_hash=excluded.activation_hash,password_hash=null,issued_at=now(),activated_at=null;
  return code;
end $$;
revoke all on function public.hr_admin_issue_activation(uuid) from public,anon,authenticated;
grant execute on function public.hr_admin_issue_activation(uuid) to authenticated;

create or replace function public.hr_admin_access_status()
returns table(employee_id uuid,access_status text)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not hr_private.is_admin() then raise exception 'not authorized' using errcode='42501'; end if;
  return query select e.id,case when c.password_hash is not null then 'active' when c.activation_hash is not null then 'invited' else 'not-issued' end
  from public.hr_employees e left join hr_private.employee_credentials c on c.employee_id=e.id;
end $$;
revoke all on function public.hr_admin_access_status() from public,anon,authenticated;
grant execute on function public.hr_admin_access_status() to authenticated;

create or replace function public.hr_employee_activate(p_name text,p_activation_code text,p_password text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare k text; v_id uuid; matches uuid[]; code text;
begin
  if p_name is null or p_password is null or p_activation_code is null or length(p_name)>310 or length(btrim(p_name))<1
    or length(p_password)<6 or octet_length(p_password)>72 or p_password ~ '[[:cntrl:]]'
    or length(btrim(p_activation_code))<>12 then return jsonb_build_object('ok',false,'error','invalid'); end if;
  k := hr_private.normal_name(p_name);
  if not hr_private.take_attempt(k) then return jsonb_build_object('ok',false,'error','limited'); end if;
  code := upper(btrim(p_activation_code));
  select array_agg(e.id) into matches from public.hr_employees e join hr_private.employee_credentials c on c.employee_id=e.id
  where e.status='active' and (hr_private.normal_name(e.first_name)=k or hr_private.normal_name(e.first_name||' '||e.last_name)=k)
    and c.password_hash is null and c.activation_hash is not null
    and extensions.crypt(code,c.activation_hash)=c.activation_hash;
  if coalesce(cardinality(matches),0)<>1 then return jsonb_build_object('ok',false,'error','invalid'); end if;
  v_id := matches[1];
  update hr_private.employee_credentials set password_hash=extensions.crypt(p_password,extensions.gen_salt('bf',10)),
    activation_hash=null,activated_at=now()
    where employee_id=v_id and password_hash is null and activation_hash is not null
    and extensions.crypt(code,activation_hash)=activation_hash;
  if not found then return jsonb_build_object('ok',false,'error','invalid'); end if;
  return hr_private.portal_data(v_id);
end $$;
revoke all on function public.hr_employee_activate(text,text,text) from public,anon,authenticated;
grant execute on function public.hr_employee_activate(text,text,text) to anon,authenticated;

create or replace function public.hr_employee_login(p_name text,p_password text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare k text; matches uuid[];
begin
  if p_name is null or p_password is null or length(p_name)>310 or length(btrim(p_name))<1
    or length(p_password)<6 or octet_length(p_password)>72 or p_password ~ '[[:cntrl:]]'
    then return jsonb_build_object('ok',false,'error','invalid'); end if;
  k := hr_private.normal_name(p_name);
  if not hr_private.take_attempt(k) then return jsonb_build_object('ok',false,'error','limited'); end if;
  select array_agg(e.id) into matches from public.hr_employees e join hr_private.employee_credentials c on c.employee_id=e.id
  where e.status='active' and (hr_private.normal_name(e.first_name)=k or hr_private.normal_name(e.first_name||' '||e.last_name)=k)
    and c.password_hash is not null and extensions.crypt(p_password,c.password_hash)=c.password_hash;
  if coalesce(cardinality(matches),0)<>1 then return jsonb_build_object('ok',false,'error','invalid'); end if;
  return hr_private.portal_data(matches[1]);
end $$;
revoke all on function public.hr_employee_login(text,text) from public,anon,authenticated;
grant execute on function public.hr_employee_login(text,text) to anon,authenticated;

commit;

-- หลังจากสร้างบัญชีแอดมินใน Authentication > Users แล้ว ให้รันคำสั่งนี้แยกอีกครั้ง
-- insert into public.hr_admins(user_id)
-- select id from auth.users where lower(email)=lower('YOUR-ADMIN-EMAIL')
-- on conflict do nothing;
