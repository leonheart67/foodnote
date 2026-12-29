#!/bin/sh
# FoodNote — mise à jour OpenFoodFacts.
# Rôle : lancer l’import OFF robuste vers DATA_DIR/reference/off.db.
# Gère : orchestration de l’import Node/Python.
# Ne doit pas gérer : routes HTTP, rendu frontend ni CIQUAL.
set -eu
SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
: "${DATA_DIR:=/data}"
REFERENCE_DIR="${FOODNOTE_REFERENCE_DIR:-$DATA_DIR/reference}"
LOG_DIR="${FOODNOTE_LOG_DIR:-$DATA_DIR/logs}"
: "${OFF_DB:=$REFERENCE_DIR/off.db}"
export DATA_DIR OFF_DB
export FOODNOTE_REFERENCE_DIR="$REFERENCE_DIR"
export FOODNOTE_LOG_DIR="$LOG_DIR"
mkdir -p "$REFERENCE_DIR" "$LOG_DIR"

# v10.50 : on lance import.py, qui délègue à import.js si présent,
# et contient aussi un fallback Python avec csv.field_size_limit augmenté.
python3 "$SCRIPT_DIR/import.py"
