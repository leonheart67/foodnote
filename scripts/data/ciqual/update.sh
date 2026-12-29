#!/bin/sh
# FoodNote — mise à jour CIQUAL officielle.
# Rôle : orchestrer le téléchargement des XML CIQUAL puis l'import local.
# Gère : téléchargement atomique via download.py, import via import.py,
#        écriture dans DATA_DIR/reference et logs stdout/stderr capturés par server.js.
# Ne doit pas gérer : routes HTTP, affichage frontend, recherche alimentaire ou logique SQLite applicative.

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
APP_DIR="${APP_DIR:-$(CDPATH= cd -- "$SCRIPT_DIR/../../.." && pwd)}"
DATA_DIR="${DATA_DIR:-/data}"
REFERENCE_DIR="${FOODNOTE_REFERENCE_DIR:-$DATA_DIR/reference}"
CIQUAL_DIR="${CIQUAL_DIR:-$REFERENCE_DIR/ciqual}"
PYTHON_BIN="${PYTHON_BIN:-python3}"
# Par défaut on ne retélécharge pas un XML local déjà présent et validé MD5.
# Pour forcer : FORCE_CIQUAL_DOWNLOAD=1 /app/scripts/data/ciqual/update.sh
FORCE_CIQUAL_DOWNLOAD="${FORCE_CIQUAL_DOWNLOAD:-0}"
CIQUAL_DOWNLOAD_RETRIES="${CIQUAL_DOWNLOAD_RETRIES:-5}"
CIQUAL_DOWNLOAD_TIMEOUT="${CIQUAL_DOWNLOAD_TIMEOUT:-300}"
export DATA_DIR
export FOODNOTE_REFERENCE_DIR="$REFERENCE_DIR"
export CIQUAL_DIR
export OFF_DB="${OFF_DB:-$REFERENCE_DIR/off.db}"

DOWNLOAD_SCRIPT="$SCRIPT_DIR/download.py"
IMPORT_SCRIPT="$SCRIPT_DIR/import.py"
JSON_OUT="$REFERENCE_DIR/ciqual_data.json"
DB_OUT="$OFF_DB"

echo "[CIQUAL] FoodNote — mise à jour officielle ANSES"
echo "[CIQUAL] Début : $(date -Iseconds)"
echo "[CIQUAL] DATA_DIR=$DATA_DIR"
echo "[CIQUAL] CIQUAL_DIR=$CIQUAL_DIR"
echo "[CIQUAL] DB_OUT=$DB_OUT"
echo "[CIQUAL] APP_DIR=$APP_DIR"

mkdir -p "$CIQUAL_DIR" "$REFERENCE_DIR"

if [ ! -f "$DOWNLOAD_SCRIPT" ]; then
  echo "[CIQUAL] ERREUR : $DOWNLOAD_SCRIPT introuvable" >&2
  exit 2
fi
if [ ! -f "$IMPORT_SCRIPT" ]; then
  echo "[CIQUAL] ERREUR : $IMPORT_SCRIPT introuvable" >&2
  exit 2
fi

DOWNLOAD_ARGS="--dest $CIQUAL_DIR --retries $CIQUAL_DOWNLOAD_RETRIES --timeout $CIQUAL_DOWNLOAD_TIMEOUT"
if [ "$FORCE_CIQUAL_DOWNLOAD" = "1" ]; then
  DOWNLOAD_ARGS="$DOWNLOAD_ARGS --force"
fi

echo "[CIQUAL] Étape 1/2 — téléchargement/validation des XML officiels"
# shellcheck disable=SC2086
"$PYTHON_BIN" "$DOWNLOAD_SCRIPT" $DOWNLOAD_ARGS

echo "[CIQUAL] Étape 2/2 — import XML vers JSON + SQLite"
"$PYTHON_BIN" "$IMPORT_SCRIPT" --data-dir "$CIQUAL_DIR" --json-out "$JSON_OUT" --db-out "$DB_OUT"

echo "[CIQUAL] Fin : $(date -Iseconds)"
echo "[CIQUAL] Mise à jour terminée"
