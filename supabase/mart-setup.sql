-- SwiftCart | Supabase | fresh installation in the dedicated mart schema

-- Run once as the database owner. No sample data, passwords or users are included.

begin;

select pg_advisory_xact_lock(hashtextextended('swiftcart:migrations',0));

-- 004_mart.sql
-- Apply once with the database owner. Keep this schema out of the Data API's exposed schemas.


-- Roles are cluster-wide, even when different databases have separate application schemas.
do $$
begin
  if not exists (select from pg_roles where rolname = 'mart_api') then
    create role mart_api nologin noinherit nobypassrls;
  elsif exists (select from pg_roles where rolname = 'mart_api'
      and (rolcanlogin or rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication)) then
    raise exception 'Existing mart_api has unsafe privileges';
  end if;
  if exists (select from pg_auth_members where member = 'mart_api'::regrole) then
    raise exception 'mart_api must not belong to another role';
  end if;
end $$;
grant mart_api to current_user;

-- Target the existing, dedicated schema. Never alter unrelated objects or grants.
create schema if not exists mart;
do $$
begin
  if exists (select from pg_class where relnamespace='mart'::regnamespace)
    or exists (select from pg_proc where pronamespace='mart'::regnamespace)
    or exists (select from pg_type where typnamespace='mart'::regnamespace)
  then
    raise exception 'Schema mart is not empty. Inspect it before installing SwiftCart.';
  end if;
end $$;
revoke all on schema mart from public;
grant usage on schema mart to mart_api;
set local search_path = pg_catalog, mart;

-- Keep PostGIS in its existing schema. A fresh Supabase project uses extensions.
do $$
begin
  if not exists (select from pg_extension where extname = 'postgis') then
    create schema if not exists extensions;
    create extension postgis with schema extensions;
  end if;
end $$;

create table mart.areas (
  name text primary key check (length(btrim(name)) between 1 and 80)
);

create table mart.profiles (
  id uuid primary key references auth.users(id),
  email text not null unique check (email = lower(btrim(email)) and length(email) between 3 and 320),
  role text not null default 'shopper',
  area text references areas(name),
  code text,
  disabled boolean not null default false,
  check (
    (role in ('shopper','super_admin') and area is null and code is null) or
    (role = 'admin' and area is not null and code is null) or
    (role in ('catalogue','exit') and area is null and code is not null)
  )
);
create index profiles_area on profiles(area) where area is not null;
create index profiles_branch on profiles(code) where code is not null;

create table mart.portal_sessions (
  digest text primary key check (digest <> ''),
  user_id uuid not null references profiles(id) on delete cascade,
  role text not null check (role in ('shopper','admin','super_admin','catalogue','exit')),
  expires_at timestamptz not null
);
create index portal_sessions_user on portal_sessions(user_id);
create index portal_sessions_expiry on portal_sessions(expires_at);

create table mart.login_limits (
  key text primary key,
  attempts integer not null check (attempts >= 0),
  resets_at timestamptz not null
);
create index login_limits_expiry on login_limits(resets_at);

create table mart.marts (
  code text primary key check (code ~ '^[A-Z0-9_-]{1,32}$'),
  name text not null check (length(btrim(name)) between 1 and 80),
  address text not null check (length(btrim(address)) between 1 and 200),
  area text not null references areas(name),
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  radius integer not null check (radius between 1 and 1000),
  status text not null default 'pending' check (status in ('pending','active','suspended','rejected')),
  proposed_by uuid references profiles(id)
);
alter table mart.profiles add foreign key (code) references marts(code);
create index marts_proposer on marts(proposed_by);
create index marts_area_status on marts(area,status);

-- Qualifying both functions and the type avoids adding public to the migration search path.
do $$
declare
  ext name;
begin
  select n.nspname into strict ext from pg_extension e
    join pg_namespace n on n.oid = e.extnamespace where e.extname = 'postgis';
  if ext not in ('public','extensions') then
    raise exception 'Unsupported PostGIS schema %', ext;
  end if;
  if ext = 'extensions' then
    grant usage on schema extensions to mart_api;
  end if;
  execute format('alter table mart.marts
    add location %1$I.geography(point,4326) generated always as
    (%1$I.st_setsrid(%1$I.st_makepoint(longitude,latitude),4326)::%1$I.geography) stored', ext);
end $$;
create index marts_nearby on marts using gist (location) where status = 'active';

-- A pack's price, offer and stock belong to one branch, even for a shared GTIN.
create table mart.products (
  code text not null references marts(code),
  barcode text not null check (barcode ~ '^[0-9]{4,18}$'),
  name text not null check (length(btrim(name)) between 1 and 80),
  pack text not null check (length(btrim(pack)) between 1 and 40),
  category text not null check (length(btrim(category)) between 1 and 40),
  price integer not null check (price between 1 and 10000000),
  stock integer not null default 0 check (stock >= 0),
  active boolean not null default true,
  image integer check (image between 0 and 8),
  offer jsonb,
  primary key (code,barcode),
  check (offer is null or (
    jsonb_typeof(offer) = 'object' and
    jsonb_typeof(offer->'code') = 'string' and offer->>'code' ~ '^[A-Z0-9_-]{1,32}$' and
    jsonb_typeof(offer->'price') = 'number' and offer->>'price' ~ '^[0-9]+$' and
    (offer->>'price')::integer between 1 and price - 1 and
    offer->>'expiresAt' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T.+Z$'
  ) is true)
);

create table mart.visits (
  user_id uuid primary key references profiles(id) on delete cascade,
  code text not null references marts(code),
  expires_at timestamptz not null
);
create index visits_code on visits(code);
create index visits_expiry on visits(expires_at);

create table mart.carts (
  user_id uuid not null references profiles(id) on delete cascade,
  code text not null references marts(code),
  version integer not null default 0 check (version >= 0),
  primary key (user_id,code)
);
create index carts_branch on carts(code);

create table mart.cart_items (
  user_id uuid not null,
  code text not null,
  barcode text not null,
  quantity integer not null check (quantity between 1 and 99),
  unit_price integer not null check (unit_price between 1 and 10000000),
  offer_code text check (offer_code ~ '^[A-Z0-9_-]{1,32}$'),
  primary key (user_id,code,barcode),
  foreign key (user_id,code) references carts(user_id,code) on delete cascade,
  foreign key (code,barcode) references products(code,barcode)
);
create index cart_items_product on cart_items(code,barcode);

-- Receipt lines are a historical snapshot. Catalogue edits must never reprice them.
create table mart.orders (
  id uuid primary key,
  user_id uuid not null references profiles(id),
  code text not null references marts(code),
  request_id uuid not null,
  cart_version integer not null check (cart_version >= 0),
  total integer not null check (total > 0),
  items jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) between 1 and 100),
  status text not null default 'pending' check (status in
    ('pending','cancelled','paid','exited','requested','processing','review','refunded')),
  created_at timestamptz not null default now(),
  expires_at timestamptz default now() + interval '15 minutes',
  paid_at timestamptz,
  exited_at timestamptz,
  released_at timestamptz,
  token text unique,
  provider_order_id text unique,
  payment_id text unique,
  key_id text,
  demo boolean not null,
  store_name text not null,
  address text not null,
  unique (user_id,request_id)
);
create index orders_history on orders(user_id,created_at desc,id);
create index orders_branch_status on orders(code,status,created_at);
create index orders_expiring on orders(expires_at) where status = 'pending';

create table mart.returns (
  order_id uuid primary key references orders(id),
  reason text not null check (length(btrim(reason)) between 1 and 200),
  decision text check (length(decision) <= 200),
  reviewed_by uuid references profiles(id),
  refund_id text unique,
  external boolean not null default false,
  created_at timestamptz not null default now()
);
create index returns_reviewer on returns(reviewed_by);

create table mart.audit (
  id bigint generated always as identity primary key,
  actor uuid references profiles(id),
  event text not null,
  subject text not null,
  created_at timestamptz not null default now()
);
create index audit_actor_time on audit(actor,created_at desc);

-- Express sets both values transaction-locally after verifying the Supabase identity.
-- Role names alone cannot grant a staff portal. Recheck assignment and revocation here.
create function mart.actor_id() returns uuid
language sql stable set search_path = pg_catalog
as $$ select nullif(current_setting('app.user_id', true),'')::uuid $$;

-- Only this lookup needs owner rights, to avoid recursive RLS on profiles.
create function mart.portal() returns text
language sql stable security definer set search_path = pg_catalog
as $$
  select case
    when current_setting('app.user_id',true) = '' and current_setting('app.role',true) = 'system'
      then 'system'
    else (
      select current_setting('app.role',true)
      from mart.profiles
      where id = mart.actor_id() and not disabled
        and current_setting('app.role',true) in ('shopper',role)
    )
  end
$$;

-- Non-system staff can only change assignment fields, never login identity or account state.
create function mart.protect_profile() returns trigger
language plpgsql set search_path = pg_catalog
as $$
begin
  if mart.portal() is distinct from 'system'
     and (new.id,new.email,new.disabled) is distinct from (old.id,old.email,old.disabled) then
    raise insufficient_privilege using message = 'Identity fields are managed by the sign-in service';
  end if;
  return new;
end $$;
create trigger profile_identity before update on profiles
  for each row execute function mart.protect_profile();

-- Prevent a grant to a stale email when a user changes their address in Auth.
-- Revocation is always allowed, even if the email no longer matches.
create function mart.check_staff_identity() returns trigger
language plpgsql security definer set search_path = pg_catalog
as $$
begin
  if new.role <> 'shopper' and not exists (
    select from auth.users where id = new.id and lower(email) = new.email
      and email_confirmed_at is not null
  ) then
    raise insufficient_privilege using message = 'Verify the account address before granting access';
  end if;
  return new;
end $$;
create trigger verified_staff before update of role,area,code on profiles
  for each row execute function mart.check_staff_identity();

-- A change of assignment invalidates existing staff sessions, even if the old
-- assignment is restored before the next API request.
create function mart.revoke_sessions() returns trigger
language plpgsql security definer set search_path = pg_catalog
as $$
begin
  delete from mart.portal_sessions
    where user_id = old.id and (new.disabled or role <> 'shopper');
  return new;
end $$;
create trigger profile_assignment after update on profiles
  for each row when ((new.role,new.area,new.code,new.disabled)
                  is distinct from (old.role,old.area,old.code,old.disabled))
  execute function mart.revoke_sessions();

-- Do not inherit any automatic Data API grants on these objects.
revoke all on all tables in schema mart from public;
revoke all on all functions in schema mart from public;
revoke all on all sequences in schema mart from public;
do $$
declare
  target text;
begin
  foreach target in array array['anon','authenticated','service_role'] loop
    if exists (select from pg_roles where rolname = target) then
      execute format('revoke all on schema mart from %I',target);
      execute format('revoke all on all tables in schema mart from %I',target);
      execute format('revoke all on all functions in schema mart from %I',target);
      execute format('revoke all on all sequences in schema mart from %I',target);
    end if;
  end loop;

  foreach target in array array[
    'profiles','areas','portal_sessions','login_limits','marts','products',
    'visits','carts','cart_items','orders','returns','audit'
  ] loop
    execute format('alter table mart.%I enable row level security', target);
    execute format('create policy server_only on mart.%I to mart_api
      using ((select mart.portal()) = ''system'')
      with check ((select mart.portal()) = ''system'')', target);
  end loop;
end $$;

grant execute on function actor_id(), portal() to mart_api;
grant select on areas to mart_api;
grant select, insert, update on profiles, products, orders, returns to mart_api;
grant select, insert, update, delete on visits, carts, cart_items, portal_sessions, login_limits to mart_api;
grant select, insert, update(status) on marts to mart_api;
grant select, insert on audit to mart_api;
grant usage on sequence audit_id_seq to mart_api;

create policy profile_access on profiles for select to mart_api using (
  (select portal()) = 'super_admin' or
  (id = (select actor_id()) and (select portal()) is not null)
);
create policy staff_assignment on profiles for update to mart_api
  using ((select portal()) = 'super_admin' and role <> 'super_admin')
  with check ((select portal()) = 'super_admin' and role <> 'super_admin');

create policy assigned_area on areas for select to mart_api using (
  (select portal()) = 'super_admin' or
  ((select portal()) = 'admin' and name = (select area from profiles where id = (select actor_id())))
);
create policy mart_visibility on marts for select to mart_api using (
  case (select portal())
    when 'shopper' then status = 'active'
    when 'super_admin' then true
    when 'admin' then area = (select area from profiles where id = (select actor_id()))
    when 'catalogue' then code = (select code from profiles where id = (select actor_id()))
    when 'exit' then code = (select code from profiles where id = (select actor_id()))
    else false
  end
);
create policy propose_mart on marts for insert to mart_api with check (
  (select portal()) = 'admin' and status = 'pending' and proposed_by = (select actor_id())
  and area = (select area from profiles where id = (select actor_id()))
);
create policy review_mart on marts for update to mart_api
  using ((select portal()) = 'super_admin')
  with check ((select portal()) = 'super_admin' and status in ('active','suspended','rejected'));

-- Reading an expired visit is necessary to renew it with INSERT ... ON CONFLICT.
create policy shopper_visit on visits to mart_api
  using ((select portal()) = 'shopper' and user_id = (select actor_id()))
  with check ((select portal()) = 'shopper' and user_id = (select actor_id())
    and expires_at > now() and expires_at <= now() + interval '24 hours'
    and exists (select from marts where code = visits.code and status = 'active'));

create function mart.visiting() returns text
language sql stable set search_path = pg_catalog
as $$
  select v.code from mart.visits v join mart.marts m on m.code = v.code
  where v.user_id = mart.actor_id() and v.expires_at > now() and m.status = 'active'
$$;
revoke all on function visiting() from public;
grant execute on function visiting() to mart_api;

create policy shopper_cart on carts to mart_api
  using ((select portal()) = 'shopper' and user_id = (select actor_id()) and code = (select visiting()))
  with check ((select portal()) = 'shopper' and user_id = (select actor_id()) and code = (select visiting()));
create policy shopper_lines on cart_items to mart_api
  using ((select portal()) = 'shopper' and user_id = (select actor_id()) and code = (select visiting()))
  with check ((select portal()) = 'shopper' and user_id = (select actor_id()) and code = (select visiting()));

-- Keep withdrawn items in a cart visible so the shopper can remove them.
create policy shopper_shelf on products for select to mart_api using (
  (select portal()) = 'shopper' and code = (select visiting())
  and (active or exists (
    select from cart_items ci where ci.code = products.code and ci.barcode = products.barcode
      and ci.user_id = (select actor_id())
  ))
);
create policy catalogue_assignment on products to mart_api
  using ((select portal()) = 'catalogue' and code = (select code from profiles where id = (select actor_id())))
  with check ((select portal()) = 'catalogue' and code = (select code from profiles where id = (select actor_id())));

-- Order state transitions run only through the server payment engine.
create policy owner_history on orders for select to mart_api
  using ((select portal()) = 'shopper' and user_id = (select actor_id()));
create policy area_cases on orders for select to mart_api using (
  (select portal()) = 'admin' and status in ('requested','processing','review')
  and exists (select from marts m where m.code = orders.code)
);
create policy visible_return on returns for select to mart_api using (
  exists (select from orders o where o.id = returns.order_id)
);

create policy audit_staff_action on audit for insert to mart_api with check (
  actor = (select actor_id()) and (select portal()) in ('admin','super_admin','catalogue','exit')
);
create policy audit_review on audit for select to mart_api using ((select portal()) = 'super_admin');



-- 005_pos.sql
-- Apply after 004. A branch's feed starts here, without historical backfill.

set local search_path = pg_catalog, mart;

create table mart.pos_sync (
  code text primary key references marts(code),
  revision bigint not null default 0 check (revision between 0 and 9007199254740991),
  digest text
);
create table mart.pos_events (
  cursor bigint generated always as identity (maxvalue 9007199254740991) primary key,
  code text not null references pos_sync(code),
  order_id uuid not null references orders(id),
  kind text not null check (kind in ('sale','return')),
  created_at timestamptz not null default clock_timestamp(),
  unique (order_id,kind)
);
create index pos_branch_cursor on pos_events(code,cursor);

-- Allocate cursors only after locking the branch. Otherwise a slower sale could
-- commit after a higher cursor was acknowledged and disappear from the feed.
create function mart.record_pos_event() returns trigger
language plpgsql set search_path = pg_catalog, mart
as $$
declare
  event_kind text;
begin
  if old.status = 'pending' and new.status = 'paid' and new.released_at is null
      and new.payment_id is not null and new.paid_at is not null then
    event_kind := 'sale';
  elsif new.status = 'refunded' and old.status in ('processing','review')
      and exists (select from pos_events where order_id = new.id and kind = 'sale') then
    event_kind := 'return';
  else
    return new;
  end if;

  insert into pos_sync(code) values (new.code) on conflict do nothing;
  perform 1 from pos_sync where code = new.code for update;
  insert into pos_events(code,order_id,kind) values(new.code,new.id,event_kind)
    on conflict (order_id,kind) do nothing;
  return new;
end $$;
create trigger order_pos_event after update of status on orders
  for each row when (old.status is distinct from new.status)
  execute function mart.record_pos_event();

revoke all on pos_sync,pos_events from public;
revoke all on function record_pos_event() from public;
do $$
declare target text;
begin
  foreach target in array array['anon','authenticated','service_role'] loop
    if exists (select from pg_roles where rolname = target) then
      execute format('revoke all on mart.pos_sync,mart.pos_events from %I',target);
      execute format('revoke all on function mart.record_pos_event() from %I',target);
    end if;
  end loop;
end $$;
alter table pos_sync enable row level security;
alter table pos_events enable row level security;
create policy server_only on pos_sync to mart_api
  using ((select portal()) = 'system') with check ((select portal()) = 'system');
create policy server_only on pos_events to mart_api
  using ((select portal()) = 'system') with check ((select portal()) = 'system');
grant select,insert,update on pos_sync to mart_api;
grant select,insert on pos_events to mart_api;


-- 006_settlements.sql
-- Apply after 004 and before serving new Razorpay orders.

set local search_path = pg_catalog, mart;

create table mart.order_settlements (
  order_id uuid primary key references orders(id),
  destination text check (destination ~ '^acc_[A-Za-z0-9]{1,64}$'),
  amount integer not null check (amount > 0),
  transfer_id text unique check (transfer_id ~ '^trf_[A-Za-z0-9]+$'),
  amount_reversed integer check (amount_reversed between 0 and amount),
  status text not null default 'unverified' check (status in (
    'unverified', 'unmapped', 'pending', 'held', 'processed', 'settled', 'failed',
    'partially_reversed', 'reversed', 'unknown', 'review'
  )),
  attempted_at timestamptz,
  checked_at timestamptz,
  lookup_failed boolean not null default false,
  revision bigint not null default 0 check (revision >= 0)
);

-- Historical destinations cannot be inferred from today's branch mapping.
insert into order_settlements(order_id, amount, status)
  select id, total, 'unmapped' from orders where not demo;

create index orders_merchant_paid on orders(key_id, paid_at, id)
  where not demo and paid_at is not null;
alter table order_settlements enable row level security;
create policy server_only on order_settlements to mart_api
  using ((select mart.portal()) = 'system')
  with check ((select mart.portal()) = 'system');
revoke all on order_settlements from public;
do $$
declare
  target text;
begin
  foreach target in array array['anon','authenticated','service_role'] loop
    if exists (select from pg_roles where rolname = target) then
      execute format('revoke all on mart.order_settlements from %I', target);
    end if;
  end loop;
end $$;

-- The application may record observations, never change the frozen route.
grant select, insert(order_id, destination, amount),
  update(transfer_id, amount_reversed, status, attempted_at, checked_at, lookup_failed, revision)
  on order_settlements to mart_api;


commit;

-- Read-only inventory for the Supabase SQL editor. No customer records returned.
with expected(name) as (
  values ('areas'), ('profiles'), ('portal_sessions'), ('login_limits'), ('marts'),
    ('products'), ('visits'), ('carts'), ('cart_items'), ('orders'), ('returns'),
    ('audit'), ('pos_sync'), ('pos_events'), ('order_settlements')
)
select 'mart.' || e.name as app_table,
    c.oid is not null as installed, coalesce(c.relrowsecurity,false) as rls,
    (select count(*) from pg_policy p where p.polrelid = c.oid) as policies,
    (select string_agg(pg_get_constraintdef(k.oid), ' | ' order by k.conname)
      from pg_constraint k where k.conrelid=c.oid and k.contype='f') as foreign_keys
  from expected e left join pg_class c
    on c.relnamespace=to_regnamespace('mart') and c.relname=e.name and c.relkind='r'
  order by e.name;
