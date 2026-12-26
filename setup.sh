#!/bin/zsh
# Sets up the chat on a Mac: checks Node, makes the app's own Python, and fetches the tested engine and the models.
# Everything goes into this folder (python/, tools/, models/). It asks before each download, checks every file, and can be run again at any time.
#   ./setup.sh          everything, step by step
#   ./setup.sh check    only says what is there and what is missing
ROOT="${0:A:h}"; cd "$ROOT" || exit 1; ONLY="$1"; B=b13649
LLAMA="tools/llama.cpp-$B"; URL="https://github.com/ggml-org/llama.cpp/releases/download/$B/llama-$B-bin-macos-arm64.tar.gz"; SHA=fe30049dd00c8a732a3e0896d658db499bc75bfb32a274fac4675ed90f1ac466
[[ -f local.env ]] && source ./local.env
say() { print -P "%B$1%b"; }; ok() { print "  ok       $1"; }; miss() { print "  missing  $1"; }
yes() { [[ "$ONLY" == check ]] && return 1; read -q "?  $1 [y/n] "; local r=$?; print; return $r; }
sha() { shasum -a 256 "$1" | cut -d' ' -f1; }

say "This Mac"
[[ "$(uname -sm)" == "Darwin arm64" ]] || print "  Note: this setup was made for Apple silicon. See docs/ADAPT.md for other machines."
GB=$(( $(sysctl -n hw.memsize) / 1073741824 )); print "  $(sysctl -n machdep.cpu.brand_string), $GB GB of memory, $(df -g . | awk 'NR==2{print $4}') GB free on disk"
(( GB >= 24 )) || print "  Note: the two included models need a Mac with 24 GB or more. See docs/ADAPT.md for smaller ones."

say "Node (runs the app)"
N="$(command -v node || echo /opt/homebrew/bin/node)"
if [[ -x "$N" ]] && "$N" -e 'process.exit(+process.versions.node.split(".")[0] >= 24 ? 0 : 1)'; then ok "Node $("$N" -v)"; else miss "Node 24 or newer. Install it with: brew install node (or from https://nodejs.org)"; [[ "$ONLY" == check ]] || exit 1; fi

say "Python (calculations and plots)"
if [[ -x python/bin/python3 ]] && python/bin/python3 -I -c 'import numpy, scipy.optimize, pandas, matplotlib, sympy, lmfit, iminuit, emcee, corner, uncertainties, sklearn, statsmodels, astropy, networkx, seaborn, h5py, uproot, openpyxl' 2>/dev/null; then ok "python/ with the libraries in requirements.txt"
elif [[ -x python/bin/python3 ]]; then
  miss "some scientific libraries in python/"
  if yes "Download what is missing (about 70 MB, 400 MB on disk)?"; then python/bin/python3 -m pip install --disable-pip-version-check -q --only-binary :all: -r requirements.txt && ok "python/" || miss "Python setup failed, see above"; fi
else
  miss "the app's own Python"; P=""
  for p in /opt/homebrew/bin/python3.14 /opt/homebrew/bin/python3.13 /opt/homebrew/bin/python3.12 "$(command -v python3)" /usr/local/bin/python3; do [[ -x "$p" ]] && "$p" -c 'import sys, venv; sys.exit(sys.version_info < (3, 12))' 2>/dev/null && { P="$p"; break; }; done
  if [[ -z "$P" ]]; then print "  Python 3.12 or newer is needed: brew install python@3.14, then run this again."
  elif yes "Make it with $P and download NumPy, SciPy, matplotlib and the other libraries in requirements.txt (about 640 MB on disk)?"; then "$P" -m venv python && python/bin/python3 -m pip install --disable-pip-version-check -q --only-binary :all: -r requirements.txt && ok "python/" || miss "Python setup failed, see above"; fi
fi

say "Engine (llama.cpp $B)"
if [[ -n "$LLAMA_SERVER" && -x "$LLAMA_SERVER" ]]; then ok "$LLAMA_SERVER (from local.env)"
elif [[ -x "$LLAMA/llama-server" ]]; then ok "$LLAMA"; elif [[ -x "../$LLAMA/llama-server" ]]; then ok "../$LLAMA"
else
  miss "$LLAMA"; if yes "Download it from the llama.cpp releases on GitHub (18 MB)?"; then
    T="$(mktemp -d)"; if curl -fL --progress-bar -o "$T/l.tar.gz" "$URL" && [[ "$(sha "$T/l.tar.gz")" == "$SHA" ]]; then
      mkdir -p "$T/x" tools && tar -xzf "$T/l.tar.gz" -C "$T/x" && F="$(find "$T/x" -name llama-server -type f | head -1)" && [[ -n "$F" ]] && mv "${F:h}" "$LLAMA" && ok "$LLAMA"
    else miss "The download failed or the file is not the expected one; nothing was installed"; fi
  fi
fi

say "Models"
[[ -z "$MODELS_DIR" ]] && { [[ ! -d models && -d ../models ]] && MODELS_DIR="${ROOT:h}/models" || MODELS_DIR="$ROOT/models"; }; print "  Folder: $MODELS_DIR"
for f in profiles/[^_]*/profile.json; do
  "$N" -e 'const p = JSON.parse(require("fs").readFileSync(process.argv[1])), d = p.download; if (d) for (const f of d.files) console.log([p.name, d.repo, d.revision, d.license, d.folder, f.path, f.size, f.sha256].join("\t"))' "$f" > "${TMPDIR:-/tmp}/chat-setup.$$"
  need=0; typeset -a rows; rows=("${(@f)$(<"${TMPDIR:-/tmp}/chat-setup.$$")}"); rm -f "${TMPDIR:-/tmp}/chat-setup.$$"; [[ -z "$rows[1]" ]] && continue
  IFS=$'\t' read -r name repo rev lic rest <<< "$rows[1]"
  for r in $rows; do a=("${(@s:	:)r}"); o="$MODELS_DIR/$a[5]/$a[6]"; [[ -f "$o" && "$(stat -f %z "$o")" == "$a[7]" ]] || need=$(( need + a[7] )); done
  if (( need == 0 )); then ok "$name"; continue; fi
  miss "$name: $(( (need + 500000000) / 1000000000 )) GB to download from huggingface.co/$repo ($lic licence)"
  yes "Download it now? You can stop and carry on later." || continue
  for r in $rows; do
    a=("${(@s:	:)r}"); o="$MODELS_DIR/$a[5]/$a[6]"; [[ -f "$o" && "$(stat -f %z "$o")" == "$a[7]" ]] && continue
    mkdir -p "${o:h}"; print "  ${a[6]:t}"; curl -fL --progress-bar -C - --retry 5 -o "$o.part" "https://huggingface.co/$repo/resolve/$rev/$a[6]" || { miss "stopped; run this again to carry on"; continue; }
    print "  checking the file…"; if [[ "$(sha "$o.part")" == "$a[8]" ]]; then mv "$o.part" "$o"; ok "${a[6]:t}"; else miss "${a[6]:t} is not the expected file. Delete $o.part and try again."; fi
  done
done

print; [[ "$ONLY" == check ]] || print "Start the chat with ./start-chat.command, or double-click it."
