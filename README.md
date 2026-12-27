# Casa nostra

App di casa per due persone: bollette con foto e PDF, calendario con raccolta rifiuti ed eventi, mappa della casa, spesa e manutenzioni. Si installa sul telefono e avvisa la sera prima.

- `docs/`: l'app, pubblicata con GitHub Pages
- `supabase/setup.sql`: database, regole di accesso e archivio dei file
- `supabase/functions/avviso/`: l'avviso serale
- `supabase/notifiche.sql`: l'orario dell'avviso, alle 18:30 italiane

Il codice è pubblico, i dati no: stanno in Supabase e li vedono solo i due utenti autorizzati (tabella `membri`).

## Messa in funzione

1. **Supabase, utenti**: Authentication > Users > Add user, uno per persona. In Authentication > Sign In / Providers spegni "Allow new users to sign up".
2. **Supabase, database**: esegui `supabase/setup.sql`. Va rieseguito se si aggiunge la seconda persona dopo.
3. **Supabase, notifiche**: pubblica la funzione `avviso` senza verifica JWT (i controlli li fa lei), poi esegui `supabase/notifiche.sql`.
4. **GitHub**: Settings > Pages > Deploy from a branch > `main`, cartella `/docs`.
5. **Telefono**: su iPhone apri l'app in Safari e aggiungila alla schermata Home, altrimenti le notifiche non arrivano. Poi "Attiva le notifiche".

## Da ricordare

- Il calendario dei rifiuti inserito vale fino al 31 ottobre 2027.
- In `docs/config.js` va solo la chiave *publishable*. Mai la chiave segreta.
- `docs/vendor/supabase.js` è `@supabase/supabase-js` 2.120.1 (licenza MIT).

Prove: `npm test`
