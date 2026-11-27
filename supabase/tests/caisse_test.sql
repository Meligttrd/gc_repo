-- Tests du schéma de la caisse.
-- Tout s'exécute dans une transaction annulée (ROLLBACK) : aucune donnée n'est conservée.
-- Usage : psql -v ON_ERROR_STOP=1 -f supabase/tests/caisse_test.sql
-- Le test réussit s'il se termine par « Tous les tests sont passés ».

begin;

-- Vérifie qu'une requête échoue avec un message contenant `pattern`.
create function pg_temp.expect_error(query text, pattern text) returns void
language plpgsql as $$
begin
  execute query;
  raise exception 'Erreur attendue (%) non levée : %', pattern, query;
exception when others then
  if sqlerrm not like '%' || pattern || '%' then
    raise exception 'Message inattendu pour % : % (attendu : %)', query, sqlerrm, pattern;
  end if;
end $$;

create function pg_temp.pm(p_code text) returns bigint language sql as $$
  select id from public.payment_methods where code = p_code
$$;

grant execute on all functions in schema pg_temp to authenticated;

-- Données de test, créées par un utilisateur connecté.
set local role authenticated;

insert into public.categories (name) values ('Boissons');
insert into public.products (name, category_id, price, vat_rate, stock)
  values ('Café', (select id from public.categories where name = 'Boissons'), 150, 1000, 10);
insert into public.products (name, price, vat_rate) values ('Livre', 2000, 550);
insert into public.customers (last_name, email) values ('Durand', 'durand@example.com');
insert into public.coupons (code, kind, value, max_uses) values ('BIENVENUE', 'percent', 1000, 1);
insert into public.sellers (name) values ('Gérant');

create temp table ids as select
  (select id from public.products where name = 'Café') as coffee,
  (select id from public.products where name = 'Livre') as book,
  (select id from public.customers where last_name = 'Durand') as cust,
  (select id from public.sellers where name = 'Gérant') as seller;

do $$
declare
  t record;
  s jsonb;
  r jsonb;
  z jsonb;
begin
  select * into t from ids;

  -- Vente simple : rendu monnaie et stock
  s := public.create_sale(jsonb_build_object(
    'lines', jsonb_build_array(jsonb_build_object('product_id', t.coffee, 'quantity', 2)),
    'payments', jsonb_build_array(jsonb_build_object('payment_method_id', pg_temp.pm('CASH'), 'amount', 500))));
  assert (s->>'number')::int = 1, 'numéro 1';
  assert (s->>'total')::int = 300, 'total 300';
  assert (s->>'change_given')::int = 200, 'rendu 200';
  assert (s->>'total_ht')::int = 273, 'HT 273';
  assert (select stock from public.products where id = t.coffee) = 8, 'stock 8';

  -- Paiement insuffisant, rendu impossible sur carte
  perform pg_temp.expect_error(format($q$select public.create_sale('{"lines":[{"product_id":%s}],"payments":[{"payment_method_id":%s,"amount":1000}]}')$q$, t.book, pg_temp.pm('CARD')), 'insuffisant');
  perform pg_temp.expect_error(format($q$select public.create_sale('{"lines":[{"product_id":%s}],"payments":[{"payment_method_id":%s,"amount":3000}]}')$q$, t.book, pg_temp.pm('CARD')), 'Rendu');
  perform pg_temp.expect_error($q$select public.create_sale('{"lines":[],"payments":[]}')$q$, 'aucun article');

  -- Remise ligne + remise globale répartie, paiement mixte
  s := public.create_sale(jsonb_build_object(
    'lines', jsonb_build_array(
      jsonb_build_object('product_id', t.coffee, 'quantity', 2, 'discount', 50),
      jsonb_build_object('product_id', t.book)),
    'discount', 250,
    'payments', jsonb_build_array(
      jsonb_build_object('payment_method_id', pg_temp.pm('CARD'), 'amount', 1000),
      jsonb_build_object('payment_method_id', pg_temp.pm('CASH'), 'amount', 2000))));
  assert (s->>'total')::int = 2000, 'total après remises 2000';
  assert (select sum((l->>'total')::int) from jsonb_array_elements(s->'lines') l) = 2000, 'somme des lignes';
  assert (s->>'change_given')::int = 1000, 'rendu 1000';

  -- Article libre puis avoir
  s := public.create_sale(jsonb_build_object(
    'lines', jsonb_build_array(jsonb_build_object('label', 'Divers', 'unit_price', 1234, 'vat_rate', 2000)),
    'payments', jsonb_build_array(jsonb_build_object('payment_method_id', pg_temp.pm('CASH'), 'amount', 1500))));
  r := public.refund_sale((s->>'id')::bigint);
  assert (r->>'total')::int = -1234, 'avoir -1234';
  assert (r->>'refund_of')::bigint = (s->>'id')::bigint, 'avoir lié';
  assert (r->'payments'->0->>'amount')::int = -1234, 'remboursement espèces hors rendu';
  perform pg_temp.expect_error(format('select public.refund_sale(%s)', s->>'id'), 'déjà été annulé');

  -- Article offert à 100 % et coupon à usage unique
  s := public.create_sale(jsonb_build_object(
    'lines', jsonb_build_array(
      jsonb_build_object('product_id', t.coffee, 'discount', 150),
      jsonb_build_object('product_id', t.book)),
    'coupon_code', 'bienvenue',
    'payments', jsonb_build_array(jsonb_build_object('payment_method_id', pg_temp.pm('CARD'), 'amount', 1800))));
  assert (s->'lines'->0->>'total')::int = 0, 'article offert';
  assert (s->>'discount')::int = 200, 'remise coupon 200';
  assert (s->>'total')::int = 1800, 'total 1800';
  assert s->>'coupon_code' = 'BIENVENUE', 'code coupon';
  perform pg_temp.expect_error(format($q$select public.create_sale('{"lines":[{"product_id":%s}],"coupon_code":"BIENVENUE","payments":[{"payment_method_id":%s,"amount":1800}]}')$q$, t.book, pg_temp.pm('CARD')), 'maximum');
  perform pg_temp.expect_error($q$select public.check_coupon('NOPE', 1000)$q$, 'inconnu');

  -- Compte client : client obligatoire, solde, règlement
  perform pg_temp.expect_error(format($q$select public.create_sale('{"lines":[{"product_id":%s}],"payments":[{"payment_method_id":%s,"amount":2000}]}')$q$, t.book, pg_temp.pm('ACCOUNT')), 'client');
  perform public.create_sale(jsonb_build_object('customer_id', t.cust,
    'lines', jsonb_build_array(jsonb_build_object('product_id', t.book)),
    'payments', jsonb_build_array(jsonb_build_object('payment_method_id', pg_temp.pm('ACCOUNT'), 'amount', 2000))));
  assert public.customer_balance(t.cust) = 2000, 'solde 2000';
  perform public.settle_customer_account(t.cust, 2000, pg_temp.pm('CASH'));
  assert public.customer_balance(t.cust) = 0, 'solde réglé';

  -- Remboursement par un autre moyen de paiement
  s := public.create_sale(jsonb_build_object(
    'lines', jsonb_build_array(jsonb_build_object('product_id', t.book)),
    'payments', jsonb_build_array(jsonb_build_object('payment_method_id', pg_temp.pm('CARD'), 'amount', 2000))));
  r := public.refund_sale((s->>'id')::bigint, pg_temp.pm('CHECK'));
  assert r->'payments'->0->>'code' = 'CHECK' and (r->'payments'->0->>'amount')::int = -2000, 'remboursement chèque';

  -- Chaîne intègre, tickets inaltérables
  assert (public.verify_sales_chain()->>'ok')::boolean, 'chaîne intègre';
  perform pg_temp.expect_error('update public.sales set total = 1', 'row-level security');
  perform pg_temp.expect_error($q$insert into public.sales (number, created_at, total, total_ht, prev_hash, hash) values (999, now(), 1, 1, 'x', 'x')$q$, 'row-level security');

  -- Rapport X puis clôture Z
  r := public.current_report();
  assert (r->>'sales_count')::int = 7, format('7 ventes, obtenu %s', r->>'sales_count');
  assert (r->>'refunds_count')::int = 2, '2 avoirs';
  z := public.close_register(1000, t.seller);
  assert (z->>'number')::int = 1, 'Z n°1';
  assert (z->'report'->>'total')::bigint = (r->>'total')::bigint, 'total Z = total X';
  assert (z->>'grand_total')::bigint = (r->>'total')::bigint, 'cumul perpétuel';
  assert (z->'report'->>'cash_difference')::bigint = 1000 - (r->>'cash_expected')::bigint, 'écart de caisse';
  assert (public.current_report()->>'total')::int = 0, 'plus rien à clôturer';
  perform pg_temp.expect_error('select public.close_register()', 'Aucune vente');
  assert (public.verify_sales_chain()->>'ok')::boolean, 'chaîne intègre après clôture';

  -- Code PIN vendeur
  perform public.set_seller_pin(t.seller, '1234');
  assert public.seller_login(t.seller, '1234')->>'name' = 'Gérant', 'PIN correct';
  perform pg_temp.expect_error(format('select public.seller_login(%s, %L)', t.seller, '0000'), 'incorrect');
  perform pg_temp.expect_error('select * from public.seller_pins', 'denied');
end $$;

-- Visiteur non connecté : aucune donnée, aucune fonction
reset role;
set local role anon;
do $$
begin
  assert (select count(*) from public.products) = 0, 'anon ne voit pas les articles';
  perform pg_temp.expect_error('select public.current_report()', 'permission denied');
end $$;

-- Une modification forcée en base est détectée par la vérification de la chaîne
reset role;
alter table public.sales disable trigger sales_immutable;
update public.sales set total = 1 where number = 2;
alter table public.sales enable trigger sales_immutable;
do $$
begin
  assert public.verify_sales_chain()->>'broken_at' = '2', 'altération détectée au ticket 2';
  -- Même pour le propriétaire, le déclencheur bloque les modifications
  perform pg_temp.expect_error('delete from public.sale_lines', 'inaltérables');
  perform pg_temp.expect_error('update public.closures set total = 0', 'inaltérables');
  raise notice 'Tous les tests sont passés';
end $$;

rollback;
