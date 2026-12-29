#!/usr/bin/env bash
# FoodNote — préparation de l'APK autonome (mode local).
# Bascule le build-config vers 'local', synchronise public/ vers android/,
# puis restaure le build-config serveur (public/ reste utilisable sur ton instance).
set -e
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"

CFG="public/assets/js/core/00-build-config.js"

echo "→ Bascule build-config vers LOCAL (APK autonome)"
cp public/assets/js/core/00-build-config.local.js "$CFG"

echo "→ Synchronisation Capacitor (copie public/ dans android/)"
npx cap sync android

echo "→ Restauration build-config SERVEUR (public/ reste en mode serveur)"
cp public/assets/js/core/00-build-config.server.js "$CFG"

echo ""
echo "✓ Sync terminée. L'APK embarque le mode LOCAL ; ton instance reste en SERVEUR."
echo "  Pour builder l'APK :"
echo "    npx cap open android      # ouvre Android Studio"
echo "  puis  Build > Build Bundle(s) / APK(s) > Build APK(s)."
