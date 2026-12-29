# Vérification avant déploiement

Un seul but : prouver qu'une modification (CSS ou JS) n'a pas cassé l'affichage ni le JS.
Test réel, sur un serveur éphémère avec une base de démonstration : **ta vraie base n'est jamais touchée**.

## Préparer (une fois)
    npm i --no-save playwright && npx playwright install chromium

## Utiliser
    # 1) AVANT de modifier : photographier l'état de référence
    sh scripts/dev/verify/run.sh . /tmp/ref
    # 2) modifier le code, puis photographier le nouvel état
    sh scripts/dev/verify/run.sh . /tmp/new
    # 3) comparer
    node scripts/dev/verify/compare.js /tmp/ref /tmp/new

Durée complète : environ 9 minutes (216 états = 3 tailles d'écran x 2 thèmes x 36 pages/états).
Version rapide : `THEMES=light VPS='{"mobile":[390,844]}' sh scripts/dev/verify/run.sh . /tmp/ref` (1,5 min).
Si playwright n'est pas trouvé : `PLAYWRIGHT_PATH=/chemin/vers/node_modules/playwright`.

## Scénarios de bout en bout (`flows.js`)
Lancés automatiquement par `run.sh` (résultat dans `<sortie>/flows.txt`) : pas de séance de sport préremplie un jour sans entrée,
recherche qui s'affiche vite même si OpenFoodFacts est très lent, repas réutilisé à l'ajout suivant. Ajoute un scénario ici
à chaque bug corrigé : c'est ce qui l'empêche de revenir.

## Lire le résultat
`compare.js` liste, état par état, les éléments dont une propriété calculée ou la position/taille a changé,
puis les erreurs JS/HTTP. Code retour 1 s'il y a une différence ou une erreur.

Bruit connu, à ignorer : `x_freq-bubble`, `x_program-page`, `page_donnees` (chemin de la base temporaire),
le toast `#save-status`, la notification `#fn-notification-inline` (selon le timing), et les différences de texte
de `page_donnees`. Toute autre différence est réelle : vérifier qu'elle est voulue.

## Pièges appris
- `getComputedStyle(el).cssText` est VIDE en Chromium headless : un comparateur qui l'utilise affiche toujours « 0 différence ».
  `snapshot.js` lit ~110 propriétés une à une + la position/taille. Validé : une régression volontaire donne 36/36 états différents.
- Ne pas lancer deux comparaisons en parallèle (le bruit de timing augmente).
- L'heure est figée au 2026-12-29 09:00 (Europe/Paris) pour des résultats reproductibles.
- Ne couvre pas : caméra, scan code-barres, OCR, IA (réseau). À tester à la main sur téléphone.
