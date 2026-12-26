#!/bin/zsh
# Muse Glimmer 1.5 30B (GSQ-RCO IQ3_XXS) on llama.cpp, build b13649. OpenAI-style address: http://127.0.0.1:8080/v1
#   ./start.sh               64K context
#   CTX=32768 ./start.sh     smaller context
#   DRAFT=0 ./start.sh       without the DFlash drafter
ROOT="${0:A:h:h:h}"; source "$ROOT/profiles/env.sh"
D="$MODELS_DIR/muse-glimmer-1.5-30b/gsq-rco"; M="$D/Muse-Glimmer-1.5-30B-GSQ-RCO-IQ3_XXS.gguf"; S="$D/dflash-Muse-Glimmer-1.5-30B-Q4_K.gguf"; need "$M"
spec=(); [[ "${DRAFT:-1}" == 0 ]] || { need "$S"; spec=(--model-draft "$S" -ngld 99 --spec-type draft-dflash --spec-draft-n-max "${NMAX:-7}"); }
exec "$LLAMA_SERVER" -m "$M" \
  --alias muse-glimmer-1.5-30b --host 127.0.0.1 --port "${PORT:-8080}" \
  -ngl 99 -c "${CTX:-65536}" --parallel 1 --jinja \
  --cache-ram 512 --ctx-checkpoints 4 \
  --temp 1.0 --top-p 0.95 --top-k 64 --min-p 0.0 \
  "${spec[@]}" "$@"
