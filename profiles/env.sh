# Shared by every start.sh: finds the model files and llama-server. Put your own values in local.env, next to start-chat.command.
[[ -f "$ROOT/local.env" ]] && source "$ROOT/local.env"
# Model files: MODELS_DIR, else models/ here, else models/ one folder up.
if [[ -z "$MODELS_DIR" ]]; then for d in "$ROOT/models" "$ROOT/../models"; do [[ -d "$d" ]] && { MODELS_DIR="${d:A}"; break; }; done; fi
: "${MODELS_DIR:=$ROOT/models}"
# Engine: LLAMA_SERVER, else the tested build in tools/, else whatever is installed.
if [[ -z "$LLAMA_SERVER" ]]; then for f in "$ROOT/tools/llama.cpp-b13649/llama-server" "$ROOT/../tools/llama.cpp-b13649/llama-server" "$(command -v llama-server)" /opt/homebrew/bin/llama-server; do [[ -x "$f" ]] && { LLAMA_SERVER="$f"; break; }; done; fi
[[ -x "$LLAMA_SERVER" ]] || { echo "llama-server was not found. Run ./setup.sh, or set LLAMA_SERVER in local.env." >&2; exit 1; }
need() { for f in "$@"; do [[ -f "$f" ]] || { echo "Missing model file: $f. Run ./setup.sh, or set MODELS_DIR in local.env." >&2; exit 1; }; done; }
