'use strict';

/**
 * FoodNote — organisation persistante des données runtime.
 *
 * Rôle : définir une seule arborescence sous DATA_DIR et migrer sans perte
 *        l'ancien layout plat (/data/*.db, XML, logs, backups...).
 * Gère : chemins persistants, création des dossiers, migration idempotente v2.
 * Ne doit pas gérer : schéma SQLite, imports métier CIQUAL/OFF, routes HTTP.
 */

const fs = require('fs');
const path = require('path');

const DATA_LAYOUT_VERSION = 2;

function createDataPaths(rootDir = process.env.DATA_DIR || '/data') {
  const root = path.resolve(rootDir);
  const appDir = path.join(root, 'app');
  const referenceDir = path.join(root, 'reference');
  const ciqualDir = path.join(referenceDir, 'ciqual');
  const backupsDir = path.join(root, 'backups');
  const runtimeDir = path.join(root, 'runtime');
  const logsDir = path.join(root, 'logs');
  return {
    version: DATA_LAYOUT_VERSION,
    root,
    appDir,
    appDb: path.join(appDir, 'foodnote.db'),
    appLegacyDir: path.join(appDir, 'legacy'),
    legacyJournal: path.join(appDir, 'legacy', 'journal.json'),
    referenceDir,
    offDb: path.join(referenceDir, 'off.db'),
    ciqualJson: path.join(referenceDir, 'ciqual_data.json'),
    ciqualDir,
    backupsDir,
    autoBackupDir: path.join(backupsDir, 'auto'),
    manualBackupDir: path.join(backupsDir, 'manual'),
    legacyBackupDir: path.join(backupsDir, 'legacy'),
    logsDir,
    ciqualLog: path.join(logsDir, 'ciqual_update.log'),
    offLog: path.join(logsDir, 'off_update.log'),
    runtimeDir,
    tmpDir: path.join(runtimeDir, 'tmp'),
    ocrDir: path.join(runtimeDir, 'ocr'),
    ciqualPid: path.join(runtimeDir, 'ciqual_update.pid'),
    offPid: path.join(runtimeDir, 'off_update.pid'),
    layoutState: path.join(runtimeDir, 'data-layout.json')
  };
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function ensureDataLayout(paths) {
  for (const dir of [
    paths.root,
    paths.appDir,
    paths.appLegacyDir,
    paths.referenceDir,
    paths.ciqualDir,
    paths.backupsDir,
    paths.autoBackupDir,
    paths.manualBackupDir,
    paths.legacyBackupDir,
    paths.logsDir,
    paths.runtimeDir,
    paths.tmpDir,
    paths.ocrDir
  ]) ensureDir(dir);
}

function moveFileNoOverwrite(src, dest, actions, conflicts, { critical = false } = {}) {
  if (!fs.existsSync(src)) return;
  ensureDir(path.dirname(dest));
  if (fs.existsSync(dest)) {
    const detail = { src, dest, critical };
    conflicts.push(detail);
    if (critical) {
      throw new Error(
        `Conflit de migration des données: ${src} et ${dest} existent tous les deux. ` +
        'Aucun fichier n’a été écrasé. Choisis manuellement la base à conserver avant de redémarrer FoodNote.'
      );
    }
    return;
  }
  try {
    fs.renameSync(src, dest);
  } catch (error) {
    if (error && error.code === 'EXDEV') {
      fs.copyFileSync(src, dest, fs.constants.COPYFILE_EXCL);
      fs.unlinkSync(src);
    } else {
      throw error;
    }
  }
  actions.push({ src, dest });
}

function moveSqliteFamily(root, baseName, destBase, actions, conflicts) {
  const srcBase = path.join(root, baseName);
  const srcExists = ['', '-wal', '-shm'].some(suffix => fs.existsSync(srcBase + suffix));
  if (!srcExists) return;

  // Une DB destination existante signifie qu'on ne peut pas savoir quelle copie est la bonne.
  // On bloque avant de mélanger un ancien WAL avec une nouvelle base.
  if (fs.existsSync(destBase)) {
    throw new Error(
      `Conflit de migration SQLite: ${srcBase} et ${destBase} existent tous les deux. ` +
      'Aucune base n’a été modifiée.'
    );
  }

  for (const suffix of ['', '-wal', '-shm']) {
    moveFileNoOverwrite(srcBase + suffix, destBase + suffix, actions, conflicts, { critical: suffix === '' });
  }
}

function mergeDirectoryNoOverwrite(srcDir, destDir, actions, conflicts) {
  if (!fs.existsSync(srcDir) || !fs.statSync(srcDir).isDirectory()) return;
  ensureDir(destDir);
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const src = path.join(srcDir, entry.name);
    const dest = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      mergeDirectoryNoOverwrite(src, dest, actions, conflicts);
      try { if (fs.readdirSync(src).length === 0) fs.rmdirSync(src); } catch (_) {}
    } else if (entry.isFile()) {
      moveFileNoOverwrite(src, dest, actions, conflicts);
    }
  }
  try { if (fs.readdirSync(srcDir).length === 0) fs.rmdirSync(srcDir); } catch (_) {}
}

function writeLayoutState(paths, actions, conflicts) {
  const payload = {
    version: DATA_LAYOUT_VERSION,
    updated_at: new Date().toISOString(),
    complete: conflicts.length === 0,
    moved: actions.length,
    conflicts: conflicts.map(item => ({
      source: path.relative(paths.root, item.src),
      destination: path.relative(paths.root, item.dest),
      critical: !!item.critical
    }))
  };
  fs.writeFileSync(paths.layoutState, JSON.stringify(payload, null, 2) + '\n');
  return payload;
}

function migrateLegacyDataLayout(paths, { logger = console.log } = {}) {
  ensureDataLayout(paths);
  const actions = [];
  const conflicts = [];
  const root = paths.root;

  moveSqliteFamily(root, 'foodnote.db', paths.appDb, actions, conflicts);
  moveSqliteFamily(root, 'off.db', paths.offDb, actions, conflicts);

  moveFileNoOverwrite(path.join(root, 'journal.json'), paths.legacyJournal, actions, conflicts);
  moveFileNoOverwrite(path.join(root, 'ciqual_data.json'), paths.ciqualJson, actions, conflicts);

  const ciqualFiles = [
    'alim.xml', 'alim_2025_11_03.xml',
    'compo.xml', 'compo_2025_11_03.xml',
    'grp.xml', 'alim_grp_2025_11_03.xml',
    'const.xml', 'const_2025_11_03.xml',
    'sources.xml'
  ];
  for (const name of ciqualFiles) {
    moveFileNoOverwrite(path.join(root, name), path.join(paths.ciqualDir, name), actions, conflicts);
  }

  moveFileNoOverwrite(path.join(root, 'ciqual_update.log'), paths.ciqualLog, actions, conflicts);
  moveFileNoOverwrite(path.join(root, 'off_update.log'), paths.offLog, actions, conflicts);
  moveFileNoOverwrite(path.join(root, 'ciqual_update.pid'), paths.ciqualPid, actions, conflicts);
  moveFileNoOverwrite(path.join(root, 'off_update.pid'), paths.offPid, actions, conflicts);

  mergeDirectoryNoOverwrite(path.join(root, 'auto_backups'), paths.autoBackupDir, actions, conflicts);
  mergeDirectoryNoOverwrite(path.join(root, 'ocr'), paths.ocrDir, actions, conflicts);

  // Restes connus de l'ancien layout plat : on les classe selon leur durée de vie.
  for (const name of fs.readdirSync(root)) {
    const src = path.join(root, name);
    let st;
    try { st = fs.statSync(src); } catch (_) { continue; }
    if (!st.isFile()) continue;
    if (/^journal_migrated_.*\.json$/i.test(name)) {
      moveFileNoOverwrite(src, path.join(paths.legacyBackupDir, name), actions, conflicts);
    } else if (/^foodnote_before_restore_.*\.db(?:-wal|-shm)?$/i.test(name)) {
      moveFileNoOverwrite(src, path.join(paths.manualBackupDir, name), actions, conflicts);
    } else if (/^foodnote_backup_.*\.db(?:-wal|-shm)?$/i.test(name)) {
      moveFileNoOverwrite(src, path.join(paths.manualBackupDir, name), actions, conflicts);
    } else if (/^foodnote_restore_upload_.*\.db(?:-wal|-shm)?$/i.test(name)) {
      moveFileNoOverwrite(src, path.join(paths.tmpDir, name), actions, conflicts);
    }
  }

  const state = writeLayoutState(paths, actions, conflicts);
  if (actions.length) {
    logger(`[FoodNote Data] migration layout v${DATA_LAYOUT_VERSION}: ${actions.length} élément(s) déplacé(s).`);
  }
  if (conflicts.length) {
    logger(`[FoodNote Data] migration layout v${DATA_LAYOUT_VERSION}: ${conflicts.length} conflit(s) non destructif(s).`);
  }
  return { ...state, actions, conflicts };
}

module.exports = {
  DATA_LAYOUT_VERSION,
  createDataPaths,
  ensureDataLayout,
  migrateLegacyDataLayout
};
