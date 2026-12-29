# JavaScript frontend FoodNote

Les modules restent chargés comme scripts classiques dans `public/index.html`. Leur ordre d'exécution est donc un contrat : **déplacer un fichier ne doit pas modifier son ordre de chargement**.

Répartition :

- `core/` : configuration de build, stockage commun, composants UI et données de base.
- `local/` : backend local/offline de l'APK.
- `food/` : aliments, recherche et ajout manuel.
- `capture/` : capture, OCR, code-barres et IA photo.
- `profile/` : profil, phases et objectifs adaptatifs.
- `navigation/` : navigation desktop/mobile et swipe.
- `journal/` : fonctions spécifiques au journal.
- `sport/` : fonctions spécifiques au sport.
- `pages/` : pages fonctionnelles (Historique, Stats, Récap, Recettes, etc.).
- `integrations/` : diagnostics et Home Assistant/MQTT.
- `dev/` : outils de test frontend non métier.

Le dossier `assets/js/` ne doit plus recevoir directement de nouveaux `.js`. Choisir le propriétaire fonctionnel correspondant.
