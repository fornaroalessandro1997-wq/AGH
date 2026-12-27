import test from 'node:test';
import assert from 'node:assert/strict';
import { ritiri, cade, avviso, piuMesi } from '../supabase/functions/avviso/regole.js';
import { readFileSync } from 'node:fs';
const dati = {};
for (const [, c, i, j] of readFileSync(new URL('../supabase/setup.sql', import.meta.url), 'utf8').matchAll(/\('(bins|giri)','([^']+)','(\{[^']*\})'\)/g)) (dati[c] ??= {})[i] = JSON.parse(j);

test('ritiri del calendario ufficiale', () => {
  const casi = { '2026-12-28': ['organico'], '2026-12-30': ['plastica'], '2027-01-01': [], '2027-01-02': ['vetro', 'secco'], '2027-01-05': ['carta'], '2027-01-12': [], '2027-03-28': [], '2027-03-30': ['carta'], '2027-04-07': ['plastica'], '2027-06-19': ['vetro'], '2027-08-28': ['vetro'], '2027-10-26': ['carta'], '2027-10-28': [], '2027-10-29': ['organico'], '2027-10-30': ['secco'] };
  for (const [g, t] of Object.entries(casi)) assert.deepEqual(ritiri(dati, g), t, g);
});
test('eventi e mesi corti', () => {
  assert.ok(cade({ date: '2027-01-31', rep: 'm' }, '2027-02-28'));
  assert.ok(!cade({ date: '2027-01-31', rep: 'm' }, '2027-03-30'));
  assert.ok(cade({ date: '2027-01-04', rep: 'w2' }, '2027-01-18'));
  assert.ok(!cade({ date: '2027-01-04', rep: 'w2' }, '2027-01-11'));
  assert.ok(cade({ date: '2027-08-01', end: '2027-08-10' }, '2027-08-10'));
  assert.ok(cade({ date: '2024-02-29', rep: 'y' }, '2027-02-28'));
  assert.equal(piuMesi('2026-08-31', 6), '2027-02-28');
});
test('testo dell’avviso', () => {
  const d = { ...dati, bills: { a: { cat: 'Luce', cents: 8450, due: '2026-12-28' }, b: { cat: 'Gas', cents: 1, due: '2026-12-28', paid: true } }, events: { x: { title: 'Dentista', date: '2026-12-28', time: '18:00' } } };
  assert.equal(avviso(d, '2026-12-27').replace(/\u00a0/g, ' '), 'Stasera fuori: umido (dalle 20)\nScade domani: Luce 84,50 €\nDomani alle 18:00: Dentista');
  assert.equal(avviso(dati, '2026-12-26'), '');
});
