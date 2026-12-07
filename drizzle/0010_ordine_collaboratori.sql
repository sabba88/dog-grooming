-- Ordine dei collaboratori deciso a mano (punti 1 e 2 di Maurizio, 12/2026).
-- Finora le colonne dell'agenda e le tendine uscivano in ordine alfabetico, che
-- non e' l'ordine in cui lavorano.
--
-- Additiva e ripetibile: si puo' eseguire a mano. `drizzle-kit push` produce la
-- stessa colonna ma NON il riempimento qui sotto, e senza quello tutti
-- resterebbero a 0, cioe' di nuovo in ordine alfabetico a pari merito.

ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "sort_order" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint

-- Si parte dall'ordine alfabetico di adesso, un conteggio per ogni tenant: cosi'
-- il giorno in cui la colonna arriva non cambia niente a video, e l'ordine
-- diventa quello che decide lui, quando lo decide. Solo le righe ancora a 0,
-- perche' rieseguendola non deve cancellare un ordine gia' scelto.
WITH ordinati AS (
  SELECT "id", row_number() OVER (PARTITION BY "tenant_id" ORDER BY "name") AS n
  FROM "users"
)
UPDATE "users" u
SET "sort_order" = o.n
FROM ordinati o
WHERE u."id" = o."id" AND u."sort_order" = 0;
