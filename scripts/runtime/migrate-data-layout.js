#!/usr/bin/env node
'use strict';

/**
 * FoodNote — migration de l'ancien volume /data plat vers l'arborescence v2.
 * Rôle : être appelable seul (Docker/startup/maintenance) avant tout accès SQLite.
 * Ne doit pas gérer : schéma de base, import CIQUAL/OFF ou logique applicative.
 */

const { createDataPaths, migrateLegacyDataLayout } = require('./data-layout');

try {
  const paths = createDataPaths(process.env.DATA_DIR || '/data');
  const result = migrateLegacyDataLayout(paths);
  console.log(`[FoodNote Data] layout v${result.version} prêt dans ${paths.root}`);
} catch (error) {
  console.error('[FoodNote Data] migration impossible:', error.message);
  process.exit(1);
}
