# Changing the model, the prompts, the tools or the engine

Restart the app after a change, except for prompt texts: those count from the next message.

| You want to change | Edit |
|---|---|
| What every model is told | `prompts/system.md` |
| What one model is told on top of that | `profiles/<model>/prompt.md` |
| Rules added only for some tasks | `prompts/rewrite.md`, `translate.md`, `shorten.md`, `list.md`, `snippet.md`, `explain.md`, `repair.md` |
| Helpers and rules for one field of research | `prompts/fields/`, see below |
| The second opinion, the summary | `prompts/review.md`, `prompts/summary.md` |
| What is said with a picture | `prompts/picture.md` |
| What is said when a question is about a figure in a PDF: first line for a model that can see, second line for one that cannot | `prompts/pages.md` |
| How a tool is described, or switch one off | `tools/builtin.json` |
| Add a tool | a new file in `tools/` |
| Temperature, thinking limits, document limits, colour | `profiles/<model>/profile.json` |
| How the engine starts | `profiles/<model>/start.sh` |
| Default model, context sizes, picture size, disk space for saved reading | `config.json` |
| How figures look | `lib/py/matplotlibrc` (dark-mode colours: `DARK` in `public/rich.js`; keep the fixed colours in `lib/py/chat_backend.py` the same) |
| Python libraries | `requirements.txt`, see below |
| Where files are on this computer, ports, keys | `local.env` (copy `local.env.example`) |

`prompts/shorten.md` has two lines: the first is always used, the second only for texts over 20 words, with `{words}` and `{limit}` filled in. Which words in a message call for which rule is in `lib/prompts.mjs` (`RE`), for English and Italian.

## Add your field

The general instructions name no field of research. What only one field needs goes into a file of its own in `prompts/fields/`, and is added to a message only when its words call for it. `nuclear-astrophysics.md` is the example:

```
When: gamow, thermonuclear, kT, GK, MK, /a pattern/
[What the model should know: functions, conventions, usual units.]
```

The first line lists the words. A word with a capital letter has to match exactly, so MK does not match mK; other words match in any case. Text between slashes is a regular expression. Files that begin with `_` are ignored. Delete the file if you do not need it.

A line such as "Give concentrations in mM and temperatures in °C" is enough for many fields. Functions go into `lib/py/run.py` (Python) and `public/rich.js` or `public/draw.js` (live snippets), units and constants into `public/phys.js`, which both use. Say how many functions there are: told only that some are "built in", Qwen4 spent a call looking for more.

## Add a model on llama.cpp

1. Copy `profiles/qwen4-35b-a3b` to `profiles/my-model`. The folder name is the model's id: use small letters, digits, dots and dashes.
2. In `start.sh`, set the path of your GGUF file, set `--alias my-model` (the same as the folder name), and remove the options that belong to Qwen4 (`--ple`, `--lazy-mode`, `-ot`, `--spec-type`). Keep `"$@"` at the end: the app uses it for saved reading.
3. In `profile.json`, change `name`, `about`, `color` (light and dark), and remove `download` and `pi`.
4. Start the app, choose the model, and run the test questions: `node tests/run.mjs`.
5. Adjust `prompt.md` and `profile.json` to what you see.

To take a model out, delete its folder or put `_` in front of its name.

## Use another engine

Ollama, LM Studio, MLX, vLLM or a server elsewhere: copy `profiles/_example-other-engine` to a name without `_`, then set `engine.url` and `engine.model`.

```json
"engine": { "type": "openai", "url": "http://127.0.0.1:11434/v1", "model": "name-on-that-server", "context": 32768 }
```

The app then uses whatever runs at that address. Add `"start": "start.sh"` if the app should start it itself; the script gets `PORT` and `CTX`. For a server that needs a key, put the key in `local.env` and its name in the profile: `"keyEnv": "MY_SERVER_KEY"`. Extra fields for each request go in `"request": {}`.

Only llama.cpp has saved reading, exact context shares, reading progress and thinking limits. With other engines the app works without them and estimates the shares. This path is tested with a stand-in server, not with each of these programs.

If the address is not on your own computer, your messages and documents go there.

## `profile.json`

| Field | Meaning |
|---|---|
| `order` | Place in the list |
| `base` | Marks an alternative version of another model: the `name` of the original. Both then share one row in the model menu, with a switch, or a list if there are several versions. The switch is labelled with the rest of the name: `Qwen4 35B Uncensored` with base `Qwen4 35B` gives **Uncensored**. **Check with…** lists it last for that model's answers, because close relatives tend to make the same mistakes. |
| `efforts`, `effort` | Thinking levels the model has (`off`, `low`, `medium`, `high`), and the one to start with |
| `thinking` | Most tokens it may think, per level |
| `rewriteThinking` | Smaller limits for rewriting at the lowest level, for models that draft the text twice. Leave it out otherwise. |
| `sampling` | Sent with each message, for example `{ "temperature": 0.6 }`. What is not here is up to `start.sh`. |
| `template` | Values for the model's chat template |
| `limits.inline` | Documents up to this many tokens are sent whole; longer ones are searched. Roughly the reading speed times the seconds you are willing to wait. |
| `limits.results` | Tokens for one tool result |
| `limits.review` | Characters of material for a second opinion |
| `speed` | Tokens per second, used for the first time estimates |
| `vision` | The model can see pictures. For llama.cpp: `{ "memoryGB": 1, "maxContext": 32768 }`, the extra memory shown in the menu and the largest context it works with (leave `maxContext` out for no limit). The app then offers **Pictures** and starts `start.sh` with `VISION=1`, which has to add `--mmproj`. For another server: `true`. |
| `tools` | Names of the tools this model gets; all if left out |
| `pi` | Name of the model in [pi](https://github.com/earendil-works/pi), for the **Open pi** button. The button is hidden if no model has one. |

## Add a tool

Copy `tools/_example-decay.mjs` to `tools/my-tool.mjs` and change it. It needs a `name`, a `description` that tells the model when to use it, `parameters`, and a `run` function that returns text. Your tool runs with your full rights, unlike the calculations, which are locked in. Keep the list short: each tool makes the instructions longer, and small models choose badly among many.

## Add a Python library

1. Install it into the app's own Python: `python/bin/python3 -m pip install NAME`, and add it with its version to `requirements.txt`.
2. Name it in the description of `run_python` in `tools/builtin.json`, or the models will not think of it. Keep that text short, with the functions that matter most first: when a list of libraries pushed them down, Qwen4 began to guess units.

Code cannot write files, use the network or start other programs, so a library that needs one of these will not work. A run may take 30 seconds (60 in a chat with a folder) and 2.5 GB of memory. `save('name.csv', table)` offers a file for download instead of writing it. Without matplotlib, simple charts are still drawn by the app itself.

## Other hardware

The included setup is for an Apple silicon Mac with 24 GB. As a rule, macOS lets the GPU use about two thirds to three quarters of the memory, and the context needs some of it.

- **Less memory (16 GB):** choose a smaller model, 8 to 10 GB at most, and set `context` to 16384 in `config.json`.
- **More memory (32 GB or more):** use a larger or less compressed file of the same models, and add sizes such as 131072 to `contextSizes`. With enough memory you can raise `--cache-ram`, and `vision.maxContext` for pictures with a longer context.
- **A faster chip:** raise `limits.inline`, since longer documents can be read whole in the same time.
- **Linux or Windows:** not supported as it is. Reading PDFs and scans, the folder window and the locked-in Python all use parts of macOS. The chat itself is plain Node, so it is a starting point.

Another build of llama.cpp: set `LLAMA_SERVER` in `local.env`. Saved reading from the old build is dropped and made again.
