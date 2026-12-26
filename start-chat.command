#!/bin/zsh
# Opens the local chat at http://127.0.0.1:8090. Double-click it, or run ./start-chat.command
# Closing this window (or Ctrl+C) stops the chat and the engine it started.
cd "${0:A:h}" || exit 1
[[ -f local.env ]] && { set -a; source ./local.env; set +a; }
U="http://127.0.0.1:${CHAT_PORT:-8090}"
if curl -sf -m 2 -o /dev/null "$U/api/status"; then open "$U"; exit 0; fi
N="$(command -v node || echo /opt/homebrew/bin/node)"; [[ -x "$N" ]] || { echo "Node is not installed. Run ./setup.sh first."; exit 1; }
(for i in {1..40}; do curl -sf -m 1 -o /dev/null "$U/api/status" && { open "$U"; break; }; sleep 0.15; done) &
exec "$N" --disable-warning=ExperimentalWarning server.mjs
