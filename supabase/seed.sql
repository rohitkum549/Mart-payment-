-- Optional, fictional test data. Re-running leaves any staff changes intact.
begin;
set local search_path = pg_catalog, mart_management;
insert into areas(name) values ('Kolkata'), ('Howrah') on conflict do nothing;
insert into marts(code,name,address,area,latitude,longitude,radius,status) values
  ('KOL1','FreshMart','Central Avenue, Kolkata','Kolkata',22.5726,88.3639,150,'active'),
  ('KOL2','Daily Mart','College Street, Kolkata','Kolkata',22.5757,88.3615,150,'active'),
  ('KOL3','City Grocers','Sealdah, Kolkata','Kolkata',22.5668,88.3704,150,'active')
on conflict do nothing;

with shelf(barcode,name,pack,category,fresh,daily,image) as (
  values
    ('2000000000015','Robusta Banana','6 pcs','Fruits & Veg',4800,5400,0),
    ('2000000000022','Fresh Milk','500 ml','Dairy',3200,3000,1),
    ('2000000000039','Brown Bread','400 g','Bakery',4500,5000,2),
    ('2000000000046','Farm Tomatoes','500 g','Fruits & Veg',2800,2500,3),
    ('2000000000053','Potato Chips','52 g','Snacks',2000,1800,4),
    ('2000000000060','Orange Juice','1 L','Beverages',11500,12000,5),
    ('2000000000077','Royal Gala Apples','2 pcs','Fruits & Veg',9500,9000,6),
    ('2000000000084','Fresh Curd','400 g','Dairy',4200,4500,7),
    ('2000000000091','Butter Biscuits','120 g','Snacks',3500,3000,8)
)
insert into products(code,barcode,name,pack,category,price,stock,image,offer)
select code,barcode,name,pack,category,case when code = 'KOL2' then daily else fresh end,100,image,
  case when code = 'KOL1' and barcode = '2000000000015' then
    '{"code":"SAVE8","price":4000,"expiresAt":"2099-12-31T23:59:59.000Z"}'::jsonb end
from shelf cross join (values ('KOL1'), ('KOL2'), ('KOL3')) as branches(code)
on conflict do nothing;
commit;
