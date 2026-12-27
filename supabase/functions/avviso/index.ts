// Avviso serale di Casa nostra. Lo chiama il database a orario (vedi supabase/notifiche.sql),
// oppure una persona autorizzata dall'app per mandare una prova ai propri telefoni.
// Non scrivere mai nei registri testi, importi o indirizzi.
import { createClient } from 'npm:@supabase/supabase-js@2.120.1';
import webpush from 'npm:web-push@3.6.7';
import { avviso } from './regole.js';

const env = (k: string) => Deno.env.get(k) ?? '';
const segreta = env('SUPABASE_SERVICE_ROLE_KEY') || (JSON.parse(env('SUPABASE_SECRET_KEYS') || '{}').default ?? '');
const sb = createClient(env('SUPABASE_URL'), segreta, { auth: { persistSession: false, autoRefreshToken: false } });
const SOGGETTO = 'https://github.com/fornaroalessandro1997-wq/AGH';
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type', 'access-control-allow-methods': 'POST' };
const rispondi = (stato: number, corpo: unknown) => new Response(JSON.stringify(corpo), { status: stato, headers: { ...cors, 'content-type': 'application/json' } });
const ok = async (q: any) => { const r = await q; if (r.error) throw new Error('db ' + (r.error.code || '')); return r.data; };

async function chiavi() {
  let seg = await ok(sb.from('push_segreta').select('chiave').maybeSingle());
  let pub = await ok(sb.from('push_pubblica').select('chiave').maybeSingle());
  if (!seg || !pub) {
    const k = webpush.generateVAPIDKeys();
    await ok(sb.from('push_segreta').upsert({ uno: 1, chiave: k.privateKey }));
    await ok(sb.from('push_pubblica').upsert({ uno: 1, chiave: k.publicKey }));
    seg = { chiave: k.privateKey }; pub = { chiave: k.publicKey };
  }
  return { subject: SOGGETTO, publicKey: pub.chiave, privateKey: seg.chiave };
}
async function leggi() {
  const dati: Record<string, Record<string, any>> = {};
  for (let da = 0; ; da += 1000) {
    const r = await ok(sb.from('docs').select('coll,id,data').in('coll', ['settings', 'bins', 'giri', 'bills', 'events', 'care']).order('coll').order('id').range(da, da + 999));
    for (const x of r) (dati[x.coll] ??= {})[x.id] = x.data;
    if (r.length < 1000) return dati;
  }
}
async function manda(subs: any[], testo: string, vapidDetails: any) {
  let mandati = 0, persi = 0;
  for (const s of subs) {
    try {
      const d = webpush.generateRequestDetails(s.dati, JSON.stringify({ titolo: 'Casa nostra', testo }), { vapidDetails, TTL: 4 * 3600, urgency: 'high' });
      const h = { ...d.headers } as Record<string, string>;
      delete h['Content-Length'];
      const r = await fetch(d.endpoint, { method: 'POST', headers: h, body: d.body, signal: AbortSignal.timeout(15000) });
      await r.body?.cancel();
      if (r.ok) mandati++;
      else if (r.status === 404 || r.status === 410) await sb.from('push_subs').delete().eq('endpoint', s.endpoint);
      else { persi++; console.log('telefono non raggiunto', r.status); }
    } catch { persi++; console.log('telefono non raggiunto'); }
  }
  return { mandati, persi };
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return rispondi(405, { esito: 'metodo' });
  try {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map(x => [x.type, x.value]));
    const oggi = `${p.year}-${p.month}-${p.day}`;

    const segno = req.headers.get('x-casa-orario');
    if (segno) {
      if (await ok(sb.rpc('verifica_orario', { p_segno: segno })) !== true) return rispondi(401, { esito: 'no' });
      const k = await chiavi();
      if (+p.hour !== 18) return rispondi(200, { esito: 'fuori orario' });
      const testo = avviso(await leggi(), oggi);
      if (!testo) return rispondi(200, { esito: 'niente da avvisare' });
      const subs = await ok(sb.from('push_subs').select('endpoint,dati'));
      if (!subs.length) return rispondi(200, { esito: 'nessun telefono' });
      const { error } = await sb.from('avvisi').insert({ giorno: oggi });
      if (error?.code === '23505') return rispondi(200, { esito: 'già mandato' });
      if (error) throw new Error('db ' + error.code);
      const r = await manda(subs, testo, k);
      if (!r.mandati && r.persi) await sb.from('avvisi').delete().eq('giorno', oggi);
      return rispondi(200, r);
    }

    const { data: { user } } = await sb.auth.getUser((req.headers.get('authorization') || '').replace(/^Bearer\s+/i, ''));
    if (!user || !await ok(sb.from('membri').select('user_id').eq('user_id', user.id).maybeSingle())) return rispondi(401, { esito: 'no' });
    const subs = await ok(sb.from('push_subs').select('endpoint,dati').eq('user_id', user.id));
    return rispondi(200, await manda(subs, 'Prova. ' + (avviso(await leggi(), oggi) || 'Per stasera niente da ricordare.'), await chiavi()));
  } catch (e) {
    console.log('errore', e instanceof Error && e.message.startsWith('db ') ? e.message : 'imprevisto');
    return rispondi(500, { esito: 'errore' });
  }
});
