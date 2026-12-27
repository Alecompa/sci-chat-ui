#!/bin/zsh
# Qwen4-35B-A3B Uncensored v1.2 by tanarchy (GSQ-RCO IQ3_XXS) on llama.cpp. OpenAI-style address: http://127.0.0.1:8080/v1
# Same settings as profiles/qwen4-35b-a3b, and the same n-gram table and picture file (taken from that model's folder).
# The 21.8 GB n-gram table stays on the SSD (--lazy-mode on); only the model itself (about 14 GB) goes into GPU memory.
#   ./start.sh               64K context
#   CTX=32768 ./start.sh     smaller context
#   MTP=0 ./start.sh         without speculative decoding
#   VISION=1 ./start.sh      can also see pictures; takes about 1 GB more memory
ROOT="${0:A:h:h:h}"; source "$ROOT/profiles/env.sh"
D="$MODELS_DIR/qwen4-35b-a3b-gsq-rco"; M="$MODELS_DIR/qwen4-35b-a3b-uncensored-gsq-rco/Qwen4-35B-A3B-Uncensored-GSQ-RCO-IQ3_XXS-00001-of-00002.gguf"; T="$D/ngram/Qwen4-35B-A3B-ngram-Q8_0.gguf"; need "$M" "$T"
# Pictures, fast writing and a 32K context together pin about 20 GB. On a 24 GB Mac macOS then cannot even open an iPhone photo, so fast writing gives way.
[[ "$VISION" == 1 && -z "$MTP" ]] && (( ${CTX:-65536} > 16384 && $(sysctl -n hw.memsize) < 30000000000 )) && MTP=0
see=(); V="$D/mmproj-Qwen4-35B-A3B-BF16.gguf"; if [[ "$VISION" == 1 ]]; then [[ -f "$V" ]] && see=(--mmproj "$V" --image-max-tokens 1024) || echo "Missing $V, so pictures cannot be seen. Run ./setup.sh to fetch it." >&2; fi
spec=(--spec-type draft-mtp --spec-draft-n-max 2); [[ "${MTP:-1}" == 0 ]] && spec=()
exec "$LLAMA_SERVER" -m "$M" --ple "$T" \
  --alias qwen4-35b-a3b-uncensored --host 127.0.0.1 --port "${PORT:-8080}" \
  -ngl 99 -c "${CTX:-65536}" --parallel 1 --jinja \
  --load-mode mmap --lazy-mode on -ot per_layer_token_embd=CPU \
  --cache-ram 512 --ctx-checkpoints 4 \
  --temp 1.0 --top-p 0.95 --top-k 20 --min-p 0.0 \
  "${spec[@]}" "${see[@]}" "$@"
