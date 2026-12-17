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
