// node compare.js <réf> <nouveau> : liste les éléments dont le style calculé/la position diffère (exit 1 si différence)
const fs = require('fs'), path = require('path');
const sub = (d) => fs.existsSync(path.join(d, 'styles')) ? path.join(d, 'styles') : d;
const [A, B] = [sub(process.argv[2]), sub(process.argv[3])];
const names = fs.readdirSync(A).filter(f => f.endsWith('.json') && !f.startsWith('_'));
let totalDiff = 0, statesDiff = 0, missing = 0; const report = [];
const PROPS = JSON.parse(fs.readFileSync(path.join(__dirname, 'snapshot.js'), 'utf8').match(/const PROPS = (\[.*?\]);/)[1]);
const propDiff = (a, b) => { const A = a.split('|'), B = b.split('|'); const out = []; for (let i = 0; i < Math.max(A.length, B.length); i++) if (A[i] !== B[i]) out.push((PROPS[i] || 'rect') + ': ' + A[i] + ' -> ' + B[i]); return out; };
for (const n of names) {
  if (!fs.existsSync(path.join(B, n))) { missing++; report.push(`MISSING in new: ${n}`); continue; }
  const a = JSON.parse(fs.readFileSync(path.join(A, n))), b = JSON.parse(fs.readFileSync(path.join(B, n)));
  let d = 0; const ex = [];
  const keys = new Set([...Object.keys(a.els), ...Object.keys(b.els)]);
  for (const k of keys) {
    if (a.els[k] === b.els[k]) continue; d++;
    if (ex.length < 3) ex.push({ k: k.split('>').slice(-3).join('>'), diff: (a.els[k] && b.els[k]) ? propDiff(a.dict[a.els[k]], b.dict[b.els[k]]).slice(0, 6) : (a.els[k] ? 'removed' : 'added') });
  }
  if (d) { statesDiff++; totalDiff += d; report.push(`${n}: ${d} éléments diffèrent / ${keys.size}`); for (const e of ex) report.push('   ' + e.k + ' :: ' + (Array.isArray(e.diff) ? e.diff.join(' | ') : e.diff)); }
}
console.log(report.join('\n'));
console.log(`\nRÉSULTAT: ${names.length} états comparés, ${statesDiff} avec différences, ${totalDiff} éléments modifiés, ${missing} manquants`);
process.exitCode = statesDiff || missing ? 1 : 0;
// Fumée JS : erreurs et textes de pages (si smoke.json présent dans les deux dossiers)
try {
  const sa = JSON.parse(fs.readFileSync(path.join(process.argv[2], 'smoke.json'))), sb = JSON.parse(fs.readFileSync(path.join(process.argv[3], 'smoke.json')));
  const txt = Object.keys(sa.res).filter(k => sa.res[k] !== sb.res[k]);
  console.log(`\nJS: erreurs réf=${sa.errs.length} nouveau=${sb.errs.length}; HTTP>=400 réf=${sa.bad.length} nouveau=${sb.bad.length}; textes différents: ${txt.length}${txt.length ? ' (' + txt.join(', ') + ')' : ''}`);
  if (sb.errs.length || sb.bad.length) process.exitCode = 1;
} catch (e) {}
