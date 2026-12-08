insert into public.cleaning_areas(name, sort_order)
values ('Canteen',1),('Bathroom',2),('Mantra',3),('Yard',4),('Stair',5),('Recycling',6)
on conflict(name) do nothing;
