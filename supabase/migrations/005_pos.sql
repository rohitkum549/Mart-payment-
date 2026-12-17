-- Apply after 004. A branch's feed starts here, without historical backfill.
begin;
set local search_path = pg_catalog, mart_management;

create table mart_management.pos_sync (
  code text primary key references marts(code),
  revision bigint not null default 0 check (revision between 0 and 9007199254740991),
  digest text
);
create table mart_management.pos_events (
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
create function mart_management.record_pos_event() returns trigger
language plpgsql set search_path = pg_catalog, mart_management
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
  execute function mart_management.record_pos_event();

revoke all on pos_sync,pos_events from public;
revoke all on function record_pos_event() from public;
do $$
declare target text;
begin
  foreach target in array array['anon','authenticated','service_role'] loop
    if exists (select from pg_roles where rolname = target) then
      execute format('revoke all on mart_management.pos_sync,mart_management.pos_events from %I',target);
      execute format('revoke all on function mart_management.record_pos_event() from %I',target);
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
commit;
