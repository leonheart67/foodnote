# Réorganisation du projet — 2026-09-18

Cette réorganisation ne change pas la logique métier FoodNote. Elle range les scripts et supprime les reliquats de développement qui ne sont plus utilisés.

## Scripts système

Avant, les imports et outils étaient mélangés à la racine (`import_ciqual.py`, `import_off.js`, `start.sh`, etc.). Ils sont maintenant classés sous `scripts/` :

- `scripts/runtime/start.sh`
- `scripts/data/ciqual/{download.py,import.py,update.sh}`
- `scripts/data/openfoodfacts/{import.js,import.py,update.sh}`
- `scripts/maintenance/move-foods.js`
- `scripts/dev/foodnote-static-check.js`
- `scripts/android/build-apk.sh`

Docker, `server.js`, les messages d'administration et `package.json` utilisent directement ces nouveaux chemins.

## JavaScript frontend

Les 56 modules actifs ont été rangés par domaine sans renommer les fichiers et sans modifier leur ordre de chargement :

`core`, `local`, `food`, `capture`, `profile`, `navigation`, `journal`, `sport`, `pages`, `integrations`, `dev`.

Les fichiers déplacés sont identiques à la base validée, sauf deux modifications documentaires nécessaires aux nouveaux chemins : le message d'administration OFF/CIQUAL et le commentaire du build Android.

## Fichiers supprimés

- vieux installateurs de patch Groq/harmonisation déjà intégrés ;
- `fix_midnight.py` (outil one-shot à IP/date codées en dur) ;
- ancienne version de `move_foods.js` remplacée par l'outil maintenance plus complet ;
- `index.html` racine obsolète ;
- backups `public/index.html.bak-*` et backups JS `.bak-*` ;
- snippets/README de migrations ponctuelles ;
- CSS `126-line-meta-popover.css`, non chargé et déjà remplacé par `84-journal-food-items.css` ;
- placeholder racine `ciqual_data.json` ; le fallback CIQUAL intégré utilise maintenant `public/assets/data/ciqual.json`.

## Garde-fous

Le contrôle statique refuse désormais :

- les scripts `.sh`/`.py` ajoutés à la racine ;
- les nouveaux `.js` déposés directement dans `public/assets/js/` au lieu d'un domaine ;
- les fichiers `.bak*` dans `public/`.

Validation effectuée : `npm test`, syntaxe de tous les JS, `server.js`, Python, shell et scripts CIQUAL.


## Données runtime — layout v2

Le volume `database/` a ensuite été structuré en `app/`, `reference/`, `backups/`, `logs/` et `runtime/`. La migration depuis l'ancien layout plat est automatique, idempotente et non destructive via `scripts/runtime/migrate-data-layout.js`. Voir `docs/DATA_LAYOUT.md`.
