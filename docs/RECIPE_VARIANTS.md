# Variantes de recettes

Depuis la version du 3 novembre 2026, une recette FoodNote possède une variante historique **Classique** et peut contenir des variantes supplémentaires.

## Modèle

- Le nom, la photo, la description et les notes restent communs à la recette.
- La variante `base` (affichée « Classique ») utilise les colonnes historiques de `recipes` et la table `recipe_ingredients`.
- Les variantes supplémentaires sont stockées dans `recipes.variants_json`.
- `recipes.default_variant_id` désigne la variante utilisée par défaut dans la recherche et l'ajout rapide.
- Chaque variante possède ses propres ingrédients, portions, poids final et éventuel override nutritionnel.

Ce choix garde une compatibilité totale avec les recettes existantes : une base créée avant cette évolution est migrée par ajout de colonnes uniquement, sans réécriture des recettes existantes.

## Journal

Lorsqu'une recette possède plusieurs variantes, l'utilisateur choisit la variante à ajouter. Le Journal reçoit les valeurs nutritionnelles calculées au moment de l'ajout et le nom de la variante, ce qui conserve l'historique même si la recette est modifiée ensuite.
