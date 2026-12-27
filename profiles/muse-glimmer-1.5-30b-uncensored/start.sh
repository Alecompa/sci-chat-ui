#!/bin/zsh
# Muse Glimmer 1.5 30B Uncensored (IQ3_S) on llama.cpp, build b13649. OpenAI-style address: http://127.0.0.1:8080/v1
# Same settings as profiles/muse-glimmer-1.5-30b, and the same DFlash drafter file (it is taken from that model's folder).
#   CTX=32768 ./start.sh     smaller context
#   DRAFT=0 ./start.sh       without the DFlash drafter
ROOT="${0:A:h:h:h}"; source "$ROOT/profiles/env.sh"
M="$MODELS_DIR/muse-glimmer-1.5-30b-uncensored/Muse-Glimmer-1.5-30B-Uncensored-IQ3_S.gguf"; S="$MODELS_DIR/muse-glimmer-1.5-30b/gsq-rco/dflash-Muse-Glimmer-1.5-30B-Q4_K.gguf"; need "$M"
spec=(); [[ "${DRAFT:-1}" == 0 ]] || { need "$S"; spec=(--model-draft "$S" -ngld 99 --spec-type draft-dflash --spec-draft-n-max "${NMAX:-7}"); }
exec "$LLAMA_SERVER" -m "$M" \
  --alias muse-glimmer-1.5-30b-uncensored --host 127.0.0.1 --port "${PORT:-8080}" \
  -ngl 99 -c "${CTX:-65536}" --parallel 1 --jinja \
  --cache-ram 512 --ctx-checkpoints 4 \
  --temp 1.0 --top-p 0.95 --top-k 64 --min-p 0.0 \
  "${spec[@]}" "$@"
