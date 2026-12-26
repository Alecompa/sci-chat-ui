#!/bin/zsh
# Qwen4-35B-A3B (GSQ-RCO IQ3_XXS) on llama.cpp. OpenAI-style address: http://127.0.0.1:8080/v1
# The 21.8 GB n-gram table stays on the SSD (--lazy-mode on); only the model itself (about 14 GB) goes into GPU memory.
#   ./start.sh               64K context
#   CTX=32768 ./start.sh     smaller context
#   MTP=0 ./start.sh         without speculative decoding
ROOT="${0:A:h:h:h}"; source "$ROOT/profiles/env.sh"
D="$MODELS_DIR/qwen4-35b-a3b-gsq-rco"; M="$D/Qwen4-35B-A3B-GSQ-RCO-IQ3_XXS-00001-of-00002.gguf"; T="$D/ngram/Qwen4-35B-A3B-ngram-Q8_0.gguf"; need "$M" "$T"
spec=(--spec-type draft-mtp --spec-draft-n-max 2); [[ "${MTP:-1}" == 0 ]] && spec=()
exec "$LLAMA_SERVER" -m "$M" --ple "$T" \
  --alias qwen4-35b-a3b --host 127.0.0.1 --port "${PORT:-8080}" \
  -ngl 99 -c "${CTX:-65536}" --parallel 1 --jinja \
  --load-mode mmap --lazy-mode on -ot per_layer_token_embd=CPU \
  --cache-ram 512 --ctx-checkpoints 4 \
  --temp 1.0 --top-p 0.95 --top-k 20 --min-p 0.0 \
  "${spec[@]}" "$@"
