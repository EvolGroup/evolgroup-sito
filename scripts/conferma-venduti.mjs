// Conferma degli annunci usciti da Getrix rispondendo all'email di avviso (= commento sulla issue GitHub).
// Uso nel workflow: COMMENTO="..." AVVISO="testo della issue" node scripts/conferma-venduti.mjs
// Risposte capite (una per riga, maiuscole indifferenti):
//   venduto | affittato | nascondi      -> vale per tutti gli annunci dell'avviso ancora da confermare
//   ok | confermo | sì                  -> applica a tutti la proposta automatica
//   GUANELLA4 venduto                   -> solo per quel riferimento
// Scrive l'esito in esito.md (per il commento di risposta) e stampa "cambiato=si|no" e "aperti=N".
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const FILE = path.join(ROOT, 'data/venduti.json');

const STATI = [
  [/^(vendut[oaie]|venduto|vendita)$/, 'venduto'],
  [/^(affittat[oaie]|affitto|locato|locata)$/, 'affittato'],
  [/^(nascondi|nascost[oaie]|elimina|cancella|togli|rimuovi)$/, 'nascondi'],
];
const CONFERMA = /^(ok|okay|confermo|confermato|confermati|si|sì|va bene|tutto ok)$/;

// testo scritto dall'utente, senza la parte citata dell'email originale
function pulisci(t) {
  const out = [];
  for (const riga of String(t || '').replace(/\r/g, '').split('\n')) {
    if (/^\s*>/.test(riga)) continue;
    if (/^\s*(On|Il|Le|Am|El)\b.*(wrote|scritto|écrit|schrieb|escribió)\s*:?\s*$/i.test(riga)) break;
    if (/^\s*-{2,}\s*$/.test(riga) || /^\s*(Inviato da|Sent from)\b/i.test(riga)) break;
    out.push(riga);
  }
  return out.join('\n').trim();
}

const parole = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9.\s]/g, ' ').split(/\s+/).filter(Boolean);
const statoDi = (w) => { for (const [re, s] of STATI) if (re.test(w)) return s; return null; };

export function interpreta(commento, rifAvviso) {
  const testo = pulisci(commento);
  const rifs = rifAvviso.map((r) => r.toLowerCase());
  const scelte = {}; let globale = null;
  for (const riga of testo.split('\n')) {
    const w = parole(riga); if (!w.length) continue;
    const rigaNorm = w.join(' ');
    const stato = w.map(statoDi).find(Boolean) || (CONFERMA.test(rigaNorm) || w.some((x) => CONFERMA.test(x)) ? 'proposta' : null);
    if (!stato) continue;
    const trovati = rifs.filter((r) => w.includes(r));
    if (trovati.length) trovati.forEach((r) => { scelte[r] = stato; });
    else if (!globale) globale = stato;
  }
  if (globale) rifs.forEach((r) => { if (!scelte[r]) scelte[r] = globale; });
  return { testo, scelte };
}

function main() {
  const avviso = process.env.AVVISO || '';
  const rifAvviso = [...avviso.matchAll(/rif\.\s*([A-Za-z0-9._-]+)/g)].map((m) => m[1].replace(/\.$/, ''));
  const raw = fs.readFileSync(FILE, 'utf8');
  const dati = JSON.parse(raw);
  const { testo, scelte } = interpreta(process.env.COMMENTO || '', rifAvviso);
  const fatti = [], gia = [];
  for (const v of dati.immobili) {
    const k = (v.rif || '').toLowerCase();
    if (!scelte[k]) continue;
    if (v.stato !== 'da confermare') { gia.push(`${v.rif} (già ${v.stato})`); continue; }
    v.stato = scelte[k] === 'proposta' ? (v.proposta || 'venduto') : scelte[k];
    fatti.push(`• ${v.rif} – ${[v.indirizzo, v.comune].filter(Boolean).join(', ')} → **${v.stato}**`);
  }
  const aperti = dati.immobili.filter((v) => v.stato === 'da confermare' && rifAvviso.some((r) => r.toLowerCase() === (v.rif || '').toLowerCase()));
  if (fatti.length) {
    const nuovo = JSON.stringify(dati, null, 1) + (raw.endsWith('\n') ? '\n' : '');
    fs.writeFileSync(FILE, nuovo);
  }
  const esito = [];
  if (fatti.length) esito.push('Fatto, il sito si aggiorna in pochi minuti:', ...fatti);
  if (gia.length) esito.push('', 'Nessuna modifica per: ' + gia.join(', '));
  const ignoti = Object.keys(scelte).filter((k) => !dati.immobili.some((v) => (v.rif || '').toLowerCase() === k));
  if (!fatti.length && !gia.length) esito.push(ignoti.length ? `Nessun annuncio da confermare con riferimento ${ignoti.map((k) => k.toUpperCase()).join(', ')}: controlla il riferimento nell’email.` : testo ? `Non ho capito la risposta «${testo.slice(0, 120)}».` : 'Risposta vuota.');
  if (aperti.length) esito.push('', 'Ancora da confermare: ' + aperti.map((v) => v.rif).join(', '),
    'Rispondi a questa email con «venduto», «affittato» o «nascondi» (vale per tutti), oppure una riga per immobile, ad esempio «' + aperti[0].rif + ' venduto».');
  else if (fatti.length) esito.push('', 'Tutti gli annunci di questo avviso sono sistemati: chiudo l’avviso.');
  fs.writeFileSync(path.join(ROOT, 'esito.md'), esito.join('\n') + '\n');
  console.log(esito.join('\n'));
  const out = process.env.GITHUB_OUTPUT;
  const righe = `cambiato=${fatti.length ? 'si' : 'no'}\naperti=${aperti.length}\n`;
  if (out) fs.appendFileSync(out, righe); else process.stdout.write(righe);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) main();
