# Casa nostra

App di casa per due persone: bollette con foto e PDF, calendario con raccolta rifiuti ed eventi, mappa della casa, spesa e manutenzioni. Si installa sul telefono e avvisa la sera prima.

- `docs/`: l'app, pubblicata con GitHub Pages
- `supabase/setup.sql`: database, regole di accesso e archivio dei file
- `notifiche/`: l'avviso serale, avviato da GitHub Actions verso le 18:23 (GitHub può ritardare)

Il codice è pubblico, i dati no: stanno in Supabase e li vedono solo i due utenti autorizzati.

## Messa in funzione

1. **Supabase, utenti**: Authentication > Users > Add user, uno per persona, con "Auto Confirm User" attivo. In Authentication > Sign In / Providers spegni "Allow new users to sign up".
2. **Supabase, database**: SQL Editor, incolla tutto `supabase/setup.sql`, Run.
3. **Collegamento**: metti in `docs/config.js` il Project URL e la chiave *publishable*. Mai la chiave segreta.
4. **GitHub, app**: Settings > Pages > Deploy from a branch > `main`, cartella `/docs`.
5. **GitHub, chiave segreta**: Settings > Secrets and variables > Actions > New repository secret, nome `SUPABASE_SECRET_KEY`, valore la *secret key* di Supabase.
6. **Notifiche**: Actions > Avviso serale > Run workflow, una volta. Poi nell'app installata: Attiva le notifiche.

Su iPhone l'app va aperta in Safari e aggiunta alla schermata Home, altrimenti le notifiche non arrivano.

## Da ricordare

- Il calendario dei rifiuti inserito vale fino al 31 ottobre 2027.
- Il registro delle Actions è pubblico: `notifiche/invia.mjs` non deve mai stampare i dati di casa.
- `docs/vendor/supabase.js` è `@supabase/supabase-js` 2.120.1 (licenza MIT).

Prove: `cd notifiche && npm ci && npm test`
