#!/usr/bin/env node
/*
 * FoodNote — déplace des aliments d'une journée vers une autre, via l'API HTTP
 * déjà exposée par server.js (pas d'accès direct à SQLite nécessaire).
 *
 * Par défaut : APERÇU seul (rien n'est modifié). Ajoute --apply pour exécuter
 * réellement le déplacement.
 *
 * Usage :
 *   1) Voir la liste précise (id + heure d'ajout), utile si des noms se répètent :
 *      node scripts/maintenance/move-foods.js --from 2026-07-16 --list
 *
 *   2) Aperçu du déplacement (par id, sans ambiguïté possible) :
 *      node scripts/maintenance/move-foods.js --from 2026-07-16 --to 2026-07-17 --ids "123,124"
 *      (ou par nom, si aucun doublon : --names "Riz complet,Poulet grillé")
 *
 *   3) Exécution réelle : ajouter --apply
 *
 * Options :
 *   --from    Date source (YYYY-MM-DD), obligatoire
 *   --to      Date destination (YYYY-MM-DD), obligatoire sauf avec --list
 *   --ids     Id précis des lignes à déplacer, séparés par des virgules (voir --list)
 *   --names   Noms des aliments à déplacer, séparés par des virgules
 *             (ATTENTION : déplace TOUTES les occurrences de ce nom ce jour-là —
 *             utilise --ids si un nom apparaît plusieurs fois)
 *   --list    Affiche les aliments du jour --from avec leur id et heure d'ajout, sans rien déplacer
 *   --apply   Exécute réellement le déplacement (sinon : aperçu seul)
 *   --base    URL de base du serveur (défaut : http://192.168.1.41:8085)
 */

function parseArgs(argv) {
  const out = { apply: false, base: 'http://192.168.1.41:8085' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--apply') { out.apply = true; continue; }
    if (a === '--from') { out.from = argv[++i]; continue; }
    if (a === '--to') { out.to = argv[++i]; continue; }
    if (a === '--names') { out.names = argv[++i]; continue; }
    if (a === '--ids') { out.ids = argv[++i]; continue; }
    if (a === '--base') { out.base = argv[++i]; continue; }
    if (a === '--list') { out.list = true; continue; }
  }
  return out;
}

function formatTime(iso) {
  if (!iso) return '(heure inconnue)';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('fr-FR', { day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit' });
}

function normalize(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.from || (!args.list && !args.to)) {
    console.error('Usage :');
    console.error('  Étape 1 (voir les id précis, utile si des noms sont dupliqués) :');
    console.error('    node scripts/maintenance/move-foods.js --from YYYY-MM-DD --list');
    console.error('  Étape 2 (aperçu du déplacement) :');
    console.error('    node scripts/maintenance/move-foods.js --from YYYY-MM-DD --to YYYY-MM-DD --ids "123,124"');
    console.error('    node scripts/maintenance/move-foods.js --from YYYY-MM-DD --to YYYY-MM-DD --names "Nom 1,Nom 2"');
    console.error('  Étape 3 (exécution réelle) : ajouter --apply');
    process.exit(1);
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(args.from) || (args.to && !/^\d{4}-\d{2}-\d{2}$/.test(args.to))) {
    console.error('--from et --to doivent être au format YYYY-MM-DD.');
    process.exit(1);
  }

  const base = args.base.replace(/\/$/, '');

  console.log(`Lecture de ${args.from}...`);
  const res = await fetch(`${base}/api/entries?from=${args.from}&to=${args.from}&details=1`);
  if (!res.ok) { console.error('Erreur HTTP', res.status, 'sur la lecture de', args.from); process.exit(1); }
  const data = await res.json();
  const entry = (data.entries || [])[0];
  if (!entry) { console.error('Aucune entrée trouvée pour', args.from); process.exit(1); }
  const foods = entry.aliments || [];

  if (args.list) {
    console.log(`\n${foods.length} aliment(s) sur ${args.from} :\n`);
    foods.forEach(f => console.log(`  id=${f.id}\t${formatTime(f.added_at || f.created_at)}\t${f.nom}\t(${f.qty} g, ${f.kcal} kcal, repas: ${f.meal})`));
    console.log('\nRepère les id exacts à déplacer (utile si un nom apparaît plusieurs fois), puis relance avec --to et --ids.');
    return;
  }

  if (!args.names && !args.ids) {
    console.error('Il faut --names ou --ids pour sélectionner quoi déplacer (voir --list).');
    process.exit(1);
  }

  let matches;
  if (args.ids) {
    const wantedIds = args.ids.split(',').map(s => Number(s.trim())).filter(Number.isFinite);
    matches = foods.filter(f => wantedIds.includes(Number(f.id)));
  } else {
    const wanted = args.names.split(',').map(s => normalize(s)).filter(Boolean);
    matches = foods.filter(f => wanted.includes(normalize(f.nom)));
    const nameCounts = {};
    foods.forEach(f => { const k = normalize(f.nom); nameCounts[k] = (nameCounts[k] || 0) + 1; });
    const ambiguous = matches.filter(f => nameCounts[normalize(f.nom)] > 1);
    if (ambiguous.length) {
      console.warn(`\n⚠ Attention : ${[...new Set(ambiguous.map(f=>f.nom))].join(', ')} appara${ambiguous.length>1?'issent':'ît'} plusieurs fois ce jour-là.`);
      console.warn('   --names va déplacer TOUTES les occurrences de ce nom, y compris une éventuelle ligne légitime déjà présente ce jour-là.');
      console.warn(`   Utilise "node scripts/maintenance/move-foods.js --from ${args.from} --list" pour voir les id exacts, puis --ids au lieu de --names.\n`);
    }
  }

  if (!matches.length) {
    console.error(`Aucun aliment correspondant trouvé sur ${args.from}.`);
    console.error('Aliments disponibles ce jour-là :', foods.map(f => f.nom).join(', ') || '(aucun)');
    process.exit(1);
  }

  console.log(`\n${matches.length} aliment(s) ${args.apply ? 'vont être déplacés' : 'seraient déplacés (aperçu, --apply pour exécuter)'} de ${args.from} vers ${args.to} :\n`);
  matches.forEach(f => console.log(`  - ${f.nom}  (${f.qty} g, ${f.kcal} kcal, id=${f.id})`));

  if (!args.apply) {
    console.log('\nAucune modification effectuée (mode aperçu). Relance avec --apply pour exécuter réellement.');
    return;
  }

  console.log('');
  for (const f of matches) {
    const insertRes = await fetch(`${base}/api/entries/${args.to}/foods`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nom: f.nom, qty: f.qty, kcal: f.kcal, prot: f.prot, gluc: f.gluc, lip: f.lip,
        meal: f.meal, source: f.source, source_detail: f.source_detail,
        quantity_estimated: f.quantity_estimated
      })
    });
    if (!insertRes.ok) {
      console.error(`✗ ${f.nom} : échec de l'insertion sur ${args.to} (HTTP ${insertRes.status}) — rien supprimé sur ${args.from}, aliment intact.`);
      continue;
    }

    const delRes = await fetch(`${base}/api/entry-foods/${f.id}`, { method: 'DELETE' });
    if (!delRes.ok) {
      console.error(`⚠ ${f.nom} : ajouté sur ${args.to} MAIS échec de la suppression sur ${args.from} (id=${f.id}) — vérifie manuellement, il est peut-être en double maintenant.`);
      continue;
    }

    console.log(`✓ ${f.nom} déplacé de ${args.from} vers ${args.to}.`);
  }
  console.log('\nTerminé.');
}

main().catch(e => { console.error('Erreur:', e.message); process.exit(1); });
