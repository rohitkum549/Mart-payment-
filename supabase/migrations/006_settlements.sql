-- Apply after 004 and before serving new Razorpay orders.
begin;
set local search_path = pg_catalog, mart_management;

create table mart_management.order_settlements (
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
  using ((select mart_management.portal()) = 'system')
  with check ((select mart_management.portal()) = 'system');
revoke all on order_settlements from public;
do $$
declare
  target text;
begin
  foreach target in array array['anon','authenticated','service_role'] loop
    if exists (select from pg_roles where rolname = target) then
      execute format('revoke all on mart_management.order_settlements from %I', target);
    end if;
  end loop;
end $$;

-- The application may record observations, never change the frozen route.
grant select, insert(order_id, destination, amount),
  update(transfer_id, amount_reversed, status, attempted_at, checked_at, lookup_failed, revision)
  on order_settlements to mart_api;
commit;
