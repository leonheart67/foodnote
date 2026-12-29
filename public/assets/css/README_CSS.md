# FoodNote — CSS structuré

`app.css` est le **seul point d'entrée** : il importe les 64 modules de `modules/` dans l'ordre de cascade. Le numéro de chaque module est unique et donne cet ordre.

## Règles (vérifiées par `scripts/dev/foodnote-static-check.js`)

1. **Un fichier par zone d'interface**, numéroté sans doublon. Pas de fichier `-after-*`, `-patch`, `-fix` ni `-override`.
2. **Un correctif va dans le fichier propriétaire** du composant ou de la page, jamais en fin de cascade.
3. **Un seul token de cache `?v=`** : le même dans tous les `@import` d'`app.css` et dans le `<link id="theme-css">` d'`index.html`. Pour déployer un changement CSS, changer ce token aux deux endroits (et uniquement là).
4. **Aucun `<link>` de module ni `<style>` dans `index.html`.**
5. **`!important` : ne pas en ajouter.** Beaucoup existent encore parce qu'ils arbitrent de vraies collisions de règles ; les retirer demande de réécrire le composant concerné. Le plafond est fixé dans le script de contrôle : le baisser quand on en retire.
6. **Tout changement de rendu doit être vérifié** (mobile, tablette, desktop, clair et sombre) avec une vraie comparaison de styles calculés et de positions, pas avec une simple lecture du code.

## Modules (ordre de cascade)

- `01-foundation-layout.css` — Définir les bases visuelles, les surfaces générales, la grille d’application et les règles communes de layout.
- `02-nutrition-macros.css` — Gérer l’apparence des calories, protéines, glucides, lipides, badges macro et cartes nutritionnelles.
- `03-ui-components-core.css` — Définir les composants partagés FoodNote : cartes, états, champs, lignes interactives et éléments réutilisable
- `04-navigation-mobile.css` — Gérer la barre de navigation basse mobile et ses états visuels.
- `05-theme-surfaces.css` — Définir les couleurs de surface, accents visuels et variations clair/sombre conservées dans le rendu validé.
- `06-add-capture.css` — Gérer la structure et les écrans métier du workflow Ajouter : recherche, code-barres, photo, OCR, recette et I
- `07-food-add-meal-context.css` — Gérer uniquement le bouton d’ajout par repas, le sélecteur de repas
- `08-food-add-modal-layout.css` — Définir la structure et les états visuels de la popup Ajouter.
- `09-quick-create-food.css` — Affichage du bouton et de la mini-modale de création rapide d’un aliment depuis la recherche.
- `10-camera-skin.css` — Gérer l'habillage du viseur OCR/code-barres et les états caméra.
- `11-camera-crop.css` — Gérer le layout du shell de recadrage OCR/tableau/recette.
- `12-barcode-flow.css` — Gérer l'état visuel du produit scanné prêt à être ajouté.
- `13-theme-runtime.css` — Maintenir les variables CSS utilisées par l’application au chargement et lors du changement clair/sombre.
- `14-shell-header-sidebar.css` — gérer le shell historique, l’en-tête et la sidebar à leur position d’origine dans la cascade.
- `15-objective-summary-phases.css` — conserver les classes historiques encore utilisées par #page-objectif
- `16-stats-dashboard.css` — gérer la géométrie et la composition propres à Stats (hero, KPI, graphiques, onglets, mois, responsive).
- `17-journal-meals.css` — Gérer la page Journal, les repas, les lignes d’aliments et l’organisation visuelle de la saisie quotidienne.
- `18-components-forms-panels.css` — Conserver, dans leur ordre historique, les composants partagés précédant la normalisation commune des cartes d
- `19-sport-activity-theme.css` — Gérer le bloc d’activité Sport, son état vide, le bouton d’ajout et la barre de déficit.
- `20-sport-dashboard-theme.css` — Gérer la carte de date Sport, le carrousel de jours, les indicateurs d’activité et le résumé kcal.
- `21-page-cards-theme.css` — Centraliser la couche de normalisation visuelle commune aux cartes principales, sous-surfaces, héros, panneaux
- `22-journal-summary-sticky.css` — Gérer le résumé journalier, les macros visibles et les comportements sticky du Journal.
- `23-page-layout.css` — Gérer la largeur des pages, le cadrage mobile et le reset de mouvement global lié au shell.
- `24-global-elements-theme.css` — Appliquer les tokens de thème au shell, à la navigation, aux tableaux, champs et textes partagés.
- `25-buttons-theme.css` — Conserver la couche de thème historique commune aux boutons, boutons icône, actions rondes et variantes primai
- `26-links-theme.css` — Conserver la couleur globale historique des liens pendant la migration CSS.
- `27-recap-dashboard.css` — Gérer les cartes Récap, badges, tuiles, alertes, indicateurs et grilles du récapitulatif.
- `28-add-capture-states.css` — Gérer uniquement les états visuels de la modale Ajouter, OCR, recette et résultats IA.
- `29-profile-objectives.css` — Gérer les cartes d’objectifs, phases, règles nutritionnelles et panneaux d’aide du profil/objectifs.
- `30-theme-bridges.css` — Relier les noms de variables conservés par compatibilité au thème clair/sombre validé.
- `31-journal-macro-cards.css` — Gérer les cartes calories/protéines/glucides/lipides du Journal et leurs couleurs métier.
- `32-database-explorer.css` — Gérer l’apparence de l’explorateur SQLite, CIQUAL et OpenFoodFacts côté interface.
- `33-notifications-inline.css` — Gérer les messages inline, alertes non bloquantes et états de retour utilisateur.
- `34-diagnostics.css` — Gérer l'apparence de la carte diagnostics et du badge de version.
- `35-mqtt-home-assistant.css` — Gérer l'apparence de la carte Home Assistant / MQTT.
- `36-recipes.css` — Gérer l'apparence de la page Recettes, de l'éditeur et des suggestions de recettes.
- `37-recipe-variants.css` — présentation du sélecteur de variantes et du choix au moment d'ajouter au journal.
- `38-data-anomalies.css` — Gérer l'apparence du centre d'anomalies et de sa bannière.
- `39-design-base.css` — Compatibilité visuelle historique encore nécessaire avant les modules 71-*.
- `40-design-tokens.css` — Définir les tokens design de haut niveau : couleurs, rayons, ombres, poids et dimensions partagées.
- `41-design-shell-structure.css` — conserver à la même position de cascade les règles de shell/navigation encore nécessaires après nettoyage des 
- `42-design-compat-tokens.css` — conserver les alias de variables historiques encore consommés par les anciens composants.
- `43-design-page-structure.css` — conserver temporairement les règles de layout/page qui se trouvaient après les alias de compatibilité dans 71-
- `44-recap-page-theme.css` — Gérer la couche de thème propre à la page Récap extraite de l’ancien fichier de design global.
- `45-design-page-styles.css` — Conserver temporairement les règles de page situées après le premier bloc Récap extrait de 71-design-tokens.cs
- `46-objective-page-theme.css` — Gérer les styles du constructeur de programme, des phases et des tuiles Objectif extraits de l’ancienne couche
- `47-history-stats-day-cards.css` — apparence partagée des listes et cartes journalières actives d’Historique et Stats.
- `48-design-variables.css` — Relier les anciens noms de variables aux tokens design actuels pour éviter les ruptures.
- `49-typography-page-shell.css` — Définir la typographie commune, les titres, les espacements de pages et les panneaux transverses.
- `50-profile-menu.css` — Gérer le bouton profil, son avatar et son menu déroulant.
- `51-journal-sport-carousels.css` — Gérer les carrousels de jours, cartes de navigation temporelle et états associés.
- `52-trophees.css`
- `53-journal-food-items.css` — Gérer les groupes de repas, aliments, lignes compactes et boutons rapides du Journal.
- `54-capture-launcher-buttons.css` — Gérer les boutons de lancement Recherche, code-barres, photo, tableau nutritionnel, recette et texte IA.
- `55-mobile-swipe-motion.css` — Gérer les gestes horizontaux, les règles touch-action et les micro-animations de navigation mobile.
- `56-shared-page-components.css` — Gérer les composants transverses qui ne sont pas rattachés à une seule page métier.
- `57-frequent-foods.css` — Affichage du bouton “aliments fréquents”, du contenu de la liste et du toast de confirmation.
- `58-recap-objective-pages.css` — Gérer les composants visuels propres aux pages Récap, Statistiques et Objectifs.
- `59-mesures-recipe-manual.css`
- `60-bdd-origin-search.css`
- `61-frequent-foods-tabs.css` — navigation interne du popover Fréquents/Hier.
- `62-recipes-editor-page.css` — Gérer l’apparence de la page Recettes construite par 92-recipes.js
- `63-food-aliases-page.css` — style du panneau Bases de données de fusion / suppression des noms alternatifs.
- `64-ia-config-panel.css`
