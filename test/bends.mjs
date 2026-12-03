// Where rappers bend a word away from the dictionary, measured on MCFlow (Condit-Schultz 2016, Empirical
// Musicology Review). Its **ipa spine started as dictionary output and was corrected by ear to each rapper's
// delivery, so where it differs from the reading the engine chose, the rapper bent the word (or the
// transcriber heard it so). The engine reads only the dictionary: a rhyme that lives in a bend is one it
// cannot see.
//   1. MCFlow's vowel symbols, mapped to CMU vowels by majority over stressed syllables of words with one
//      CMU reading and as many syllables as MCFlow gives them.
//   2. Bends: aligned syllables whose performed vowel (mapped) differs from the engine's reading.
//   3. Of the rhyme pairs MCFlow marks that the engine misses, how many a bend explains.
// MCFlow holds lyrics and has no license: it is downloaded into .cache/ (gitignored) and never committed,
// and this prints single words, never lines.
//   npm run bends
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dictionary } from 'cmu-pronouncing-dictionary';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const CACHE = path.join(root, '.cache');
const E = require(path.join(root, 'engine.js'));
E.setDictionary(dictionary);
const { NEAR, ASSONANCE, WEAK, NONE } = E.TIERS;
const REACH = 4;

const mc = path.join(CACHE, 'MCFlow');
if (!fs.existsSync(mc)) {
  fs.mkdirSync(CACHE, { recursive: true });
  execFileSync('git', ['clone', '-q', '--depth', '1', 'https://github.com/Computational-Cognitive-Musicology-Lab/MCFlow.git', mc]);
}
const DIR = path.join(mc, 'Humdrum');

const pct = (a, n, w = 7) => (n ? (100 * a / n).toFixed(1) + '%' : '–').padStart(w);
const sameGroup = (a, b) => a && b && a.group != null && a.group === b.group;
const top = (m, k) => [...m].sort((a, b) => b[1] - a[1]).slice(0, k);
const bump = (m, k, by = 1) => m.set(k, (m.get(k) || 0) + by);

// ------------------------------------------------------------------ MCFlow, as in score.mjs
// A row is a syllable: "op-" "-por-" "-tu-" make one word. A **break of 3 or more starts a main prosodic
// phrase, which is taken as a line; *>Verse1 and the like start a section. "!MC:" comments name the rapper,
// and files without them get the first stage name (!!!COL).
function parseRap(file) {
  const src = fs.readFileSync(file, 'utf8');
  let head = null, sec = 0, rapper = (/^!!!COL1?:(.+)$/m.exec(src) || [, ''])[1].trim();
  const syls = [];
  for (const r of src.split('\n')) {
    if (r.startsWith('!')) { const m = /!MC:([^\t]+)/.exec(r); if (m) rapper = m[1].trim(); continue; }
    const c = r.split('\t');
    if (r.startsWith('**')) { head = Object.fromEntries(c.map((h, i) => [h.slice(2), i])); continue; }
    if (!head) continue;
    if (r.startsWith('*>')) { sec++; continue; }
    if (r.startsWith('*') || r.startsWith('=') || !c[head.lyrics] || c[head.lyrics] === '.') continue;
    syls.push({ lyr: c[head.lyrics], sec, brk: +c[head.break] || 0, rhyme: c[head.rhyme], stress: +c[head.stress] || 0, ipa: c[head.ipa], rapper });
  }
  const words = [];
  syls.forEach(s => { if (s.lyr.startsWith('-') && words.length) words.at(-1).syls.push(s); else words.push({ syls: [s] }); });
  words.forEach(w => { w.text = w.syls.map(s => s.lyr.replace(/^-|-$/g, '')).join(''); w.syls.forEach(s => { s.w = w; }); });
  const lines = [];
  words.forEach(w => {
    const s = w.syls[0];
    if (!lines.length || s.brk >= 3 || s.sec !== lines.at(-1).sec) lines.push({ sec: s.sec, words: [] });
    lines.at(-1).words.push(w);
  });
  return lines;
}
// Letters MCFlow links a syllable by; "~" (repetition) and "?" (weak) are left out, as its author suggests.
const letters = s => s.rhyme.split(' ').filter(t => t !== '.' && !/[~?]/.test(t)).map(t => t.replace(/[()[\]_]/g, '')).filter(t => /^[A-Za-z]+$/.test(t));
const textOf = lines => {
  let text = '';
  lines.forEach((L, i) => { if (i && L.sec !== lines[i - 1].sec) text += '\n'; text += L.words.map(w => w.text).join(' ') + '\n'; });
  return text;
};
// The engine's syllable for each MCFlow syllable, where line, word and syllable counts agree.
function align(lines, A) {
  const m = new Map(), body = A.lines.filter(L => L.n >= 0 && L.words.length);
  if (body.length !== lines.length) return m;
  body.forEach((EL, li) => {
    if (EL.words.length !== lines[li].words.length) return;
    EL.words.forEach((W, wi) => {
      const ms = lines[li].words[wi].syls;
      if (W.syls && W.syls.length === ms.length) W.syls.forEach((s, si) => m.set(ms[si], s));
    });
  });
  return m;
}

// ------------------------------------------------------------------ performed vowels
// MCFlow writes a syllable's nucleus with its own symbols (ə, I, i, aI, a, æ, ɜ, oʊ, u, eI, ɜ˞, aʊ, ʊ, ɔI);
// one with no vowel symbol ("n", "bl") is a syllabic consonant. Before r a symbol can stand for another CMU
// vowel ("oʊr" is CMU's AO R), so the key keeps "+r".
const NUC = /[Iaəɜʊiæoueɔʌ˞UV]+/;
function nucleus(s) {
  if (!s.ipa || s.ipa === '.' || s.ipa === 'R') return null;
  const m = NUC.exec(s.ipa);
  if (!m) return { key: 'syllabic', r: false };
  const r = /^r/.test(s.ipa.slice(m.index + m[0].length));
  return { key: m[0] + (r && !m[0].endsWith('˞') ? '+r' : ''), r };
}
// The engine's vowel classes (engine.js normVowel and prep): cot/caught merged except before r; before r,
// IY = IH, UW = UH, AE = EH; unstressed AH/IH/UH are schwa (@), unstressed ER is @R.
const REDUCED = new Set(['AH', 'IH', 'ER', 'UH']);
const VNORM = { AO: 'AA' }, BEFORE_R = { IY: 'IH', UW: 'UH', AE: 'EH' };
const norm = (v, r) => (r ? BEFORE_R[v] || v : VNORM[v] || v);
const ipa = v => (/^[A-Z]{2}$/.test(v) ? E.toIPA(v + '1') : v);
const bare = w => w.toLowerCase().replace(/[’‘`]/g, "'").replace(/[^a-z']/g, '').replace(/^'+|'+$/g, '');

const files = fs.readdirSync(DIR).filter(f => f.endsWith('.rap')).sort();
const songs = files.map(f => ({ f, lines: parseRap(path.join(DIR, f)) }));

// 1. The mapping: stressed in MCFlow and primary-stressed in a word with exactly one CMU reading.
const co = new Map(); // key -> Map(CMU vowel -> n)
for (const { lines } of songs) for (const L of lines) for (const w of L.words) {
  const k = bare(w.text);
  if (!k || !dictionary[k] || dictionary[k + '(2)']) continue;
  const sy = E.syllabify(E.parsePhones(dictionary[k]));
  if (sy.length !== w.syls.length) continue;
  w.syls.forEach((s, i) => {
    const n = nucleus(s);
    if (!n || n.key === 'syllabic' || s.stress !== 1 || sy[i].stress !== 1) return;
    if (!co.has(n.key)) co.set(n.key, new Map());
    bump(co.get(n.key), sy[i].vowel);
  });
}
const MAP = {};
let mapN = 0, mapHit = 0, mapNormHit = 0;
for (const [key, m] of co) {
  const n = [...m.values()].reduce((a, b) => a + b, 0);
  MAP[key] = top(m, 1)[0][0];
  mapN += n; mapHit += m.get(MAP[key]);
  const r = key.endsWith('+r');
  for (const [v, c] of m) if (norm(v, r) === norm(MAP[key], r)) mapNormHit += c;
}
MAP.syllabic = 'AH';
// rare symbols with no stressed sample fall back to their plain form
const vowelOf = n => MAP[n.key] || MAP[n.key.replace('+r', '')] || null;

function performed(s) {
  const n = nucleus(s);
  if (!n) return null;
  const v = vowelOf(n);
  if (!v) return null;
  const full = norm(v, n.r);
  const cls = s.stress === 0 && REDUCED.has(v) ? (v === 'ER' ? '@R' : '@') : full;
  return { v, full, cls, key: n.key };
}
const dictFull = es => norm(es.vowel, es.rhymeCons[0] === 'R');
// A bend: the performed vowel differs from the engine's reading both as a class (schwa-aware) and as a
// full vowel, so a stress mark that disagrees with the dictionary's is not a bend on its own.
const bent = (s, es) => { const p = performed(s); return !!p && p.cls !== es.vclass && p.full !== dictFull(es); };
// A bend is "another reading" when one of the word's other CMU readings has the performed vowel ("and" /ænd/,
// "get" /ɡɪt/): the engine chose the wrong one. Otherwise it is beyond the dictionary: a bend, an accent, or
// a dictionary error ("mic" /mɪk/).
function kind(s, es) {
  const W = es.word, keys = [W.as || bare(s.w.text)], have = new Set();
  for (const k of keys) for (let i = 1; i < 10; i++) {
    const ph = dictionary[i === 1 ? k : `${k}(${i})`];
    if (!ph) { if (i > 1) break; continue; }
    const sy = E.syllabify(E.parsePhones(ph));
    if (sy.length === es.nSyl) have.add(norm(sy[es.wi].vowel, sy[es.wi].rhymeCons[0] === 'R'));
  }
  return have.has(performed(s).full) ? 'another reading' : 'beyond the dictionary';
}
const STOP = new Set(("a an the to of and in on at is it its i im i'm my me you your we he she they them " +
  'but or for with that this as be was are so if do by from up our us his her him not no').split(' '));

// ------------------------------------------------------------------ 2 and 3
const res = {};
for (const [name, tier] of [['assonance', ASSONANCE], ['near', NEAR]]) {
  const r = res[name] = {
    syl: 0, aligned: 0, songsAligned: 0, guess: 0,
    st: 0, stBent: 0, end: 0, endBent: 0,
    changes: new Map(), words: new Map(), wordN: new Map(), perFile: [], perRapper: new Map(), kinds: new Map(),
    pairs: 0, found: { n: 0, bent: 0, stBent: 0 }, missed: { n: 0, bent: 0, stBent: 0 },
    grid: { found: new Map(), missed: new Map() }, missedElig: new Map(), fixKinds: new Map(), examples: new Map()
  };
  for (const { f, lines } of songs) {
    const A = E.analyse(textOf(lines), { tier, reach: REACH });
    const m = align(lines, A);
    if (m.size) r.songsAligned++;
    const file = { f, st: 0, bent: 0 };
    lines.forEach(L => L.words.forEach((w, wi) => w.syls.forEach((s, si) => {
      r.syl++;
      const es = m.get(s);
      if (!es) return;
      r.aligned++;
      if (es.word.src === 'guess') { r.guess++; return; }
      const b = bent(s, es), p = performed(s);
      if (!p) return;
      if (wi === L.words.length - 1 && si === w.syls.length - 1) { r.end++; if (b) r.endBent++; }
      if (s.stress !== 1) return;
      r.st++; file.st++;
      const pr = r.perRapper.get(s.rapper) || { st: 0, bent: 0 };
      pr.st++; r.perRapper.set(s.rapper, pr);
      const k = bare(w.text);
      bump(r.wordN, k);
      if (!b) return;
      r.stBent++; file.bent++; pr.bent++;
      const kd = kind(s, es);
      bump(r.kinds, kd);
      bump(r.changes, `${dictFull(es)} → ${p.full}\t${kd}`);
      bump(r.words, `${k}\t${dictFull(es)} → ${p.full}\t${kd}`);
    })));
    r.perFile.push(file);

    // MCFlow's rhyme pairs within reach, as score.mjs counts them
    const at = new Map();
    lines.forEach((L, li) => L.words.forEach(w => w.syls.forEach(s => at.set(s, { li, w }))));
    const byLetter = new Map();
    for (const [s, p] of at) letters(s).forEach(l => {
      const k = p.w.syls[0].sec + ':' + l;
      if (!byLetter.has(k)) byLetter.set(k, []);
      byLetter.get(k).push(s);
    });
    for (const ms of byLetter.values()) for (let i = 0; i < ms.length; i++) for (let j = i + 1; j < ms.length; j++) {
      const a = ms[i], b = ms[j], ea = m.get(a), eb = m.get(b);
      if (Math.abs(at.get(a).li - at.get(b).li) >= REACH || !ea || !eb) continue;
      const pa = performed(a), pb = performed(b);
      if (!pa || !pb) continue;
      r.pairs++;
      const found = sameGroup(ea, eb), o = found ? r.found : r.missed;
      o.n++;
      if (bent(a, ea) || bent(b, eb)) o.bent++;
      if ((a.stress === 1 && bent(a, ea)) || (b.stress === 1 && bent(b, eb))) o.stBent++;
      const t = E.matchTier(ea, eb);
      const dict = t <= ASSONANCE ? 'vowel' : t === WEAK ? 'weak' : 'differ';
      const perf = pa.cls === pb.cls ? (pa.cls[0] === '@' ? 'weak' : 'vowel') : 'differ';
      bump(r.grid[found ? 'found' : 'missed'], `${dict}|${perf}`);
      if (found) continue;
      if (dict === 'vowel') bump(r.missedElig, !(ea.eligible && eb.eligible) ? 'a syllable not compared on its own'
        : ea.group != null && eb.group != null ? 'both eligible, kept in two groups' : 'both eligible, one left uncoloured');
      if (dict !== 'differ' || perf !== 'vowel') continue;
      const kinds = [[a, ea], [b, eb]].filter(([s, es]) => bent(s, es)).map(([s, es]) => kind(s, es));
      bump(r.fixKinds, kinds.includes('beyond the dictionary') ? 'beyond the dictionary' : kinds.length ? 'another reading' : 'no bend (stress marks only)');
      const wa = bare(a.w.text), wb = bare(b.w.text);
      if (a.stress === 1 && b.stress === 1 && wa !== wb && !STOP.has(wa) && !STOP.has(wb))
        bump(r.examples, `${wa} / ${wb}\t${dictFull(ea)}·${dictFull(eb)} → ${pa.full}\t${[...new Set(kinds)].join(', ') || 'stress marks only'}\t${a.rapper}`);
    }
  }
}

// ------------------------------------------------------------------ report
const A = res.assonance;
console.log('\n1. MCFlow vowel symbols → CMU vowels (stressed syllables, one CMU reading, same syllable count)');
console.log(`   ${mapN} syllables; ${pct(mapHit, mapN, 0)} follow the majority, ${pct(mapNormHit, mapN, 0)} with the engine's merges (cot/caught, before r)`);
for (const [key, m] of [...co].sort((a, b) => [...b[1].values()].reduce((x, y) => x + y) - [...a[1].values()].reduce((x, y) => x + y))) {
  const n = [...m.values()].reduce((a, b) => a + b, 0);
  if (n < 5) continue;
  console.log(`   ${key.padEnd(8)} n=${String(n).padStart(5)}  → ${MAP[key].padEnd(3)} ${pct(m.get(MAP[key]), n)}   ` +
    top(m, 4).slice(1).map(([v, c]) => `${v} ${pct(c, n, 0)}`).join(', '));
}

console.log(`\n2. Bends at the defaults (Assonance, reach ${REACH}): the performed vowel vs the engine's reading`);
console.log(`   aligned syllables ${A.aligned} of ${A.syl} (${pct(A.aligned, A.syl, 0)}), in ${A.songsAligned} of ${songs.length} songs; spelling guesses left out: ${A.guess}`);
console.log(`   stressed syllables bent    ${pct(A.stBent, A.st)}  (${A.stBent} of ${A.st})`);
console.log(`   line-end syllables bent    ${pct(A.endBent, A.end)}  (${A.endBent} of ${A.end})`);
console.log('   stressed bends by kind: ' + top(A.kinds, 2).map(([k, n]) => `${k} ${n} (${pct(n, A.stBent, 0)})`).join(', '));
for (const kd of ['beyond the dictionary', 'another reading']) {
  console.log(`   most common changes, ${kd} (stressed), dictionary → performed:`);
  top(new Map([...A.changes].filter(([k]) => k.endsWith(kd))), 12).forEach(([k, n]) => {
    const [ch] = k.split('\t'), [d, p] = ch.split(' → ');
    console.log(`     ${ch.padEnd(10)} /${ipa(d)}/ → /${ipa(p)}/`.padEnd(32) + `${String(n).padStart(5)}`);
  });
  console.log(`   most often bent words, ${kd} (stressed): word, change, times bent of times stressed`);
  top(new Map([...A.words].filter(([k]) => k.endsWith(kd))), 25).forEach(([k, n]) => {
    const [w, ch] = k.split('\t');
    console.log(`     ${w.padEnd(12)} ${ch.padEnd(10)} ${String(n).padStart(4)} of ${A.wordN.get(w)}`);
  });
}
const rates = A.perFile.filter(f => f.st >= 50).map(f => ({ ...f, rate: f.bent / f.st })).sort((a, b) => a.rate - b.rate);
const q = p => rates[Math.floor(p * (rates.length - 1))].rate;
console.log(`   per file (${rates.length} files with 50+ aligned stressed syllables): median ${pct(q(0.5), 1, 0)}, ` +
  `quartiles ${pct(q(0.25), 1, 0)}–${pct(q(0.75), 1, 0)}, range ${pct(q(0), 1, 0)}–${pct(q(1), 1, 0)}; under 2%: ${rates.filter(f => f.rate < 0.02).length}`);
console.log('     least bent: ' + rates.slice(0, 5).map(f => `${f.f.replace('.rap', '')} ${pct(f.bent, f.st, 0)}`).join(', '));
console.log('     most bent:  ' + rates.slice(-5).reverse().map(f => `${f.f.replace('.rap', '')} ${pct(f.bent, f.st, 0)}`).join(', '));
console.log('   per rapper (300+ aligned stressed syllables):');
[...A.perRapper].filter(([, v]) => v.st >= 300).sort((a, b) => b[1].bent / b[1].st - a[1].bent / a[1].st)
  .forEach(([k, v]) => console.log(`     ${k.padEnd(22)} ${pct(v.bent, v.st)}  (${v.st})`));

for (const [name, r] of Object.entries(res)) {
  console.log(`\n3. MCFlow's rhyme pairs within reach, ${name} (both syllables aligned, both with a vowel): ${r.pairs}`);
  console.log(`   found ${r.found.n}, missed ${r.missed.n} (${pct(r.missed.n, r.pairs, 0)})`);
  console.log(`   a bend on either syllable:          found ${pct(r.found.bent, r.found.n)}   missed ${pct(r.missed.bent, r.missed.n)}`);
  console.log(`   a bend on a stressed syllable:      found ${pct(r.found.stBent, r.found.n)}   missed ${pct(r.missed.stBent, r.missed.n)}`);
  console.log('   vowels, dictionary | performed (vowel = same vowel, weak = both schwa, differ):');
  for (const d of ['vowel', 'weak', 'differ']) for (const p of ['vowel', 'weak', 'differ']) {
    const k = `${d}|${p}`, f = r.grid.found.get(k) || 0, mi = r.grid.missed.get(k) || 0;
    if (f + mi) console.log(`     ${k.padEnd(14)} found ${String(f).padStart(6)}   missed ${String(mi).padStart(6)} ${pct(mi, r.missed.n)} of missed`);
  }
  const fix = r.grid.missed.get('differ|vowel') || 0;
  console.log(`   missed pairs the performance gives one vowel and the dictionary doesn't: ${fix} (${pct(fix, r.missed.n, 0)} of missed)`);
  console.log('     whose bend is: ' + top(r.fixKinds, 3).map(([k, n]) => `${k} ${n}`).join(', '));
  console.log('   missed pairs with one vowel in the dictionary: ' + top(r.missedElig, 3).map(([k, n]) => `${k} ${n}`).join(', '));
}
console.log('\n4. Missed at the defaults, one vowel only in the performance: stressed content words (dictionary vowels → performed)');
top(A.examples, 60).forEach(([k, n]) => {
  const [p, ch, kd, who] = k.split('\t');
  console.log(`     ${String(n).padStart(3)}×  ${p.padEnd(26)} ${ch.padEnd(16)} ${kd.padEnd(24)} ${who}`);
});
