# FoodNote

Application nutritionnelle self-hosted avec journal, recherche alimentaire, CIQUAL/OpenFoodFacts, OCR, IA Groq et client Android Capacitor.

## Structure du projet

```text
FoodNote/
├── server.js                  # API Express + SQLite
├── package.json               # dépendances et commandes npm
├── Dockerfile
├── docker-compose.yml
├── capacitor.config.json
├── public/                    # frontend servi par FoodNote (JS rangé par domaine)
├── scripts/
│   ├── runtime/               # démarrage du conteneur
│   ├── data/
│   │   ├── ciqual/            # téléchargement/import/mise à jour CIQUAL
│   │   └── openfoodfacts/     # import/mise à jour OpenFoodFacts
│   ├── maintenance/           # outils manuels d'administration
│   ├── dev/                   # contrôles développeur
│   └── android/               # build/synchronisation Capacitor
├── docs/                      # documentation projet
└── database/                  # volume runtime local (créé/migré automatiquement)
```

Les données runtime appartiennent au volume `/data` (`./database` côté hôte). Elles sont rangées sous `app/`, `reference/`, `backups/`, `logs/` et `runtime/`. Voir `docs/DATA_LAYOUT.md`.

## Commandes utiles

```bash
npm test
npm start
npm run data:migrate
DATA_DIR=./database npm run ciqual:update
DATA_DIR=./database npm run off:update
npm run android:sync
```

Avec Docker :

```bash
docker compose build
docker compose up -d
```

Les scripts ponctuels ou installateurs de patch ne doivent pas être ajoutés à la racine. Une fonctionnalité intégrée doit vivre directement dans son module définitif.
