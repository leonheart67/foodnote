# Scripts FoodNote

Ce dossier contient uniquement les scripts d'exploitation et de développement encore utiles.

- `runtime/` : point d'entrée du conteneur.
- `data/ciqual/` : téléchargement et import des données CIQUAL.
- `data/openfoodfacts/` : import et mise à jour OpenFoodFacts.
- `maintenance/` : outils manuels d'administration, jamais appelés automatiquement par le serveur.
- `dev/` : contrôles statiques, outils développeur et `dev/verify/` (comparaison avant/après de l'affichage et du JS, voir son README).
- `android/` : préparation du client Android/Capacitor.

Règle : ne pas ajouter de script de patch temporaire ici. Si un essai n'est pas retenu, il est rollbacké. Si une fonctionnalité est retenue, elle est intégrée dans le code propriétaire.
