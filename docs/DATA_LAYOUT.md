# Arborescence des données FoodNote — layout v2

Le volume Docker reste monté sur `/data` (par défaut `./database` côté hôte), mais son contenu est désormais classé par responsabilité.

```text
database/                       # /data dans le conteneur
├── app/
│   ├── foodnote.db             # base applicative principale
│   ├── foodnote.db-wal         # fichiers SQLite gérés automatiquement
│   ├── foodnote.db-shm
│   └── legacy/
│       └── journal.json        # uniquement si une très ancienne installation doit être migrée
│
├── reference/
│   ├── off.db                  # OpenFoodFacts + table CIQUAL locale
│   ├── off.db-wal
│   ├── off.db-shm
│   ├── ciqual_data.json        # export JSON CIQUAL local
│   └── ciqual/
│       ├── alim.xml
│       ├── compo.xml
│       ├── grp.xml
│       ├── const.xml
│       └── sources.xml
│
├── backups/
│   ├── auto/                   # sauvegardes automatiques journalières
│   ├── manual/                 # sauvegardes avant restauration / anciennes copies manuelles
│   └── legacy/                 # sauvegardes créées lors d'anciennes migrations
│
├── logs/
│   ├── ciqual_update.log
│   └── off_update.log
│
└── runtime/
    ├── ciqual_update.pid
    ├── off_update.pid
    ├── data-layout.json        # état de la migration du layout
    ├── ocr/                    # fichiers temporaires OCR
    └── tmp/                    # uploads/restores/backups temporaires
```

## Migration automatique

Au démarrage, `scripts/runtime/migrate-data-layout.js` déplace automatiquement l'ancien layout plat :

- `database/foodnote.db` → `database/app/foodnote.db`
- `database/off.db` → `database/reference/off.db`
- XML CIQUAL → `database/reference/ciqual/`
- `database/ciqual_data.json` → `database/reference/ciqual_data.json`
- `database/auto_backups/` → `database/backups/auto/`
- logs → `database/logs/`
- PID et temporaires → `database/runtime/`

La migration est idempotente et n'écrase jamais un fichier existant.

### Conflit de bases

Si l'ancienne base `database/foodnote.db` et la nouvelle `database/app/foodnote.db` existent toutes les deux, le démarrage s'arrête volontairement. FoodNote ne choisit jamais arbitrairement entre deux bases utilisateur.

Même principe pour `off.db` : aucune fusion SQLite risquée n'est tentée.

## Docker

Le montage ne change pas :

```yaml
volumes:
  - ${FOODNOTE_DATA_DIR:-./database}:/data
```

La réorganisation est donc interne au volume et ne nécessite pas un second volume Docker.
