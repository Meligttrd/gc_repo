-- =============================================================================
-- Caisse GC : schéma de base de données (Supabase / PostgreSQL)
--
-- À exécuter une fois dans Supabase : SQL Editor > New query > coller > Run.
--
-- Conventions :
--   * montants en centimes (entiers), taux de TVA en points de base (2000 = 20 %) ;
--   * prix saisis TTC, HT calculé par ligne après répartition des remises ;
--   * un ticket validé n'est jamais modifié ni supprimé : une annulation crée un
--     avoir (ticket négatif) et chaque ticket est chaîné au précédent par une
--     empreinte SHA-256 ;
--   * toutes les données sont réservées aux utilisateurs connectés (rôle
--     authenticated). Les ventes ne s'écrivent que par les fonctions ci-dessous.
-- =============================================================================

create extension if not exists pgcrypto with schema extensions;

-- Fonctions internes, non exposées par l'API Supabase.
create schema if not exists caisse_private;
revoke all on schema caisse_private from public;

-- -----------------------------------------------------------------------------
-- Référentiels
-- -----------------------------------------------------------------------------

create table public.settings (
  key   text primary key,
  value text not null default ''
);

create table public.vat_rates (
  id    bigint generated always as identity primary key,
  label text not null,
  rate  integer not null unique check (rate >= 0)
);

create table public.categories (
  id          bigint generated always as identity primary key,
  name        text not null,
  color       text not null default '#4f46e5',
  position    integer not null default 0,
  external_id text unique,
  active      boolean not null default true
);

create table public.products (
  id          bigint generated always as identity primary key,
  name        text not null,
  category_id bigint references public.categories (id) on delete set null,
  price       integer not null check (price >= 0),           -- TTC
  vat_rate    integer not null default 2000 check (vat_rate >= 0),
  barcode     text,
  stock       integer,                                       -- null = non suivi
  color       text,
  position    integer not null default 0,
  external_id text unique,
  active      boolean not null default true
);
create index products_barcode_idx on public.products (barcode);
create index products_category_idx on public.products (category_id);

create table public.customers (
  id          bigint generated always as identity primary key,
  first_name  text,
  last_name   text not null,
  email       text,
  phone       text,
  address     text,
  notes       text,
  external_id text unique,
  created_at  timestamptz not null default now()
);

create table public.sellers (
  id     bigint generated always as identity primary key,
  name   text not null,
  active boolean not null default true
);

-- Codes PIN des vendeurs, hachés et illisibles depuis l'application.
create table public.seller_pins (
  seller_id bigint primary key references public.sellers (id) on delete cascade,
  pin_hash  text not null
);

create table public.payment_methods (
  id           bigint generated always as identity primary key,
  name         text not null,
  code         text not null unique,
  gives_change boolean not null default false,   -- rendu monnaie possible (espèces)
  is_account   boolean not null default false,   -- paiement sur compte client
  position     integer not null default 0,
  active       boolean not null default true
);

create table public.coupons (
  id         bigint generated always as identity primary key,
  code       text not null,
  label      text,
  kind       text not null check (kind in ('percent', 'amount')),
  value      integer not null check (value > 0),  -- points de base ou centimes
  min_total  integer not null default 0,
  max_uses   integer check (max_uses > 0),        -- null = illimité
  expires_at date,                                -- inclus
  active     boolean not null default true
);
create unique index coupons_code_idx on public.coupons (lower(code));

-- -----------------------------------------------------------------------------
-- Ventes et clôtures (inaltérables)
-- -----------------------------------------------------------------------------

create table public.closures (
  id           bigint generated always as identity primary key,
  number       integer not null unique,
  created_at   timestamptz not null,
  first_sale   integer,
  last_sale    integer,
  sales_count  integer not null,
  total        bigint not null,
  total_ht     bigint not null,
  cash_counted integer,
  report       jsonb not null,
  grand_total  bigint not null,   -- cumul perpétuel depuis la mise en service
  prev_hash    text not null,
  hash         text not null
);

create table public.sales (
  id           bigint generated always as identity primary key,
  number       integer not null unique,
  created_at   timestamptz not null,
  seller_id    bigint references public.sellers (id),
  customer_id  bigint references public.customers (id),
  total        integer not null,
  total_ht     integer not null,
  discount     integer not null default 0,   -- remise globale TTC (manuelle + coupon)
  change_given integer not null default 0,
  note         text,
  coupon_code  text,
  refund_of    bigint unique references public.sales (id),
  closure_id   bigint references public.closures (id),
  prev_hash    text not null,
  hash         text not null
);
create index sales_created_at_idx on public.sales (created_at);
create index sales_customer_idx on public.sales (customer_id);
create index sales_open_idx on public.sales (number) where closure_id is null;

create table public.sale_lines (
  id         bigint generated always as identity primary key,
  sale_id    bigint not null references public.sales (id),
  product_id bigint references public.products (id),
  label      text not null,
  quantity   integer not null,
  unit_price integer not null,
  discount   integer not null default 0,
  vat_rate   integer not null,
  total      integer not null,   -- TTC après remises
  total_ht   integer not null
);
create index sale_lines_sale_idx on public.sale_lines (sale_id);

create table public.sale_payments (
  id                bigint generated always as identity primary key,
  sale_id           bigint not null references public.sales (id),
  payment_method_id bigint not null references public.payment_methods (id),
  amount            integer not null
);
create index sale_payments_sale_idx on public.sale_payments (sale_id);

create table public.audit_log (
  id         bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  user_id    uuid default auth.uid(),
  seller_id  bigint,
  action     text not null,
  details    jsonb
);

-- Interdit toute modification ou suppression des données fiscales.
-- Seule exception : rattacher un ticket à sa clôture (closure_id null -> valeur).
create function caisse_private.forbid_change() returns trigger
language plpgsql as $$
begin
  if tg_table_name = 'sales' and tg_op = 'UPDATE' then
    if to_jsonb(old)->'closure_id' = 'null'::jsonb
       and to_jsonb(new)->'closure_id' <> 'null'::jsonb
       and (to_jsonb(old) - 'closure_id') = (to_jsonb(new) - 'closure_id') then
      return new;
    end if;
  end if;
  raise exception 'Les données de caisse sont inaltérables (%.%).', tg_table_name, lower(tg_op)
    using errcode = 'P0001';
end $$;

create trigger sales_immutable before update or delete on public.sales
  for each row execute function caisse_private.forbid_change();
create trigger sale_lines_immutable before update or delete on public.sale_lines
  for each row execute function caisse_private.forbid_change();
create trigger sale_payments_immutable before update or delete on public.sale_payments
  for each row execute function caisse_private.forbid_change();
create trigger closures_immutable before update or delete on public.closures
  for each row execute function caisse_private.forbid_change();
create trigger audit_log_immutable before update or delete on public.audit_log
  for each row execute function caisse_private.forbid_change();

-- -----------------------------------------------------------------------------
-- Sécurité : Row Level Security
-- -----------------------------------------------------------------------------

alter table public.settings        enable row level security;
alter table public.vat_rates       enable row level security;
alter table public.categories      enable row level security;
alter table public.products        enable row level security;
alter table public.customers       enable row level security;
alter table public.sellers         enable row level security;
alter table public.seller_pins     enable row level security;  -- aucune politique : inaccessible
alter table public.payment_methods enable row level security;
alter table public.coupons         enable row level security;
alter table public.closures        enable row level security;
alter table public.sales           enable row level security;
alter table public.sale_lines      enable row level security;
alter table public.sale_payments   enable row level security;
alter table public.audit_log       enable row level security;

-- Référentiels : lecture et écriture pour les utilisateurs connectés.
create policy "Utilisateurs connectés" on public.settings        for all to authenticated using (true) with check (true);
create policy "Lecture"                on public.vat_rates       for select to authenticated using (true);
create policy "Utilisateurs connectés" on public.categories      for all to authenticated using (true) with check (true);
create policy "Utilisateurs connectés" on public.products        for all to authenticated using (true) with check (true);
create policy "Utilisateurs connectés" on public.customers       for all to authenticated using (true) with check (true);
create policy "Utilisateurs connectés" on public.sellers         for all to authenticated using (true) with check (true);
create policy "Utilisateurs connectés" on public.payment_methods for all to authenticated using (true) with check (true);
create policy "Utilisateurs connectés" on public.coupons         for all to authenticated using (true) with check (true);

-- Données fiscales : lecture seule, l'écriture passe par les fonctions.
create policy "Lecture" on public.closures      for select to authenticated using (true);
create policy "Lecture" on public.sales         for select to authenticated using (true);
create policy "Lecture" on public.sale_lines    for select to authenticated using (true);
create policy "Lecture" on public.sale_payments for select to authenticated using (true);
create policy "Lecture" on public.audit_log     for select to authenticated using (true);

-- -----------------------------------------------------------------------------
-- Fonctions internes
-- -----------------------------------------------------------------------------

-- Répartit `amount` au prorata de `weights` ; la somme des parts vaut exactement
-- `amount` (méthode du plus grand reste).
create function caisse_private.allocate(amount bigint, weights bigint[])
returns bigint[] language plpgsql immutable as $$
declare
  total bigint := 0;
  parts bigint[] := '{}';
  rest  bigint;
  i     int;
  r     record;
begin
  select coalesce(sum(w), 0) into total from unnest(weights) w;
  if total = 0 then
    return array_fill(0::bigint, array[coalesce(array_length(weights, 1), 0)]);
  end if;
  for i in 1 .. array_length(weights, 1) loop
    parts := parts || trunc(amount::numeric * weights[i] / total)::bigint;
  end loop;
  select amount - sum(p) into rest from unnest(parts) p;
  for r in
    select ord from unnest(weights) with ordinality as t(w, ord)
    order by abs(amount::numeric * w / total - trunc(amount::numeric * w / total)) desc, ord
  loop
    exit when rest = 0;
    parts[r.ord] := parts[r.ord] + sign(rest);
    rest := rest - sign(rest);
  end loop;
  return parts;
end $$;

create function caisse_private.ht_from_ttc(ttc bigint, vat_rate integer)
returns integer language sql immutable as $$
  select round(ttc::numeric * 10000 / (10000 + vat_rate))::integer
$$;

create function caisse_private.iso(ts timestamptz)
returns text language sql immutable as $$
  select to_char(ts at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
$$;

-- Empreinte d'un ticket, chaînée à l'empreinte précédente.
-- lines : [[label, quantité, PU, remise, TVA, total], ...] ; payments : [[mode, montant], ...]
create function caisse_private.sale_hash(s public.sales, lines jsonb, payments jsonb)
returns text language sql immutable as $$
  select encode(extensions.digest(
    s.prev_hash || jsonb_build_object(
      'number', s.number,
      'created_at', caisse_private.iso(s.created_at),
      'total', s.total,
      'total_ht', s.total_ht,
      'discount', s.discount,
      'change_given', s.change_given,
      'refund_of', s.refund_of,
      'coupon_code', s.coupon_code,
      'lines', lines,
      'payments', payments
    )::text, 'sha256'), 'hex')
$$;

create function caisse_private.stored_lines(p_sale_id bigint)
returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(jsonb_build_array(label, quantity, unit_price, discount, vat_rate, total) order by id), '[]')
  from public.sale_lines where sale_id = p_sale_id
$$;

create function caisse_private.stored_payments(p_sale_id bigint)
returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(jsonb_build_array(payment_method_id, amount) order by id), '[]')
  from public.sale_payments where sale_id = p_sale_id
$$;

create function caisse_private.fail(message text) returns void
language plpgsql as $$
begin
  raise exception '%', message using errcode = 'P0001';
end $$;

-- Vérifie un coupon et calcule la remise TTC accordée sur `base`.
create function caisse_private.resolve_coupon(p_code text, base bigint)
returns jsonb language plpgsql stable as $$
declare
  c public.coupons;
  used int;
  amount bigint;
begin
  select * into c from public.coupons where lower(code) = lower(trim(p_code)) and active;
  if not found then perform caisse_private.fail('Coupon inconnu ou désactivé.'); end if;
  if c.expires_at is not null and c.expires_at < current_date then
    perform caisse_private.fail('Coupon expiré.');
  end if;
  if c.max_uses is not null then
    select count(*) into used from public.sales
    where lower(coupon_code) = lower(c.code) and refund_of is null;
    if used >= c.max_uses then
      perform caisse_private.fail('Coupon déjà utilisé le nombre maximum de fois.');
    end if;
  end if;
  if base < c.min_total then perform caisse_private.fail('Montant minimum du coupon non atteint.'); end if;
  amount := case when c.kind = 'percent' then round(base::numeric * c.value / 10000) else c.value end;
  return jsonb_build_object(
    'code', c.code, 'label', c.label, 'kind', c.kind, 'value', c.value,
    'amount', greatest(0, least(amount, base)));
end $$;

-- Vérifie les paiements et renvoie le rendu monnaie.
create function caisse_private.check_payments(payments jsonb, total bigint, p_customer_id bigint)
returns integer language plpgsql stable as $$
declare
  p jsonb;
  m public.payment_methods;
  paid bigint := 0;
  changeable bigint := 0;
  change bigint;
begin
  if payments is null or jsonb_typeof(payments) <> 'array' or jsonb_array_length(payments) = 0 then
    perform caisse_private.fail('Aucun règlement saisi.');
  end if;
  for p in select * from jsonb_array_elements(payments) loop
    select * into m from public.payment_methods where id = (p->>'payment_method_id')::bigint;
    if not found then perform caisse_private.fail('Mode de paiement inconnu.'); end if;
    if m.is_account and p_customer_id is null then
      perform caisse_private.fail('Sélectionnez un client pour un paiement sur compte.');
    end if;
    if jsonb_typeof(p->'amount') is distinct from 'number'
       or (p->>'amount')::numeric <> trunc((p->>'amount')::numeric) then
      perform caisse_private.fail('Montant de paiement invalide.');
    end if;
    paid := paid + (p->>'amount')::bigint;
    if m.gives_change then changeable := changeable + (p->>'amount')::bigint; end if;
  end loop;
  change := paid - total;
  if total >= 0 then
    if change < 0 then perform caisse_private.fail('Le montant réglé est insuffisant.'); end if;
    if change > changeable then perform caisse_private.fail('Rendu monnaie impossible avec ce mode de paiement.'); end if;
  elsif change <> 0 then
    perform caisse_private.fail('Le remboursement doit correspondre exactement au montant du ticket.');
  end if;
  return change;
end $$;

-- Enregistre un ticket déjà calculé (lignes avec total et total_ht) et le chaîne.
create function caisse_private.insert_sale(
  lines jsonb, payments jsonb, p_discount integer, p_change integer,
  p_seller_id bigint, p_customer_id bigint, p_note text, p_refund_of bigint, p_coupon_code text
) returns bigint language plpgsql as $$
declare
  s public.sales;
  last public.sales;
  l jsonb;
  p jsonb;
  hash_lines jsonb := '[]';
  hash_payments jsonb := '[]';
begin
  -- Un seul ticket à la fois : numérotation continue et chaîne sans trou.
  perform pg_advisory_xact_lock(hashtext('caisse_gc_sales'));
  select * into last from public.sales order by number desc limit 1;

  s.number       := coalesce(last.number, 0) + 1;
  s.created_at   := clock_timestamp();
  s.seller_id    := p_seller_id;
  s.customer_id  := p_customer_id;
  s.total        := (select coalesce(sum((x->>'total')::bigint), 0) from jsonb_array_elements(lines) x);
  s.total_ht     := (select coalesce(sum((x->>'total_ht')::bigint), 0) from jsonb_array_elements(lines) x);
  s.discount     := p_discount;
  s.change_given := p_change;
  s.note         := nullif(trim(p_note), '');
  s.refund_of    := p_refund_of;
  s.coupon_code  := p_coupon_code;
  s.prev_hash    := coalesce(last.hash, repeat('0', 64));

  for l in select * from jsonb_array_elements(lines) loop
    hash_lines := hash_lines || jsonb_build_array(jsonb_build_array(
      l->>'label', (l->>'quantity')::int, (l->>'unit_price')::int, (l->>'discount')::int,
      (l->>'vat_rate')::int, (l->>'total')::int));
  end loop;
  for p in select * from jsonb_array_elements(payments) loop
    hash_payments := hash_payments || jsonb_build_array(jsonb_build_array(
      (p->>'payment_method_id')::bigint, (p->>'amount')::int));
  end loop;
  s.hash := caisse_private.sale_hash(s, hash_lines, hash_payments);

  insert into public.sales (number, created_at, seller_id, customer_id, total, total_ht, discount,
    change_given, note, refund_of, coupon_code, prev_hash, hash)
  values (s.number, s.created_at, s.seller_id, s.customer_id, s.total, s.total_ht, s.discount,
    s.change_given, s.note, s.refund_of, s.coupon_code, s.prev_hash, s.hash)
  returning id into s.id;

  for l in select * from jsonb_array_elements(lines) loop
    insert into public.sale_lines (sale_id, product_id, label, quantity, unit_price, discount, vat_rate, total, total_ht)
    values (s.id, (l->>'product_id')::bigint, l->>'label', (l->>'quantity')::int, (l->>'unit_price')::int,
      (l->>'discount')::int, (l->>'vat_rate')::int, (l->>'total')::int, (l->>'total_ht')::int);
    if l->>'product_id' is not null then
      update public.products set stock = stock - (l->>'quantity')::int
      where id = (l->>'product_id')::bigint and stock is not null;
    end if;
  end loop;
  for p in select * from jsonb_array_elements(payments) loop
    insert into public.sale_payments (sale_id, payment_method_id, amount)
    values (s.id, (p->>'payment_method_id')::bigint, (p->>'amount')::int);
  end loop;
  return s.id;
end $$;

-- Rapport de caisse sur une liste de tickets.
create function caisse_private.build_report(sale_ids bigint[])
returns jsonb language sql stable as $$
  with s as (select * from public.sales where id = any(sale_ids)),
  pay as (
    select pm.id, pm.name, pm.code, pm.gives_change, sum(sp.amount) as amount, count(*) as count
    from public.sale_payments sp join public.payment_methods pm on pm.id = sp.payment_method_id
    where sp.sale_id = any(sale_ids) group by pm.id order by pm.position
  )
  select jsonb_build_object(
    'sales_count',     (select count(*) from s where refund_of is null),
    'refunds_count',   (select count(*) from s where refund_of is not null),
    'first_sale',      (select min(number) from s),
    'last_sale',       (select max(number) from s),
    'period_start',    (select min(created_at) from s),
    'period_end',      (select max(created_at) from s),
    'total',           (select coalesce(sum(total), 0) from s),
    'total_ht',        (select coalesce(sum(total_ht), 0) from s),
    'refunds_total',   (select coalesce(sum(total), 0) from s where refund_of is not null),
    'change_given',    (select coalesce(sum(change_given), 0) from s),
    'discounts_total',
      (select coalesce(sum(case when s.refund_of is null then l.discount else -l.discount end), 0)
         from public.sale_lines l join s on s.id = l.sale_id)
      + (select coalesce(sum(case when refund_of is null then discount else -discount end), 0) from s),
    'by_vat', (select coalesce(jsonb_agg(v order by v.vat_rate desc), '[]') from (
        select vat_rate, sum(total) as ttc, sum(total_ht) as ht, sum(total) - sum(total_ht) as vat
        from public.sale_lines where sale_id = any(sale_ids) group by vat_rate) v),
    'by_payment', (select coalesce(jsonb_agg(pay), '[]') from pay),
    'by_seller', (select coalesce(jsonb_agg(x order by x.total desc), '[]') from (
        select s.seller_id, coalesce(se.name, 'Sans vendeur') as name, count(*) as count, sum(s.total) as total
        from s left join public.sellers se on se.id = s.seller_id group by s.seller_id, se.name) x),
    'by_category', (select coalesce(jsonb_agg(x order by x.total desc), '[]') from (
        select coalesce(c.name, 'Sans catégorie') as name, sum(l.quantity) as quantity, sum(l.total) as total
        from public.sale_lines l left join public.products p on p.id = l.product_id
        left join public.categories c on c.id = p.category_id
        where l.sale_id = any(sale_ids) group by c.id, c.name) x),
    'cash_expected',
      (select coalesce(sum(amount), 0) from pay where gives_change)
      - (select coalesce(sum(change_given), 0) from s)
  )
$$;

-- -----------------------------------------------------------------------------
-- Fonctions appelées par l'application (supabase.rpc('nom', {...}))
-- -----------------------------------------------------------------------------

-- Ticket complet : en-tête, lignes, paiements, avoir éventuel.
create function public.get_sale(p_sale_id bigint)
returns jsonb language sql stable security definer set search_path = public as $$
  select to_jsonb(s) || jsonb_build_object(
    'seller_name', se.name,
    'customer_name', nullif(trim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, '')), ''),
    'customer_email', c.email,
    'customer_address', c.address,
    'lines', (select coalesce(jsonb_agg(to_jsonb(l) order by l.id), '[]') from sale_lines l where l.sale_id = s.id),
    'payments', (select coalesce(jsonb_agg(jsonb_build_object(
        'payment_method_id', sp.payment_method_id, 'amount', sp.amount, 'name', pm.name,
        'code', pm.code, 'gives_change', pm.gives_change, 'is_account', pm.is_account) order by sp.id), '[]')
      from sale_payments sp join payment_methods pm on pm.id = sp.payment_method_id where sp.sale_id = s.id),
    'refunded_by', (select jsonb_build_object('id', r.id, 'number', r.number) from sales r where r.refund_of = s.id))
  from sales s
  left join sellers se on se.id = s.seller_id
  left join customers c on c.id = s.customer_id
  where s.id = p_sale_id
$$;

-- Enregistre une vente. Exemple de `sale` :
-- { "lines": [{"product_id": 3, "quantity": 2}, {"label": "Divers", "unit_price": 500, "vat_rate": 2000}],
--   "discount": 0, "coupon_code": "BIENVENUE10", "note": "...", "customer_id": null, "seller_id": 1,
--   "payments": [{"payment_method_id": 1, "amount": 1000}] }
create function public.create_sale(sale jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  raw jsonb;
  prod public.products;
  lines jsonb := '[]';
  line jsonb;
  qty int; unit_price int; vat int; disc int; label text; gross bigint;
  gross_total bigint := 0;
  manual_discount int := coalesce((sale->>'discount')::int, 0);
  coupon jsonb;
  global_discount bigint;
  shares bigint[];
  weights bigint[] := '{}';
  total bigint;
  change int;
  i int := 0;
  sale_id bigint;
begin
  if jsonb_typeof(sale->'lines') is distinct from 'array' or jsonb_array_length(sale->'lines') = 0 then
    perform caisse_private.fail('Le ticket ne contient aucun article.');
  end if;

  for raw in select * from jsonb_array_elements(sale->'lines') loop
    prod := null;
    if raw->>'product_id' is not null then
      select * into prod from products where id = (raw->>'product_id')::bigint;
      if not found then perform caisse_private.fail(format('Article %s introuvable.', raw->>'product_id')); end if;
    end if;
    qty        := coalesce((raw->>'quantity')::int, 1);
    unit_price := coalesce((raw->>'unit_price')::int, prod.price);
    vat        := coalesce((raw->>'vat_rate')::int, prod.vat_rate, 2000);
    label      := coalesce(raw->>'label', prod.name);
    disc       := coalesce((raw->>'discount')::int, 0);
    if qty = 0 then perform caisse_private.fail('Quantité invalide.'); end if;
    if label is null or trim(label) = '' then perform caisse_private.fail('Libellé manquant pour un article libre.'); end if;
    if unit_price is null or unit_price < 0 then perform caisse_private.fail('Prix invalide.'); end if;
    if disc < 0 then perform caisse_private.fail('Remise invalide.'); end if;
    gross := qty::bigint * unit_price;
    if disc > abs(gross) then perform caisse_private.fail('Remise supérieure au montant de la ligne.'); end if;
    gross := gross - sign(gross) * disc;
    gross_total := gross_total + gross;
    weights := weights || abs(gross);
    lines := lines || jsonb_build_array(jsonb_build_object(
      'product_id', prod.id, 'label', label, 'quantity', qty, 'unit_price', unit_price,
      'discount', disc, 'vat_rate', vat, 'gross', gross));
  end loop;

  -- Remise globale (manuelle + coupon), répartie au prorata pour la ventilation de TVA.
  if manual_discount < 0 then perform caisse_private.fail('Remise globale invalide.'); end if;
  if nullif(trim(sale->>'coupon_code'), '') is not null then
    coupon := caisse_private.resolve_coupon(sale->>'coupon_code', gross_total - manual_discount);
  end if;
  global_discount := manual_discount + coalesce((coupon->>'amount')::bigint, 0);
  if global_discount > abs(gross_total) then perform caisse_private.fail('Remise supérieure au total.'); end if;
  shares := caisse_private.allocate(global_discount, weights);

  total := 0;
  for line in select * from jsonb_array_elements(lines) loop
    i := i + 1;
    gross := (line->>'gross')::bigint - sign((line->>'gross')::bigint) * shares[i];
    total := total + gross;
    lines := jsonb_set(lines, array[(i - 1)::text], (line - 'gross') || jsonb_build_object(
      'total', gross, 'total_ht', caisse_private.ht_from_ttc(gross, (line->>'vat_rate')::int)));
  end loop;

  change := caisse_private.check_payments(sale->'payments', total, (sale->>'customer_id')::bigint);
  sale_id := caisse_private.insert_sale(lines, sale->'payments', global_discount::int, change,
    (sale->>'seller_id')::bigint, (sale->>'customer_id')::bigint, sale->>'note', null, coupon->>'code');
  return public.get_sale(sale_id);
end $$;

-- Annule un ticket en créant un avoir. Sans mode de paiement, rembourse par les
-- mêmes moyens que la vente (rendu monnaie déduit des espèces).
create function public.refund_sale(
  p_sale_id bigint, p_payment_method_id bigint default null,
  p_seller_id bigint default null, p_note text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  orig public.sales;
  lines jsonb;
  payments jsonb := '[]';
  change bigint;
  amount bigint;
  p record;
  refund_id bigint;
begin
  select * into orig from sales where id = p_sale_id;
  if not found then perform caisse_private.fail('Ticket introuvable.'); end if;
  if orig.refund_of is not null then perform caisse_private.fail('Impossible d''annuler un avoir.'); end if;
  if exists (select 1 from sales where refund_of = p_sale_id) then
    perform caisse_private.fail('Ce ticket a déjà été annulé.');
  end if;

  select jsonb_agg(jsonb_build_object(
    'product_id', product_id, 'label', label, 'quantity', -quantity, 'unit_price', unit_price,
    'discount', discount, 'vat_rate', vat_rate, 'total', -total, 'total_ht', -total_ht) order by id)
  into lines from sale_lines where sale_id = p_sale_id;

  if p_payment_method_id is not null then
    payments := jsonb_build_array(jsonb_build_object('payment_method_id', p_payment_method_id, 'amount', -orig.total));
  else
    change := orig.change_given;
    for p in
      select sp.payment_method_id, sp.amount, pm.gives_change
      from sale_payments sp join payment_methods pm on pm.id = sp.payment_method_id
      where sp.sale_id = p_sale_id order by sp.id
    loop
      amount := p.amount;
      if p.gives_change and change > 0 then
        amount := amount - least(change, amount);
        change := change - least(change, p.amount);
      end if;
      if amount <> 0 then
        payments := payments || jsonb_build_array(jsonb_build_object('payment_method_id', p.payment_method_id, 'amount', -amount));
      end if;
    end loop;
  end if;

  perform caisse_private.check_payments(payments, -orig.total, orig.customer_id);
  refund_id := caisse_private.insert_sale(lines, payments, orig.discount, 0, p_seller_id, orig.customer_id,
    coalesce(p_note, format('Annulation du ticket n°%s', orig.number)), orig.id, orig.coupon_code);
  insert into audit_log (action, details, seller_id)
  values ('sale.refund', jsonb_build_object('sale', orig.number, 'refund_id', refund_id), p_seller_id);
  return public.get_sale(refund_id);
end $$;

-- Vérifie un coupon avant encaissement (aperçu de la remise).
create function public.check_coupon(p_code text, p_total bigint)
returns jsonb language sql stable security definer set search_path = public as $$
  select caisse_private.resolve_coupon(p_code, p_total)
$$;

-- Rapport X : ventes non encore clôturées.
create function public.current_report()
returns jsonb language sql stable security definer set search_path = public as $$
  select caisse_private.build_report(coalesce(array_agg(id), '{}')) from sales where closure_id is null
$$;

-- Clôture Z : fige toutes les ventes non clôturées. Irréversible.
create function public.close_register(p_cash_counted integer default null, p_seller_id bigint default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  ids bigint[];
  report jsonb;
  prev public.closures;
  c public.closures;
begin
  perform pg_advisory_xact_lock(hashtext('caisse_gc_sales'));
  select array_agg(id order by number) into ids from sales where closure_id is null;
  if ids is null then perform caisse_private.fail('Aucune vente à clôturer.'); end if;
  report := caisse_private.build_report(ids);
  if p_cash_counted is not null then
    report := report || jsonb_build_object('cash_difference', p_cash_counted - (report->>'cash_expected')::bigint);
  end if;

  select * into prev from closures order by number desc limit 1;
  c.number       := coalesce(prev.number, 0) + 1;
  c.created_at   := clock_timestamp();
  c.first_sale   := (report->>'first_sale')::int;
  c.last_sale    := (report->>'last_sale')::int;
  c.sales_count  := (report->>'sales_count')::int;
  c.total        := (report->>'total')::bigint;
  c.total_ht     := (report->>'total_ht')::bigint;
  c.cash_counted := p_cash_counted;
  c.report       := report;
  c.grand_total  := coalesce(prev.grand_total, 0) + c.total;
  c.prev_hash    := coalesce(prev.hash, repeat('0', 64));
  c.hash := encode(extensions.digest(c.prev_hash || jsonb_build_object(
    'number', c.number, 'created_at', caisse_private.iso(c.created_at), 'total', c.total,
    'total_ht', c.total_ht, 'grand_total', c.grand_total, 'cash_counted', c.cash_counted,
    'report', c.report)::text, 'sha256'), 'hex');

  insert into closures (number, created_at, first_sale, last_sale, sales_count, total, total_ht,
    cash_counted, report, grand_total, prev_hash, hash)
  values (c.number, c.created_at, c.first_sale, c.last_sale, c.sales_count, c.total, c.total_ht,
    c.cash_counted, c.report, c.grand_total, c.prev_hash, c.hash)
  returning id into c.id;
  update sales set closure_id = c.id where id = any(ids);
  insert into audit_log (action, details, seller_id)
  values ('closure', jsonb_build_object('number', c.number, 'total', c.total), p_seller_id);
  return to_jsonb(c);
end $$;

-- Vérifie l'intégrité de la chaîne des tickets.
create function public.verify_sales_chain()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  prev text := repeat('0', 64);
  s public.sales;
  n int := 0;
begin
  for s in select * from sales order by number loop
    n := n + 1;
    if s.prev_hash <> prev or s.hash <> caisse_private.sale_hash(s,
        caisse_private.stored_lines(s.id), caisse_private.stored_payments(s.id)) then
      return jsonb_build_object('ok', false, 'count', n, 'broken_at', s.number);
    end if;
    prev := s.hash;
  end loop;
  return jsonb_build_object('ok', true, 'count', n);
end $$;

-- Compte client : solde (positif = le client doit).
create function public.customer_balance(p_customer_id bigint)
returns bigint language sql stable security definer set search_path = public as $$
  select coalesce(sum(sp.amount), 0)
  from sale_payments sp
  join payment_methods pm on pm.id = sp.payment_method_id and pm.is_account
  join sales s on s.id = sp.sale_id
  where s.customer_id = p_customer_id
$$;

-- Règlement d'un compte client : ticket à 0 € (+X sur le mode choisi, -X sur le compte).
create function public.settle_customer_account(
  p_customer_id bigint, p_amount integer, p_payment_method_id bigint, p_seller_id bigint default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  account_id bigint;
begin
  if p_amount is null or p_amount <= 0 then perform caisse_private.fail('Montant invalide.'); end if;
  select id into account_id from payment_methods where is_account and active order by position limit 1;
  if account_id is null then perform caisse_private.fail('Aucun mode de paiement « compte client » actif.'); end if;
  return public.create_sale(jsonb_build_object(
    'customer_id', p_customer_id,
    'seller_id', p_seller_id,
    'note', 'Règlement de compte client',
    'lines', jsonb_build_array(jsonb_build_object('label', 'Règlement compte client', 'unit_price', 0, 'vat_rate', 0)),
    'payments', jsonb_build_array(
      jsonb_build_object('payment_method_id', p_payment_method_id, 'amount', p_amount),
      jsonb_build_object('payment_method_id', account_id, 'amount', -p_amount))));
end $$;

-- Vendeurs : définition et vérification du code PIN.
create function public.set_seller_pin(p_seller_id bigint, p_pin text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_pin is null or p_pin = '' then
    delete from seller_pins where seller_id = p_seller_id;
  else
    insert into seller_pins (seller_id, pin_hash)
    values (p_seller_id, extensions.crypt(p_pin, extensions.gen_salt('bf')))
    on conflict (seller_id) do update set pin_hash = excluded.pin_hash;
  end if;
end $$;

create function public.seller_login(p_seller_id bigint, p_pin text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s public.sellers;
  h text;
begin
  select * into s from sellers where id = p_seller_id and active;
  if not found then perform caisse_private.fail('Vendeur inconnu.'); end if;
  select pin_hash into h from seller_pins where seller_id = s.id;
  if h is not null and (p_pin is null or extensions.crypt(p_pin, h) <> h) then
    perform caisse_private.fail('Code vendeur incorrect.');
  end if;
  insert into audit_log (action, seller_id) values ('login', s.id);
  return jsonb_build_object('id', s.id, 'name', s.name, 'has_pin', h is not null);
end $$;

-- Seuls les utilisateurs connectés peuvent appeler les fonctions de la caisse.
do $$
declare f text;
begin
  foreach f in array array[
    'get_sale(bigint)', 'create_sale(jsonb)', 'refund_sale(bigint, bigint, bigint, text)',
    'check_coupon(text, bigint)', 'current_report()', 'close_register(integer, bigint)',
    'verify_sales_chain()', 'customer_balance(bigint)',
    'settle_customer_account(bigint, integer, bigint, bigint)',
    'set_seller_pin(bigint, text)', 'seller_login(bigint, text)'
  ] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- -----------------------------------------------------------------------------
-- Valeurs par défaut
-- -----------------------------------------------------------------------------

insert into public.settings (key, value) values
  ('shop_name', 'Ma boutique'), ('shop_address', ''), ('shop_siret', ''), ('shop_vat_number', ''),
  ('shop_phone', ''), ('shop_email', ''), ('shop_website', ''), ('ticket_header', ''),
  ('ticket_footer', 'Merci de votre visite !'), ('currency', 'EUR')
on conflict (key) do nothing;

insert into public.vat_rates (label, rate) values
  ('Taux normal 20 %', 2000), ('Taux intermédiaire 10 %', 1000), ('Taux réduit 5,5 %', 550),
  ('Taux particulier 2,1 %', 210), ('Exonéré 0 %', 0)
on conflict (rate) do nothing;

insert into public.payment_methods (name, code, gives_change, is_account, position) values
  ('Espèces', 'CASH', true, false, 0),
  ('Carte Bleue', 'CARD', false, false, 1),
  ('Chèque', 'CHECK', false, false, 2),
  ('Virement', 'TRANSFER', false, false, 3),
  ('Compte client', 'ACCOUNT', false, true, 4)
on conflict (code) do nothing;
