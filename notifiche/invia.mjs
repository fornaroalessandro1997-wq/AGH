// Manda l'avviso serale ai telefoni registrati. Gira su GitHub Actions.
// ATTENZIONE: il registro di un repository pubblico e' pubblico. Non stampare mai testi, importi, indirizzi o errori completi.
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import webpush from 'web-push';
import { avviso } from './regole.mjs';

const fine = (m, codice = 0) => { console.log(m); process.exit(codice); };
const ok = async (cosa, q) => { const r = await q; if (r.error) fine(`Errore: ${cosa} (${r.error.code || 'rete'})`, 1); return r.data; };

const prova = process.env.PROVA === 'true';
// Finche' il collegamento non e' completo, gli avvii a orario finiscono senza errore; la prova invece lo segnala.
const url = readFileSync(new URL('../docs/config.js', import.meta.url), 'utf8').match(/url:\s*'([^']*)'/)?.[1];
const segreta = process.env.SUPABASE_SECRET_KEY;
if (!url) fine('Manca l’indirizzo Supabase in docs/config.js', prova ? 1 : 0);
if (!segreta) fine('Manca il secret SUPABASE_SECRET_KEY nelle impostazioni del repository', prova ? 1 : 0);
const sb = createClient(url, segreta, { auth: { persistSession: false, autoRefreshToken: false } });

// Le chiavi per firmare le notifiche nascono al primo avvio e restano nel database.
let seg = await ok('lettura chiavi', sb.from('push_segreta').select('chiave').maybeSingle());
let pub = await ok('lettura chiavi', sb.from('push_pubblica').select('chiave').maybeSingle());
if (!seg || !pub) {
  const k = webpush.generateVAPIDKeys();
  await ok('salvataggio chiavi', sb.from('push_segreta').upsert({ uno: 1, chiave: k.privateKey }));
  await ok('salvataggio chiavi', sb.from('push_pubblica').upsert({ uno: 1, chiave: k.publicKey }));
  seg = { chiave: k.privateKey }; pub = { chiave: k.publicKey };
  console.log('Chiavi delle notifiche create');
}
webpush.setVapidDetails('https://github.com', pub.chiave, seg.chiave);

const ora = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map(p => [p.type, p.value]));
const oggi = `${ora.year}-${ora.month}-${ora.day}`;
if (!prova && +ora.hour < 18) fine('Troppo presto: ci pensa il prossimo avvio');

const dati = {};
for (let da = 0; ; da += 1000) {
  const r = await ok('lettura dati', sb.from('docs').select('coll,id,data').in('coll', ['settings', 'bins', 'giri', 'bills', 'events', 'care']).order('coll').order('id').range(da, da + 999));
  for (const x of r) (dati[x.coll] ??= {})[x.id] = x.data;
  if (r.length < 1000) break;
}
let testo = avviso(dati, oggi);
if (prova) testo = 'Prova: ' + (testo || 'niente per stasera');
if (!testo) fine('Niente da avvisare');

const subs = await ok('lettura telefoni', sb.from('push_subs').select('endpoint,dati'));
if (!subs.length) fine('Nessun telefono registrato');
if (!prova) {
  const { error } = await sb.from('avvisi').insert({ giorno: oggi });
  if (error?.code === '23505') fine('Avviso di oggi già mandato');
  if (error) fine('Errore: registro avvisi', 1);
}
let mandati = 0, persi = 0;
for (const s of subs) {
  try {
    await webpush.sendNotification(s.dati, JSON.stringify({ titolo: 'Casa nostra', testo }), { TTL: 4 * 3600, urgency: 'high' });
    mandati++;
  } catch (x) {
    if (x.statusCode === 404 || x.statusCode === 410) await sb.from('push_subs').delete().eq('endpoint', s.endpoint);
    else persi++;
    console.log(`Un telefono non raggiunto (${x.statusCode || 'rete'})`);
  }
}
if (!mandati && persi && !prova) await sb.from('avvisi').delete().eq('giorno', oggi);
fine(`Mandati: ${mandati} su ${subs.length}`, !mandati && persi ? 1 : 0);
