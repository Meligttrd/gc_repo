# gc_repo – Caisse GC

Caisse enregistreuse sur mesure pour GC : application web **Next.js** (TypeScript, Tailwind) avec une base de données **Supabase**.

> ⚠️ **NF525** : en France, un commerçant assujetti à la TVA doit utiliser un logiciel de caisse **certifié**. Cette caisse en reprend les mécanismes (tickets inaltérables et chaînés, clôtures Z avec cumul perpétuel), mais elle n'est pas certifiée. Gardez votre caisse certifiée actuelle pour l'encaissement réel.

## État d'avancement

- [x] Projet Next.js et connexion Supabase préparée
- [x] **Base de données** : tables, sécurité et fonctions de caisse (`supabase/`)
- [ ] Connexion des utilisateurs (Supabase Auth)
- [ ] Écran de caisse
- [ ] Tickets, avoirs, factures
- [ ] Clôture X / Z
- [ ] Gestion : articles, catégories, clients, coupons, vendeurs, paramètres
- [ ] Statistiques

## Base de données Supabase

### Installer le schéma (une seule fois)

1. Dans Supabase, ouvrez le projet **projet_gc** → **SQL Editor** → **New query**.
2. Copiez tout le contenu de [`supabase/migrations/20261127000000_schema_caisse.sql`](supabase/migrations/20261127000000_schema_caisse.sql), collez-le, puis cliquez sur **Run**.
3. Facultatif : faites de même avec [`supabase/seed.sql`](supabase/seed.sql) pour charger des données de démonstration (vendeur « Gérant », PIN 1234).
4. Dans **Authentication → Users → Add user**, créez le compte qui se connectera à la caisse (email et mot de passe).

Le schéma ne s'exécute qu'une fois : l'exécuter une seconde fois provoque une erreur (« already exists ») sans rien abîmer.

### Ce que contient le schéma

| Élément | Rôle |
|---|---|
| Référentiels | `categories`, `products`, `customers`, `sellers`, `payment_methods`, `coupons`, `vat_rates`, `settings` |
| Données fiscales | `sales`, `sale_lines`, `sale_payments`, `closures`, `audit_log` : **lecture seule** depuis l'application, impossibles à modifier ou supprimer (déclencheurs), chaque ticket chaîné au précédent par une empreinte SHA-256 |
| Sécurité | Row Level Security partout : seuls les utilisateurs connectés accèdent aux données ; codes PIN des vendeurs hachés et illisibles |
| Fonctions (`supabase.rpc`) | `create_sale`, `refund_sale`, `get_sale`, `check_coupon`, `current_report` (X), `close_register` (Z), `verify_sales_chain`, `customer_balance`, `settle_customer_account`, `set_seller_pin`, `seller_login` |

Conventions : montants en **centimes**, taux de TVA en **points de base** (`2000` = 20 %), prix saisis **TTC**.

Exemple d'enregistrement d'une vente depuis l'application :

```ts
const { data: sale, error } = await supabase.rpc("create_sale", {
  sale: {
    lines: [{ product_id: 3, quantity: 2 }, { product_id: 8, discount: 120 }], // remise = prix : article offert
    coupon_code: "BIENVENUE10",
    note: "Sans sucre",
    seller_id: 1,
    payments: [{ payment_method_id: 1, amount: 1000 }, { payment_method_id: 2, amount: 250 }],
  },
});
```

### Tests

`supabase/tests/caisse_test.sql` vérifie ventes, remises, coupons, paiements mixtes, compte client, avoirs, clôture Z, codes PIN et sécurité. Il s'exécute dans une transaction annulée : il ne laisse aucune donnée. Il se termine par « Tous les tests sont passés ».

## Lancer l'application en local

```bash
npm install
cp .env.example .env.local   # puis renseignez l'URL et la clé publique Supabase
npm run dev                  # http://localhost:3000
```

L'URL et la clé publique (*publishable key*) se trouvent dans Supabase → **Project Settings → API Keys / Data API**.
