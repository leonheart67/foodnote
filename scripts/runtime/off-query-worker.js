'use strict';
// Exécute les requêtes SQLite de la base OpenFoodFacts HORS du thread principal.
// Un scan de plusieurs millions de lignes (surtout sur disque réseau) bloquait tout le serveur.
const { parentPort } = require('worker_threads');
const Database = require('better-sqlite3');
let db = null, dbPath = null;
parentPort.on('message', (m) => {
  try {
    if (!db || dbPath !== m.dbPath) {
      try { if (db) db.close(); } catch (_) {}
      db = new Database(m.dbPath, { readonly: true, fileMustExist: true });
      dbPath = m.dbPath;
    }
    const rows = db.prepare(m.sql).all(...(m.params || []));
    parentPort.postMessage({ id: m.id, rows });
  } catch (e) {
    parentPort.postMessage({ id: m.id, error: String(e && e.message || e) });
  }
});
