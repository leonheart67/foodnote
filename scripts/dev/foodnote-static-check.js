#!/usr/bin/env node
'use strict';

/*
  FoodNote — contrôle statique local.

  Rôle : vérifier rapidement qu'une archive / branche dev est cohérente avant push.
  Gère : syntaxe JS, références HTML/CSS, imports CSS, présence des fichiers clés, absence de vieux CSS/patchs.
  Ne doit pas gérer : tests métier complets, appels réseau, accès SQLite réel ni validation nutritionnelle.
*/

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const PUBLIC = path.join(ROOT, 'public');
const INDEX = path.join(PUBLIC, 'index.html');
const JS_DIR = path.join(PUBLIC, 'assets', 'js');
const CSS_DIR = path.join(PUBLIC, 'assets', 'css');
const IMG_DIR = path.join(PUBLIC, 'assets', 'img');
const SCRIPTS_DIR = path.join(ROOT, 'scripts');

const errors = [];
const warnings = [];

function rel(file) {
  return path.relative(ROOT, file).replace(/\\/g, '/');
}

function exists(file, label = rel(file)) {
  if (!fs.existsSync(file)) errors.push(`${label} introuvable`);
}

function read(file) {
  return fs.readFileSync(file, 'utf8');
}

function walk(dir, predicate = null, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(file, predicate, out);
    else if (!predicate || predicate(file)) out.push(file);
  }
  return out;
}

function normalizePublicRef(src) {
  if (!src) return null;
  src = String(src).trim();
  if (!src || src.startsWith('#')) return null;
  if (/^(?:https?:|data:|blob:|mailto:|tel:)/i.test(src)) return null;
  src = src.split('?')[0].split('#')[0].replace(/^\.\//, '');
  if (src.startsWith('/')) src = src.slice(1);
  if (src.startsWith('public/')) src = src.slice('public/'.length);
  return src || null;
}

function extractHtmlRefs(html, tag, attr) {
  const refs = [];
  const re = new RegExp(`<${tag}[^>]+${attr}=["']([^"']+)["'][^>]*>`, 'gi');
  let match;
  while ((match = re.exec(html))) {
    const ref = normalizePublicRef(match[1]);
    if (ref) refs.push(ref);
  }
  return refs;
}

function extractDeferredRefs(html) {
  const refs = [];
  const deferredBlock = html.match(/const\s+deferred\s*=\s*\[([\s\S]*?)\];/);
  if (!deferredBlock) return refs;
  const re = /['"]([^'"]+)['"]/g;
  let match;
  while ((match = re.exec(deferredBlock[1]))) {
    const ref = normalizePublicRef(match[1]);
    if (ref) refs.push(ref);
  }
  return refs;
}

function extractCssImports(cssFile) {
  const refs = [];
  if (!fs.existsSync(cssFile)) return refs;
  const css = read(cssFile);
  const re = /@import\s+(?:url\()?['"]([^'"]+)['"]\)?\s*;/g;
  let match;
  while ((match = re.exec(css))) {
    refs.push(match[1].split('?')[0].split('#')[0]);
  }
  return refs;
}

function extractCssUrlRefs(cssFile) {
  const refs = [];
  if (!fs.existsSync(cssFile)) return refs;
  const css = read(cssFile);
  const re = /url\(\s*['"]?([^'")]+)['"]?\s*\)/g;
  let match;
  while ((match = re.exec(css))) {
    const raw = normalizePublicRef(match[1]);
    if (!raw) continue;
    const resolved = raw.startsWith('assets/')
      ? raw
      : path.relative(PUBLIC, path.resolve(path.dirname(cssFile), raw)).replace(/\\/g, '/');
    if (resolved && !resolved.startsWith('..')) refs.push(resolved);
  }
  return refs;
}

function checkJsSyntax() {
  const files = [path.join(ROOT, 'server.js'), ...walk(JS_DIR, f => f.endsWith('.js')), ...walk(SCRIPTS_DIR, f => f.endsWith('.js'))]
    .filter(fs.existsSync)
    .sort();

  for (const file of files) {
    try {
      execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
    } catch (error) {
      const out = String(error.stderr || error.stdout || error.message || '');
      errors.push(`Syntaxe JS invalide: ${rel(file)}\n${out}`);
    }
  }
}

function checkHtmlRefs() {
  exists(INDEX, 'public/index.html');
  if (!fs.existsSync(INDEX)) return;
  const html = read(INDEX);
  const refs = [
    ...extractHtmlRefs(html, 'script', 'src'),
    ...extractHtmlRefs(html, 'link', 'href'),
    ...extractHtmlRefs(html, 'img', 'src'),
    ...extractDeferredRefs(html)
  ];

  for (const ref of refs) {
    if (!ref.startsWith('assets/') && !ref.startsWith('vendor/')) continue;
    exists(path.join(PUBLIC, ref), ref);
  }

  const scripts = refs.filter(ref => ref.startsWith('assets/js/'));
  const counts = new Map();
  for (const script of scripts) counts.set(script, (counts.get(script) || 0) + 1);
  for (const [script, count] of counts) {
    if (count > 1) warnings.push(`Script local chargé ${count} fois: ${script}`);
  }

  if (!html.includes('assets/css/app.css')) errors.push('CSS principal non chargé: assets/css/app.css');
  if (!html.includes('00-foodnote-smoke-tests.js')) warnings.push('Harnais navigateur non chargé: 00-foodnote-smoke-tests.js');
}

function checkCssImports() {
  const appCss = path.join(CSS_DIR, 'app.css');
  exists(appCss, 'public/assets/css/app.css');
  if (!fs.existsSync(appCss)) return;

  const allCss = walk(CSS_DIR, f => f.endsWith('.css')).sort();
  // Une feuille CSS peut être chargée par la chaîne app.css ou explicitement
  // depuis index.html lorsqu'elle doit conserver une priorité de cascade propre.
  const imported = new Set(['assets/css/app.css']);
  if (fs.existsSync(INDEX)) {
    const html = read(INDEX);
    for (const ref of extractHtmlRefs(html, 'link', 'href')) {
      if (ref.startsWith('assets/css/') && ref.endsWith('.css')) imported.add(ref);
    }
  }

  for (const cssFile of allCss) {
    const css = read(cssFile);
    let balance = 0;
    for (const ch of css) {
      if (ch === '{') balance += 1;
      else if (ch === '}') balance -= 1;
      if (balance < 0) break;
    }
    if (balance !== 0) errors.push(`Accolades CSS déséquilibrées: ${rel(cssFile)}`);

    for (const importRef of extractCssImports(cssFile)) {
      const resolved = path.resolve(path.dirname(cssFile), importRef);
      exists(resolved, rel(path.join(path.dirname(cssFile), importRef)));
      imported.add(path.relative(PUBLIC, resolved).replace(/\\/g, '/'));
    }
  }

  for (const cssFile of allCss) {
    const publicRel = rel(cssFile).replace(/^public\//, '');
    if (!imported.has(publicRel) && !publicRel.endsWith('README_CSS.md')) {
      warnings.push(`CSS présent mais non chargé par app.css ou index.html: ${publicRel}`);
    }
  }
}

function checkCssStructure() {
  // Règles de structure CSS : un seul point d'entrée, un seul token ?v=, pas de doublon de numéro,
  // pas de fichier "after/patch", pas de <link> de module ni de <style> dans index.html.
  const modDir = path.join(CSS_DIR, 'modules');
  if (!fs.existsSync(modDir)) return;
  const files = fs.readdirSync(modDir).filter(f => f.endsWith('.css'));
  const seen = new Map();
  for (const f of files) {
    const m = f.match(/^(\d+)-/);
    if (!m) { errors.push(`CSS module sans numéro d'ordre: ${f}`); continue; }
    if (seen.has(m[1])) errors.push(`Numéro CSS en doublon (${m[1]}): ${seen.get(m[1])} / ${f}`);
    seen.set(m[1], f);
    if (/-after-|-patch|-fix|-override/.test(f)) errors.push(`Fichier CSS de rustine interdit: ${f} (modifier le fichier propriétaire)`);
  }
  const appCss = read(path.join(CSS_DIR, 'app.css'));
  const tokens = new Set([...appCss.matchAll(/\.css\?v=([^")]+)/g)].map(m => m[1]));
  if (tokens.size > 1) errors.push(`app.css: un seul token ?v= attendu, trouvé ${tokens.size}: ${[...tokens].join(', ')}`);
  if (fs.existsSync(INDEX)) {
    const html = read(INDEX);
    const link = html.match(/assets\/css\/app\.css\?v=([^"]+)"/);
    if (link && tokens.size === 1 && !tokens.has(link[1])) errors.push(`index.html: token ?v=${link[1]} différent de celui d'app.css (${[...tokens][0]})`);
    if (/assets\/css\/modules\//.test(html.replace(/<!--[\s\S]*?-->/g, ''))) errors.push('index.html: module CSS chargé hors app.css');
    if (/<style[\s>]/.test(html)) errors.push('index.html: <style> inline interdit (déplacer dans un module CSS)');
  }
  // !important : liste blanche = 0 nouveau fichier sans justification ; on ne fait que signaler la dérive.
  let total = 0;
  for (const f of files) total += (read(path.join(modDir, f)).match(/!important/g) || []).length;
  const MAX_IMPORTANT = 6019;
  if (total > MAX_IMPORTANT) errors.push(`!important: ${total} > plafond ${MAX_IMPORTANT} (ne pas en ajouter ; réduire plutôt)`);
}

function checkVersionConsistency() {
  // Version : package.json fait foi ; client (90-diagnostics) et docker-compose doivent suivre.
  const pkg = JSON.parse(read(path.join(ROOT, 'package.json'))).version;
  const diag = read(path.join(PUBLIC, 'assets/js/core/00-utils-storage.js')).match(/window\.FOODNOTE_VERSION = '([^']+)'/);
  if (!diag || diag[1] !== pkg) errors.push(`Version client (00-utils-storage.js: ${diag ? diag[1] : '?'}) != package.json (${pkg})`);
  const composeFile = path.join(ROOT, 'docker-compose.yml');
  if (fs.existsSync(composeFile)) {
    const m = read(composeFile).match(/foodnote:([0-9][^}\s]*)\}/);
    if (m && m[1] !== pkg) warnings.push(`docker-compose.yml: image foodnote:${m[1]} != package.json (${pkg}) — à aligner quand tu veux`);
  }
}

function checkCssUrlRefs() {
  for (const cssFile of walk(CSS_DIR, f => f.endsWith('.css'))) {
    for (const ref of extractCssUrlRefs(cssFile)) {
      exists(path.join(PUBLIC, ref), `${rel(cssFile)} -> ${ref}`);
    }
  }
}

function checkArchitecture() {
  const forbidden = [
    'public/assets/css/style-light.css',
    'public/assets/css/style-dark.css',
    'public/assets/css/06-foodnote-design.css',
    'public/assets/css/06-foodnote-design-5.css'
  ];
  for (const file of forbidden) {
    if (fs.existsSync(path.join(ROOT, file))) errors.push(`Ancien fichier CSS à supprimer: ${file}`);
  }

  for (const jsFile of walk(JS_DIR, f => f.endsWith('.js'))) {
    const code = read(jsFile);
    if (code.includes("document.createElement('style')") || code.includes('document.createElement("style")') || code.includes('<style>')) {
      errors.push(`Injection CSS runtime détectée: ${rel(jsFile)}`);
    }
    if (code.includes('document.head.appendChild(style)')) {
      errors.push(`Append CSS runtime détecté: ${rel(jsFile)}`);
    }
  }

  const badNames = walk(CSS_DIR, f => f.endsWith('.css')).map(rel).filter(name => /legacy|override|patch|final-fix|theme-lab/i.test(name));
  for (const name of badNames) errors.push(`Nom de module CSS à odeur de patch: ${name}`);
}

function checkCaptureContracts() {
  const capture = path.join(JS_DIR, 'capture', '94-capture-workflow-core.js');
  exists(capture);
  if (!fs.existsSync(capture)) return;
  const code = read(capture);
  for (const token of [
    'window.FoodNoteCapture',
    'MODES.NUTRITION_TABLE',
    'MODES.RECIPE',
    'MODES.IA_TEXT',
    'STATES.PHOTO_CAPTURE',
    'STATES.CROP',
    'parseNutritionRows',
    'confirmWithMeal',
    'capture-ia-macro-summary',
    'capture-ia-nutrition-visible',
    'capture-ia-summary-',
    'capture-ia-macros-'
  ]) {
    if (!code.includes(token)) errors.push(`Contrat capture absent: ${token}`);
  }
}


function checkDataLayout() {
  const layout = path.join(ROOT, 'scripts', 'runtime', 'data-layout.js');
  const migrator = path.join(ROOT, 'scripts', 'runtime', 'migrate-data-layout.js');
  exists(layout);
  exists(migrator);
  if (!fs.existsSync(layout)) return;

  const code = read(layout);
  for (const token of [
    "appDb: path.join(appDir, 'foodnote.db')",
    "offDb: path.join(referenceDir, 'off.db')",
    "ciqualDir = path.join(referenceDir, 'ciqual')",
    "autoBackupDir: path.join(backupsDir, 'auto')",
    "logsDir",
    "runtimeDir"
  ]) {
    if (!code.includes(token)) errors.push(`Contrat data layout absent: ${token}`);
  }

  // En dehors du migrateur, le runtime ne doit plus recréer le layout plat historique.
  const runtimeFiles = [
    path.join(ROOT, 'server.js'),
    path.join(ROOT, 'scripts', 'runtime', 'start.sh'),
    path.join(ROOT, 'scripts', 'data', 'ciqual', 'update.sh'),
    path.join(ROOT, 'scripts', 'data', 'openfoodfacts', 'update.sh'),
    path.join(ROOT, 'scripts', 'data', 'openfoodfacts', 'import.js'),
    path.join(ROOT, 'scripts', 'data', 'openfoodfacts', 'import.py')
  ].filter(fs.existsSync);
  const forbidden = [
    /path\.join\(DATA_DIR,\s*['"]foodnote\.db['"]\)/,
    /path\.join\(DATA_DIR,\s*['"]off\.db['"]\)/,
    /\/data\/foodnote\.db/,
    /\/data\/off\.db/,
    /data\/auto_backups/
  ];
  for (const file of runtimeFiles) {
    const text = read(file);
    for (const rx of forbidden) {
      if (rx.test(text)) errors.push(`Ancien chemin data layout dans ${rel(file)}: ${rx}`);
    }
  }
}

function main() {
  exists(path.join(ROOT, 'package.json'));
  exists(path.join(ROOT, 'docker-compose.yml'));
  exists(path.join(ROOT, 'server.js'));
  exists(path.join(ROOT, 'scripts', 'runtime', 'start.sh'));
  exists(path.join(ROOT, 'scripts', 'runtime', 'data-layout.js'));
  exists(path.join(ROOT, 'scripts', 'runtime', 'migrate-data-layout.js'));
  exists(path.join(ROOT, 'scripts', 'data', 'ciqual', 'download.py'));
  exists(path.join(ROOT, 'scripts', 'data', 'ciqual', 'import.py'));
  exists(path.join(ROOT, 'scripts', 'data', 'ciqual', 'update.sh'));
  exists(path.join(ROOT, 'scripts', 'data', 'openfoodfacts', 'import.js'));
  exists(path.join(ROOT, 'scripts', 'data', 'openfoodfacts', 'import.py'));
  exists(path.join(ROOT, 'scripts', 'data', 'openfoodfacts', 'update.sh'));
  exists(path.join(ROOT, 'scripts', 'android', 'build-apk.sh'));

  // La racine doit rester réservée au cœur applicatif/configuration.
  for (const name of fs.readdirSync(ROOT)) {
    if (/\.(?:sh|py)$/i.test(name)) errors.push(`Script opérationnel à la racine: ${name}`);
  }

  // Le frontend est rangé par domaine : pas de nouveau fichier JS plat ni de backup runtime.
  for (const entry of fs.readdirSync(JS_DIR, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith('.js')) errors.push(`Module frontend non classé dans assets/js/: ${entry.name}`);
  }
  for (const backup of walk(PUBLIC, f => /\.bak(?:-|$)/i.test(path.basename(f)))) {
    errors.push(`Backup runtime présent dans public/: ${rel(backup)}`);
  }

  checkJsSyntax();
  checkHtmlRefs();
  checkCssImports();
  checkCssStructure();
  checkVersionConsistency();
  checkCssUrlRefs();
  checkArchitecture();
  checkCaptureContracts();
  checkDataLayout();

  for (const warning of warnings) console.warn(`WARN: ${warning}`);
  if (errors.length) {
    console.error(`FoodNote static check: ${errors.length} erreur(s)`);
    for (const error of errors) console.error(`ERROR: ${error}`);
    process.exit(1);
  }
  console.log('FoodNote static check: OK');
}

main();
