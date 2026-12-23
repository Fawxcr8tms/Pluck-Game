-- STYX: balances, payments and grabs.
-- Paste this whole file into Supabase > SQL Editor and press Run. Running it again is safe.

create table if not exists public.wallets (
  id         text primary key,                 -- hash of the wallet code; the code itself is never stored
  credits    integer not null default 0 check (credits >= 0),
  unlimited  boolean not null default false,
  free_day   date,                             -- last day (SAST) the free grab was used
  created_at timestamptz not null default now()
);

create table if not exists public.orders (
  id            uuid primary key default gen_random_uuid(),  -- PayFast's m_payment_id
  wallet_id     text not null references public.wallets(id),
  plan          text not null,
  cents         integer not null,
  credits       integer not null,
  unlimited     boolean not null,
  status        text not null default 'pending' check (status in ('pending', 'paid')),
  pf_payment_id text unique,
  network       text,
  created_at    timestamptz not null default now(),
  paid_at       timestamptz
);
create index if not exists orders_network on public.orders (network, created_at);

create table if not exists public.grabs (
  wallet_id  text not null references public.wallets(id),
  sticker_id uuid not null,
  paid_with  text not null check (paid_with in ('free', 'credit', 'unlimited')),
  network    text,
  created_at timestamptz not null default now(),
  primary key (wallet_id, sticker_id)          -- the same sticker is never charged twice
);
create index if not exists grabs_wallet_time on public.grabs (wallet_id, created_at);
create index if not exists grabs_network_free on public.grabs (network, created_at) where paid_with = 'free';

-- Nobody but the server gets in: security on, no policies.
alter table public.wallets enable row level security;
alter table public.orders  enable row level security;
alter table public.grabs   enable row level security;
revoke all on public.wallets, public.orders, public.grabs from anon, authenticated;
grant select, insert, update, delete on public.wallets, public.orders, public.grabs to service_role;

create or replace function public.styx_today() returns date
language sql stable set search_path = '' as $$ select (now() at time zone 'Africa/Johannesburg')::date $$;

create or replace function public.styx_me(p_wallet text, p_order uuid default null) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'known',     w.id is not null,
    'credits',   coalesce(w.credits, 0),
    'unlimited', coalesce(w.unlimited, false),
    'free',      case when w.free_day >= public.styx_today() then 0 else 1 end,
    'resets_at', (public.styx_today() + 1)::timestamp at time zone 'Africa/Johannesburg',
    'order',     (select o.status from public.orders o where o.id = p_order and o.wallet_id = w.id)
  )
  from (select 1) one left join public.wallets w on w.id = p_wallet
$$;

-- Pays for a batch of stickers: all of them or none. Free grab first, then credits.
create or replace function public.styx_grab(p_wallet text, p_stickers uuid[], p_network text, p_hourly int, p_daily int, p_network_free int) returns jsonb
language plpgsql set search_path = '' as $$
declare w public.wallets; fresh uuid[]; need int; free int := 0;
begin
  -- A brand new visitor asking for more than the free grab: say no without leaving a row behind.
  if not exists (select 1 from public.wallets where id = p_wallet) and (select count(distinct s) from unnest(p_stickers) s) > 1 then
    return public.styx_me(p_wallet) || '{"ok": false, "reason": "balance"}';
  end if;
  insert into public.wallets (id) values (p_wallet) on conflict do nothing;
  select * into w from public.wallets where id = p_wallet for update;  -- one grab at a time per wallet

  fresh := array(select distinct s from unnest(p_stickers) s where not exists (select 1 from public.grabs g where g.wallet_id = p_wallet and g.sticker_id = s));
  need := cardinality(fresh);
  if need > 0 then
    if need + (select count(*) from public.grabs where wallet_id = p_wallet and created_at > now() - interval '1 hour') > p_hourly
    or need + (select count(*) from public.grabs where wallet_id = p_wallet and created_at > now() - interval '1 day') > p_daily then
      return public.styx_me(p_wallet) || '{"ok": false, "reason": "slow_down"}';
    end if;
    if not w.unlimited then
      if w.free_day is null or w.free_day < public.styx_today() then free := 1; end if;
      if need > free + w.credits then
        return public.styx_me(p_wallet) || '{"ok": false, "reason": "balance"}';
      end if;
      if free = 1 and p_network_free <= (select count(*) from public.grabs where network = p_network and paid_with = 'free' and created_at > now() - interval '1 day') then
        free := 0;
        if need > w.credits then return public.styx_me(p_wallet) || '{"ok": false, "reason": "slow_down"}'; end if;
      end if;
      update public.wallets set credits = credits - (need - free), free_day = case when free = 1 then public.styx_today() else free_day end where id = p_wallet;
    end if;
    insert into public.grabs (wallet_id, sticker_id, paid_with, network)
      select p_wallet, s, case when w.unlimited then 'unlimited' when n <= free then 'free' else 'credit' end, p_network
      from unnest(fresh) with ordinality as t(s, n);
  end if;
  return public.styx_me(p_wallet) || '{"ok": true}';
end $$;

create or replace function public.styx_order(p_wallet text, p_plan text, p_cents int, p_credits int, p_unlimited boolean, p_network text, p_hourly int) returns jsonb
language plpgsql set search_path = '' as $$
declare new_id uuid;
begin
  if (select count(*) from public.orders where network = p_network and created_at > now() - interval '1 hour') >= p_hourly then
    return '{"ok": false, "reason": "slow_down"}';
  end if;
  if exists (select 1 from public.wallets where id = p_wallet and unlimited) then
    return '{"ok": false, "reason": "already_unlimited"}';
  end if;
  insert into public.wallets (id) values (p_wallet) on conflict do nothing;
  insert into public.orders (wallet_id, plan, cents, credits, unlimited, network) values (p_wallet, p_plan, p_cents, p_credits, p_unlimited, p_network) returning id into new_id;
  return jsonb_build_object('ok', true, 'order', new_id);
end $$;

-- Called once PayFast's notification has been verified. Safe to repeat: PayFast resends until it hears back.
create or replace function public.styx_paid(p_order uuid, p_pf_payment text, p_cents int) returns jsonb
language plpgsql set search_path = '' as $$
declare o public.orders;
begin
  select * into o from public.orders where id = p_order for update;
  if not found then return '"unknown_order"'; end if;
  if o.status = 'paid' then return case when o.pf_payment_id = p_pf_payment then '"already_paid"' else '"paid_twice"' end; end if;
  if p_cents is distinct from o.cents then return '"wrong_amount"'; end if;
  update public.orders set status = 'paid', pf_payment_id = p_pf_payment, paid_at = now() where id = o.id;
  update public.wallets set credits = credits + o.credits, unlimited = unlimited or o.unlimited where id = o.wallet_id;
  return '"paid"';
end $$;

-- Someone typed their wallet code on another device. Whatever that device had earned comes along.
create or replace function public.styx_restore(p_from text, p_to text) returns jsonb
language plpgsql set search_path = '' as $$
declare f public.wallets;
begin
  perform 1 from public.wallets where id in (p_from, p_to) order by id for update;
  if not exists (select 1 from public.wallets where id = p_to) then return '{"ok": false}'; end if;
  if p_from is distinct from p_to then
    select * into f from public.wallets where id = p_from;
    if found then
      update public.wallets set credits = credits + f.credits, unlimited = unlimited or f.unlimited, free_day = greatest(free_day, f.free_day) where id = p_to;
      update public.orders set wallet_id = p_to where wallet_id = p_from; -- a payment still on its way lands in the right place
      update public.wallets set credits = 0, unlimited = false where id = p_from;
    end if;
  end if;
  return public.styx_me(p_to) || '{"ok": true}';
end $$;

create or replace function public.styx_tidy() returns jsonb
language plpgsql set search_path = '' as $$
begin
  delete from public.grabs where created_at < now() - interval '60 days';
  delete from public.orders where status = 'pending' and created_at < now() - interval '30 days';
  return '{"ok": true}';
end $$;

-- Postgres lets everyone call new functions by default. Not these.
revoke execute on function
  public.styx_today(), public.styx_me(text, uuid), public.styx_grab(text, uuid[], text, int, int, int),
  public.styx_order(text, text, int, int, boolean, text, int), public.styx_paid(uuid, text, int),
  public.styx_restore(text, text), public.styx_tidy()
from public, anon, authenticated;
grant execute on function
  public.styx_today(), public.styx_me(text, uuid), public.styx_grab(text, uuid[], text, int, int, int),
  public.styx_order(text, text, int, int, boolean, text, int), public.styx_paid(uuid, text, int),
  public.styx_restore(text, text), public.styx_tidy()
to service_role;
