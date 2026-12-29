# Architecture de fichiers FoodNote

## Racine

La racine contient seulement les points d'entrée et la configuration du projet : `server.js`, `package.json`, Docker/Compose et Capacitor.

## Frontend

`public/` contient le frontend réellement servi par Express. `public/index.html` est l'unique document HTML principal. Les modules JavaScript sont rangés par domaine et leur ordre de chargement reste contrôlé par `index.html`.

## Scripts

Les scripts sont regroupés sous `scripts/` par responsabilité. Les chemins sont utilisés directement par `server.js`, Docker et les commandes npm ; aucun alias de compatibilité n'est conservé à la racine.

## Données

Le volume runtime est monté sur `/data` (`./database` côté hôte par défaut) et utilise le **layout v2** :

- `/data/app/` : base SQLite FoodNote ;
- `/data/reference/` : OpenFoodFacts, CIQUAL JSON et XML ;
- `/data/backups/` : sauvegardes automatiques/manuelles/legacy ;
- `/data/logs/` : journaux des imports ;
- `/data/runtime/` : PID et temporaires.

Voir `docs/DATA_LAYOUT.md` pour la migration automatique depuis l'ancien layout plat.

Le code ne doit pas dépendre de copies de bases, XML ou logs placées à la racine du dépôt.

## Patches

Les anciens installateurs de patch ne sont pas conservés dans la distribution. Le projet doit refléter directement l'état intégré actuel. Un essai non validé est rollbacké, pas empilé sous forme de correctif supplémentaire.
