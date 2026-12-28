# sci-chat-ui

**A private AI chat for scientists that runs entirely on your Mac.** Ask everyday research questions, and get answers whose numbers you can trace, check and plot, without sending your data to anyone.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/plot-dark.png">
  <img alt="A fit of a resonance scan: data with error bars, the fitted curve, and the parameters with their uncertainties" src="docs/images/plot-light.png">
</picture>

Language models are handy for the small jobs of a working day: a quick fit, a unit conversion, a paragraph to shorten, two recent papers on a topic. But they run on someone else's computer, they state wrong numbers with confidence, and you rarely see where a number came from. This project is a small answer to all three.

- **Private.** The models run on your own machine. There is no account and no tracking, and your documents, data and chats stay on your disk. Only search words leave it, and only while Web is on.
- **Traceable.** Calculations run as Python code instead of in the model's head. The code and its output are one click away.
- **Checked.** Numbers, units and links are compared automatically, and a second model can review an answer.
- **Good to look at.** Plots, maths and live graphics appear in the conversation, in light and dark.

It is made for simple, frequent questions. It does not replace your analysis code, and small local models do make mistakes, which is why the checks are there.

## Results you can check

<table>
<tr>
<td width="50%"><img alt="The Python code of a fit, opened above its plot" src="docs/images/code.png"></td>
<td width="50%"><img alt="Fit results, and below them a second opinion from another model that says: Looks right" src="docs/images/second-opinion.png"><br><br><img alt="A shortened sentence, with a line below that says which number was left out" src="docs/images/numbers.png"></td>
</tr>
</table>

- **Every calculation is open.** Click "Ran a calculation" to read the exact code and what it printed, and copy the data behind a plot.
- **Units and constants are built in.** Conversions and constants (CODATA) come from tested code, so the model need not remember them. Helpers for your own field can be added as a text file; nuclear astrophysics is included as an example, and only used when your question is about it.
- **Numbers survive a rewrite.** After shortening or translating, each number and unit is compared with the original, and you see what changed or was left out. This check uses no AI.
- **Links are checked.** A link that no search or document returned is flagged. BibTeX comes from the DOI or INSPIRE, not from the model.
- **A second opinion.** Another model of your choice reads the question, the sources and the answer, recalculates if needed, and lists problems.
- **Answers from documents give page numbers.**

**And repeatable.** The model files, the engine and the Python packages have fixed versions, and `setup.sh` checks the models and the engine against known checksums, so a colleague gets the same setup. A set of test questions with known answers shows whether a change of model or prompt made things better or worse. The wording of an answer can still differ from one run to the next; the code it ran is what you can run again.

## Graphics in the conversation

![A damped oscillation with sliders for frequency and damping](docs/images/live.png)

Ask for a plot and it is drawn with matplotlib and shown in the chat, in light and dark. Copy the numbers behind it, or save it as SVG for a paper. Tables and formulas appear the same way. Ask for something to drag, and you get sliders.

**Libraries that are ready to use:** NumPy, SciPy, pandas, matplotlib, seaborn, SymPy, lmfit, iminuit, emcee, corner, uncertainties, scikit-learn, statsmodels, Astropy, NetworkX, h5py, uproot. The models know how to show results; in code of your own:

| In Python | In the chat |
|---|---|
| any matplotlib figure | the figure, without `savefig` |
| `show(df)` | a table, with a button that copies it as CSV |
| `show(expr)` | a SymPy formula, with a button that copies its LaTeX |
| `load('scan.csv')` | reads an attached file as a table; add `show()` to see it |

Code runs in a locked-down process: no network, no writing, and no reading of your files except the ones you attach or the folder you choose.

## Work on a folder of data

Choose a folder with the paper clip, then ask: *What is in here? Work out the half-life and show the decay curve. Check the data for problems.* The model sees a short list of the files (columns, rows, empty cells, trees and histograms, pages), opens what it needs, reads your notes, calculates in small steps, and answers with figures, tables and files to download.

- **Reads** CSV and other text tables, Excel, ROOT, HDF5, NumPy, PDF, Word, notebooks and text.
- **Contained**: it cannot change the folder, use the network or start programs. Web is off in these chats until you switch it on.
- **Limited**: at most 12 steps per answer, 60 seconds and 2.5 GB per calculation. For work that has to change files or run for long, open pi from the same window.

- **Steer it**: write while it works and press Enter. Your message is read after the current step, or at once with **Send now**. After Stop you can go on without waiting for the chat to be read again.

Check the result as you would check a student's. In our tests, about one in five full analyses by Qwen4 was wrong. The app points out empty cells, unused corrections and bad fits, every calculation can be opened under the answer, and **Check with…** asks another model.

## Literature

![Two recent papers, each with a one-sentence summary and a link](docs/images/papers.png)

It searches your Zotero library, OpenAlex (all fields), INSPIRE and arXiv, answers from the abstracts, and copies BibTeX. PDFs, scans, Word, Excel, notebooks, LaTeX and data files can be attached, and a folder can be searched without ever being changed. A paper that was read once opens again in about a second.

## Pictures

![A plot with two peaks, and an answer that gives the position and height of each as approximate values](docs/images/picture.png)

Qwen4 can look at a plot, a photo or a screenshot: attach or paste it, and switch on **Pictures** in the engine menu. It is off at first because it needs about 1 GB more memory. Values read off a plot are estimates, not data: this example was drawn with peaks at 287 and 312 keV, 880 and 270 counts high, on a background of 60. With the switch off, and with Muse, only the text in a picture is read.

**Figures in a PDF.** The text of a PDF says nothing about its figures. With Pictures on, Qwen4 can look at a page when the answer needs it: at a figure, or at a table or equation whose text came out scrambled. It sees the whole page first and can then look closer at a part of it, up to four looks for one answer. The page it looked at is shown above the answer, so you can check what it says. This works for attached PDFs and for PDFs in a chosen folder. With Pictures off, or with a context above 32K, the model is told that it cannot see the figures and to say so.

With the switch on, Qwen4 can also check a difficult figure of its own before you see it, and draw it again if labels overlap or most of it is empty. The answer then takes longer, up to a few minutes, and a check does not catch everything.

## See what fills the context

![The context bar in five colours, with the tokens of each part](docs/images/context.png)

A coloured bar shows how much of the model's memory is taken by the system prompt, documents, your messages, replies and tools. There are also projects with their own instructions and files, a queue for long jobs, and a searchable list of chats.

## Advanced mode (experimental)

The sliders button next to **Thinking** gives one chat its own system prompt (or none), its own choice of tools, and its own sampling values: temperature, top p, top k, min p, penalties, seed, and limits for thinking and answers. With everything off, the model gets only your words, which is useful to see how it behaves without the research setup. The same settings can be given to a project, for all its chats; a chat can still differ. All other chats stay as they are. The checks below an answer and **Check with…** work as usual.

## Two models, tuned

The setup is tuned for a Mac with an Apple chip and 24 GB of memory: **Qwen4 35B** (fast, for everyday questions) and **Muse Glimmer 30B** (slower and more careful, for proofreading and checking). Models, prompts, tools and the engine are plain files:

Two optional profiles, behind a switch next to each model, use the same settings with community versions whose refusals were removed: **Qwen4 35B Uncensored** ([tanarchy](https://huggingface.co/tanarchy/Qwen4-35B-A3B-Uncensored-GSQ-RCO-GGUF)) and **Muse Glimmer 30B Uncensored** ([AtomicChat](https://huggingface.co/AtomicChat/Muse-Glimmer-1.5-30B-Uncensored-GGUF)). They answer requests that the originals refuse, on any topic, so do not offer them to other people without a filter. Each needs the files of its original as well. `setup.sh` asks before it downloads them (16 and 13 GB); answer no if you do not need them, or delete their folders in `profiles/`.

- [docs/ADAPT.md](docs/ADAPT.md): use another model, engine or Mac, change what the models are told, add a tool.
- [docs/TUNING.md](docs/TUNING.md): what we tuned for these two, why, and the measured gain.

### What the tuning changed

The two models fail in different ways, so they share a short system prompt and each gets a few rules of its own.

| | Qwen4 35B | Muse Glimmer 30B |
|---|---|---|
| Weak spot | Adds remarks nobody asked for, reaches for tools, mixes up units | Reads slowly, drafts the whole text while thinking |
| What it is told | Stop when the question is answered; when *not* to use a tool; check the size and the prefix of a result | Tools cost time: search once, never open a page only to confirm; use the built-in functions and constants |
| Same 21 questions, before → after | 324 → **155 s** | 872 → **545 s** |
| A Gamow peak | 42 → **4 s** | 166 → **18 s** |

- **Short and unchanging.** The prompt stays the same all day, so the engine can keep its reading of it on disk. The date and project notes go at the end of your message.
- **Rules only when needed.** Instructions for live plots, rewriting, translating and shortening are added only when your message calls for them. So are the helpers of one field: before, a demo on any topic became one about nuclear astrophysics.
- **Only printed numbers.** Both models may state only what their code printed, after Muse drew the right curve and then named a wrong peak from memory.

The times also include the limits on thinking, the lower temperature for Qwen4 and the physics helpers, which were tuned together with the prompts. They come from one Mac and mostly single runs. All settings, tests and dead ends are in [docs/TUNING.md](docs/TUNING.md).

## Set it up

You need a Mac with an Apple chip, 24 GB of memory and about 55 GB of free disk space for both models (Muse alone: 15 GB, Qwen4 alone: 38 GB), and [Node](https://nodejs.org) 24 or newer (`brew install node`).

```bash
git clone https://github.com/Alecompa/sci-chat-ui.git
cd sci-chat-ui
./setup.sh
./start-chat.command
```

`setup.sh` makes the app's own Python, and fetches the tested build of [llama.cpp](https://github.com/ggml-org/llama.cpp) and the two models from Hugging Face. It asks before each download, checks every file, and can be stopped and run again. You can say no to a model and use only the other. `./setup.sh check` only shows what is missing.

Then open http://127.0.0.1:8090, choose a model at the top right and press Start. Closing the Terminal window stops the chat and frees the memory.

Have other models, a different Mac, or Ollama or LM Studio already running? [docs/ADAPT.md](docs/ADAPT.md) explains each case.

## What leaves your Mac

The models run on your computer. This is all that goes out:

- With **Web** on: search words, to Exa (then Parallel or Wikipedia if it does not answer), and requests for the pages it opens.
- With Web on, for paper searches: search words, to INSPIRE, OpenAlex and arXiv. Zotero is read on your disk.
- When you press **BibTeX**: the paper's identifier, to INSPIRE or doi.org.

If you add a model that runs on another server, your messages and documents go to that server.

Live plots and calculations have no network. Calculations cannot write or delete anything, and can read only the attached files and the chosen folder. Folders are never changed; hidden files and files that look like keys or passwords are skipped. The page can be opened only from your own computer.

Chats, documents and settings are in `data/`, which Git ignores. Copy that folder to back them up.

## Where things are

| File | What it does |
|---|---|
| `profiles/<model>/` | One folder per model: settings, prompt, start script |
| `prompts/` | What the models are told: shared instructions, rules for some tasks, and in `fields/` the helpers of single fields |
| `tools/` | Descriptions of the built-in tools, and tools of your own |
| `config.json`, `local.env` | General settings, and settings for this computer |
| `server.mjs` | The local server |
| `lib/profiles.mjs`, `prompts.mjs` | Read the files above and decide which rules a message needs |
| `lib/engine.mjs` | Starts, stops and watches the engine |
| `lib/chat.mjs` | The reply loop, read-ahead, context shares, summaries, second opinions |
| `lib/cache.mjs` | Document cache, so that documents open again at once |
| `lib/tools.mjs`, `net.mjs`, `zotero.mjs`, `bibtex.mjs` | Web and paper search, page reading, document search |
| `lib/python.mjs`, `lib/py/run.py`, `look.py` | Calculations in a macOS sandbox, with units and charts; a first look into data files |
| `lib/docs.mjs`, `xlsx.mjs`, `ocr.js`, `folders.mjs` | Text from files, scans and folders |
| `lib/custom.mjs` | Advanced mode: own prompt, tools and sampling for a chat or project |
| `lib/check.mjs` | Compares numbers and links, without a model |
| `lib/jobs.mjs`, `pi.mjs`, `store.mjs` | The queue, the Open pi button, the database |
| `public/` | The page. `rich.js` draws Markdown, maths and charts; `draw.js` gives live snippets 3D views, sketches and diagrams; `phys.js` holds units and constants |

There is nothing to build, and no packages to install for the app itself.

## Tests

```bash
node tests/app.mjs
```

checks the app with a stand-in engine in under a minute; no model needed.

```bash
node tests/run.mjs
```

asks the running model 34 short questions and checks the answers. Run it after changing a prompt or a model; `node tests/run.mjs gamow plot` runs only some. `node tests/run.mjs folder` asks seven questions about a small folder of invented data with known answers.

## Built with

[llama.cpp](https://github.com/ggml-org/llama.cpp), models by Qwen and Meta in the GSQ-RCO versions by [ISTA-DASLab](https://huggingface.co/ISTA-DASLab), and [KaTeX](https://katex.org), [marked](https://marked.js.org), [DOMPurify](https://github.com/cure53/DOMPurify) and [highlight.js](https://highlightjs.org), whose licences are in `public/vendor/`.

## Licence

[MIT](LICENSE): use it, change it and share it, keeping the copyright notice. The libraries in `public/vendor/`, the engine and the models have their own licences.
