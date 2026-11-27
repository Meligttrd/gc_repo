-- Données de démonstration (facultatif). À exécuter après le schéma, sur une caisse vide.
-- Crée des catégories et articles d'exemple, deux vendeurs (« Gérant », PIN 1234) et un coupon.

do $$
declare
  cat bigint;
  seller bigint;
begin
  if exists (select 1 from public.products) then
    raise notice 'La caisse contient déjà des articles : rien à faire.';
    return;
  end if;

  insert into public.categories (name, color, position) values ('Boissons chaudes', '#b45309', 0) returning id into cat;
  insert into public.products (name, category_id, price, vat_rate, position) values
    ('Café', cat, 150, 1000, 0), ('Café crème', cat, 250, 1000, 1), ('Thé', cat, 250, 1000, 2), ('Chocolat chaud', cat, 300, 1000, 3);

  insert into public.categories (name, color, position) values ('Boissons fraîches', '#0284c7', 1) returning id into cat;
  insert into public.products (name, category_id, price, vat_rate, position) values
    ('Eau minérale 50 cl', cat, 150, 550, 0), ('Jus d''orange', cat, 300, 550, 1), ('Soda 33 cl', cat, 250, 550, 2);

  insert into public.categories (name, color, position) values ('Viennoiseries', '#ca8a04', 2) returning id into cat;
  insert into public.products (name, category_id, price, vat_rate, position) values
    ('Croissant', cat, 120, 550, 0), ('Pain au chocolat', cat, 140, 550, 1), ('Chausson aux pommes', cat, 180, 550, 2);

  insert into public.categories (name, color, position) values ('Épicerie', '#16a34a', 3) returning id into cat;
  insert into public.products (name, category_id, price, vat_rate, position) values
    ('Miel 250 g', cat, 890, 550, 0), ('Confiture maison', cat, 650, 550, 1), ('Sac cabas', cat, 200, 2000, 2);

  insert into public.sellers (name) values ('Gérant') returning id into seller;
  perform public.set_seller_pin(seller, '1234');
  insert into public.sellers (name) values ('Vendeur');

  insert into public.customers (first_name, last_name, email, phone)
    values ('Marie', 'Dupont', 'marie@example.com', '0600000000');
  insert into public.coupons (code, label, kind, value) values ('BIENVENUE10', 'Bienvenue -10 %', 'percent', 1000);
end $$;
