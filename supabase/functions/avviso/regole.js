// Decide cosa scrivere nell'avviso serale. Le date sono testi AAAA-MM-GG; i conti si fanno in UTC per evitare l'ora legale.
const D = s => new Date(s + 'T00:00:00Z');
const iso = d => d.toISOString().slice(0, 10);
export const piuGiorni = (s, n) => { const d = D(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
export const giorniTra = (a, b) => Math.round((D(b) - D(a)) / 864e5);
export const piuMesi = (s, n) => {
  const [y, m, g] = s.split('-').map(Number), ultimo = new Date(Date.UTC(y, m + n, 0)).getUTCDate();
  return iso(new Date(Date.UTC(y, m - 1 + n, Math.min(g, ultimo))));
};
const lunedi = s => piuGiorni(s, -((D(s).getUTCDay() + 6) % 7));
const NOMI = { organico: 'umido', carta: 'carta', plastica: 'plastica', vetro: 'vetro', secco: 'indifferenziata', verde: 'sfalci e verde', altro: 'altro' };

export function ritiri(dati, giorno) {
  const ecc = dati.giri?.[giorno];
  if (ecc) return (ecc.types || []).filter(t => NOMI[t]);
  return Object.keys(NOMI).filter(t => {
    const r = dati.bins?.[t];
    return r && (r.days || []).includes(D(giorno).getUTCDay()) &&
      (r.every !== 2 || !r.anchor || Math.abs(giorniTra(lunedi(r.anchor), lunedi(giorno)) / 7) % 2 === 0);
  });
}
export function cade(e, g) {
  if (!e.date || g < e.date) return false;
  if (!e.rep) return g <= (e.end || e.date);
  if (e.end && g > e.end) return false;
  const n = giorniTra(e.date, g);
  if (e.rep === 'w') return n % 7 === 0;
  if (e.rep === 'w2') return n % 14 === 0;
  if (e.rep === 'y' && g.slice(5, 7) !== e.date.slice(5, 7)) return false;
  const [y, m] = g.split('-').map(Number), ultimo = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return +g.slice(8) === Math.min(+e.date.slice(8), ultimo);
}
const e = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' e ' + a.at(-1);
const euro = c => (c / 100).toLocaleString('it-IT', { style: 'currency', currency: 'EUR' });

// Restituisce il testo dell'avviso, oppure '' se non c'e' niente da dire.
export function avviso(dati, oggi) {
  const domani = piuGiorni(oggi, 1), righe = [], val = c => Object.values(dati[c] || {});
  const mattina = dati.settings?.casa?.when === 'mattina', r = ritiri(dati, domani).map(t => NOMI[t]);
  if (r.length) righe.push((mattina ? 'Domattina fuori: ' : 'Stasera fuori: ') + e(r) + (mattina ? '' : ' (dalle 20)') + (domani > '2027-10-31' ? ', giorno non confermato' : ''));
  const boll = (q, prima) => val('bills').filter(b => !b.paid && b.due === q).forEach(b => righe.push(`${prima} ${b.cat} ${b.est ? 'circa ' : ''}${euro(b.cents)}`));
  boll(piuGiorni(oggi, -1), 'Scaduta ieri:');
  boll(oggi, 'Scade oggi:');
  boll(domani, 'Scade domani:');
  boll(piuGiorni(oggi, 3), 'Scade tra 3 giorni:');
  val('events').filter(x => cade(x, domani)).sort((a, b) => (a.time || '').localeCompare(b.time || ''))
    .forEach(x => righe.push(`Domani${x.time ? ' alle ' + x.time : ''}: ${x.title}`));
  val('care').forEach(c => {
    const p = c.last && c.every ? piuMesi(c.last, +c.every) : '';
    if (p === domani) righe.push(`Domani: ${c.title}`);
    if (p === piuGiorni(oggi, 7)) righe.push(`Tra una settimana: ${c.title}`);
  });
  if (oggi >= '2027-10-15' && oggi <= '2027-10-31' && D(oggi).getUTCDay() === 0) righe.push('Il calendario dei rifiuti finisce il 31 ottobre: va aggiornato');
  const t = righe.join('\n');
  return t.length > 900 ? t.slice(0, 897) + '...' : t;
}
