#!/bin/sh
# Usage : sh scripts/dev/verify/run.sh <dossier_projet> <dossier_sortie> [port]
#   Lance un serveur ÉPHÉMÈRE (base vide + jeu de démo déterministe, ta vraie base n'est jamais touchée),
#   puis produit : <sortie>/styles (216 états, empreintes) et <sortie>/smoke.json (erreurs JS/HTTP + textes).
# Prérequis : node, et playwright (npm i --no-save playwright && npx playwright install chromium)
# Variables : VPS / THEMES pour une version rapide, ex. THEMES=light VPS='{"mobile":[390,844]}'
set -e
APP=$(cd "${1:?projet}" && pwd); OUT=${2:?sortie}; PORT=${3:-3190}
HERE=$(cd "$(dirname "$0")" && pwd); mkdir -p "$OUT"; OUT=$(cd "$OUT" && pwd)
DATA=$(mktemp -d)
DATA_DIR=$DATA PORT=$PORT PUBLIC_DIR=$APP/public FOODNOTE_TZ=Europe/Paris node "$APP/server.js" > "$OUT/server.log" 2>&1 &
SP=$!; trap 'kill $SP 2>/dev/null; rm -rf "$DATA"' EXIT
i=0; until curl -sf "http://localhost:$PORT/api/version" >/dev/null 2>&1; do i=$((i+1)); [ $i -gt 40 ] && { echo "serveur non démarré"; cat "$OUT/server.log"; exit 2; }; sleep 0.5; done
node "$HERE/seed.js" "http://localhost:$PORT" > "$OUT/seed.log"
node "$HERE/smoke.js" "$OUT/smoke.json" "http://localhost:$PORT/"
rm -rf "$OUT/styles"; node "$HERE/snapshot.js" "$OUT/styles" "http://localhost:$PORT/" > "$OUT/snapshot.log"
tail -1 "$OUT/snapshot.log"
# Les scénarios modifient les données : ils passent EN DERNIER, après les empreintes.
node "$HERE/flows.js" "http://localhost:$PORT/" | tee "$OUT/flows.txt" || true
