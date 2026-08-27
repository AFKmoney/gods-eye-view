#!/usr/bin/env bash
# God's Eye View — démarrage/rechargement (mode open source intégral)
# Usage : bash scripts/start-gev.sh  (ou : bash scripts/start-gev.sh --kill)
set -u
cd "$(dirname "$0")/.."

if [[ "${1:-}" == "--kill" ]]; then
  pkill -f "vite --host" 2>/dev/null && echo "Serveur arrêté." || echo "Aucun serveur en cours."
  exit 0
fi

pkill -f "vite --host" 2>/dev/null
sleep 2

echo "Démarrage de God's Eye View (port 3000)…"
nohup node_modules/.bin/vite --host 0.0.0.0 --port 3000 --strictPort > /tmp/gev-server.log 2>&1 &
sleep 8
if curl -sf -o /dev/null http://localhost:3000/; then
  echo "✓ App en ligne : http://localhost:3000/"
else
  echo "✗ Échec — vérifier /tmp/gev-server.log"
  exit 1
fi
