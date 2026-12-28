create extension if not exists btree_gist;

create table if not exists public.bookings (
  id uuid primary key default gen_random_uuid(),
  idempotency_key uuid not null unique,
  first_name text not null check (char_length(first_name) between 2 and 60),
  last_name text not null check (char_length(last_name) between 2 and 60),
  phone text not null check (char_length(phone) between 6 and 30),
  email text,
  service_id text not null,
  service_name text not null,
  price_cents integer not null check (price_cents >= 0),
  duration_minutes integer not null check (duration_minutes > 0),
  start_at timestamptz not null,
  end_at timestamptz not null check (end_at > start_at),
  google_event_id text unique,
  status text not null default 'pending_sync'
    check (status in ('pending_sync', 'confirmed', 'sync_failed', 'cancelled')),
  sync_error text,
  sync_attempts integer not null default 0 check (sync_attempts >= 0),
  created_at timestamptz not null default now(),
  constraint bookings_no_overlapping_reservations
    exclude using gist (tstzrange(start_at, end_at, '[)') with &&)
    where (status in ('pending_sync', 'confirmed', 'sync_failed'))
);

create index if not exists bookings_start_at_idx on public.bookings (start_at);
create index if not exists bookings_status_created_at_idx on public.bookings (status, created_at);

alter table public.bookings enable row level security;
revoke all on public.bookings from anon, authenticated;
grant all on public.bookings to service_role;

create table if not exists public.booking_rate_limits (
  key_hash text not null,
  window_start timestamptz not null,
  request_count integer not null default 0 check (request_count >= 0),
  primary key (key_hash, window_start)
);

alter table public.booking_rate_limits enable row level security;
revoke all on public.booking_rate_limits from anon, authenticated;
grant all on public.booking_rate_limits to service_role;

create or replace function public.check_booking_rate_limit(p_key_hash text)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_window_start timestamptz := to_timestamp(floor(extract(epoch from now()) / 600) * 600);
  v_count integer;
begin
  if p_key_hash is null or p_key_hash !~ '^[a-f0-9]{64}$' then
    return false;
  end if;

  delete from public.booking_rate_limits
  where window_start < now() - interval '1 day';

  insert into public.booking_rate_limits (key_hash, window_start, request_count)
  values (p_key_hash, v_window_start, 1)
  on conflict (key_hash, window_start)
  do update set request_count = public.booking_rate_limits.request_count + 1
  returning request_count into v_count;

  return v_count <= 5;
end;
$$;

revoke all on function public.check_booking_rate_limit(text) from public, anon, authenticated;
grant execute on function public.check_booking_rate_limit(text) to service_role;
