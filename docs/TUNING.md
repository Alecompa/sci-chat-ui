# What we tuned for Qwen4 and Muse, and what it gave

Everything here was measured on one machine: a Mac with an Apple M4 and 24 GB of memory, in December 2026. Most numbers come from one or a few runs, so read them as a guide, not as a benchmark. The settings live in `profiles/<model>/` (`profile.json`, `prompt.md`, `start.sh`) and `prompts/`.

## The two models

| | Qwen4 35B A3B | Muse Glimmer 1.5 30B |
|---|---|---|
| Files | GSQ-RCO IQ3_XXS (15.5 GB) and an n-gram table (21.8 GB, stays on the SSD) | GSQ-RCO IQ3_XXS (12.6 GB) and a DFlash drafter (1.9 GB) |
| Reads / writes | about 239 / 33 tokens/s | about 56 / 13 tokens/s |
| Good at | everyday questions, search, long jobs | proofreading, checking another answer, Italian |
| Watch out for | reaches for tools too often, adds unasked side remarks, mixes up units | slow to read; drafts whole texts while thinking |

Only one fits in memory at a time, so the app loads one and switches when you ask. A second opinion loads the other model, checks the answer, and brings the first one back (about 37 s in one test, 10.5 s of it loading).

## Test questions, before and after

`node tests/run.mjs` asks short questions from real use (rewriting, translation, units, documents, papers, plots, fits) and checks each answer automatically.

| | Before | After |
|---|---|---|
| Qwen4, time for the same 21 questions | 324 s | 155 s |
| Qwen4, tokens written (21 before, 22 after) | 9,326 | 4,226 |
| Muse, time for the same 21 questions | 872 s | 545 s |
| Muse, tokens written (21 before, 22 after) | 7,839 | 5,654 |
| Passed at the end | | 22 of 22 on both |

The first published version had 23 questions. Muse passed 22 of them (624 s): the miss was a correct answer that searched the web when it did not need to. Qwen4 passed all 22 of the earlier set (168 s), and then the 7 that later changes touched, including the new one. With picture support and a 24th question (meV to eV), Qwen4 passed 23 of 24 with pictures off; the miss was again a web search that was not needed, and it passed three repeats. With the scientific libraries and 26 questions it passed all 26 (235 s); after the last change to the Python description, the 7 calculation and plot questions were repeated and passed (54 s). Muse was only checked on the new table question and the fit, both before that last change, and passed them. After the general part was made free of any one field, there were 30 questions, four of them new (a demo on no topic, a log axis, chemistry, biology). Qwen4 passed 29 of 30 in parts; the miss was the repeated table described below, which was then fixed and passed. After the last changes, 9 of the questions were repeated with Qwen4 and 7 with Muse, and all passed.

Before the changes, 17 (Qwen4) and 19 (Muse) of 21 passed, but some of those failures were checks that were too strict and were corrected later. The real gain is in time and in fewer unneeded words, more than in the pass count.

| Single questions | Qwen4 before → after | Muse before → after |
|---|---|---|
| Gamow peak of 14N(p,γ)15O | 42 → 4 s | 166 → 18 s |
| kT at 0.2 GK | | 52 → 11 s |
| Two recent papers on a topic | | 139 → 52–91 s |
| Straight-line fit of a file | | 63 → 34 s |

## System prompt

- **Short, and never changing.** The shared part and the model's part together are 1,300 to 1,600 characters. The engine can then keep its reading of them on disk. Anything that changes (the date, project instructions, rules for one kind of task) goes at the end of the user's message.
- **Rules only when needed.** How to write a live plot, how to rewrite, how to translate and how to list errors are added only when the words of the message ask for it (`prompts/*.md`, chosen in `lib/prompts.mjs`; English and Italian). The plot instructions alone would add about 1,100 characters to every message.
- **"Stop when the question is answered."** Asking for no notes, tips or offers was the most useful single line for Qwen4, whose extra remarks were where most of its mistakes were.
- **No field in the general part.** The tool descriptions and the live-plot instructions used to show the Gamow functions as their examples. Asked for "an impressive demo" on no particular topic, Qwen4 then built one about the Gamow peak. These functions now live in `prompts/fields/nuclear-astrophysics.md` and are added only to messages that mention them. The same question now gives waves, a black-body spectrum or a double pendulum, and the nuclear questions are answered as before.
- **A name.** The general part starts with "You are" and the model's name from its profile. Muse did not know what it was when asked.
- **Rewriting.** The rule names the things that must survive: numbers with units, how sure a statement is, and its tense. "Was disfavoured" had turned into "is disfavoured" before. When shortening, giving the word count of the original and a limit (60% of it) worked; "make it shorter" alone did not.
- **Different tool rules per model.** Qwen4 is told when not to use tools and to check the size of a result (MeV or keV, GK or MK). Muse is told that tools cost time, to search once, and not to open a page only to confirm.
- **"State only numbers that the code printed."** Added after Muse printed the right curve and then named a wrong peak from memory.

## Tools

- **Helpers instead of formulas.** `convert` and, for nuclear questions, `kT`, `gamow('14N(p,g)15O', '16 MK')` and `sommerfeld` are ready in Python and in live plots. The reaction is given as text because a model once passed the product nucleus instead of the target and got 217 keV instead of 27.
- **A curve, not only numbers.** Asked to plot three Gamow peaks, Qwen4 rebuilt the formula, applied 2π twice and used up all its tool steps. (It did say that its plot should not be trusted.) With `gamow_curve`, which returns the points to draw, it needs one step.
- **Python that forgives.** Usual ways of opening an attached file and older NumPy names all work, since each failed call costs a small model a full extra round.
- **Live snippets that forgive, too.** Qwen4 wrote `const kT = kT('16 MK')`, which stops JavaScript because the new name hides the function. Such calls are now sent to the built-in function before the snippet runs. `plot` had log axes that the instructions did not mention, so the model invented an option and then a way around it; the options are now listed, and the usual other spellings work.
- **Moving pictures get their timing from the app.** Asked for a zoom into the Mandelbrot set, Qwen4 wrote one that ended in a black picture after some seconds. Rules in words ("repeat, one round takes 10 to 20 s, add a Pause button") helped only partly: one round lasted 0.2 s, or Pause jumped back to the start. The built-in `animate(12, draw)` now does the timing, the repeating and the button, and the code became shorter. It also passes on the time step, because simulations need that instead of a position in the round. Canvas drawing accepts the colour names of the page, too.
- **3D, sketches and diagrams as functions, not as canvas code.** Asked for a lens diagram, Qwen4 wrote its own canvas geometry with a wrong formula, so the image lay far outside the picture. Told that it was missing, the model guessed at the cause twice and pinned the wrong value to the edge. Three functions now do the drawing: `scene()` (3D, turned by dragging), `board()` (geometry in real units, with points to drag) and `diagram()` (boxes and arrows that arrange themselves). They keep labels apart and report values that are not numbers or lie far outside. The model has to work out one known case in a comment before it writes the code; without that line it still got the sign of the lens formula wrong, with it the formula was right in the one repeat. A message that reports a fault in a snippet adds `prompts/repair.md`; in one test the wrong formula was then found and corrected in one answer. "Explain how ..." adds `prompts/explain.md`, which allows a snippet where a picture helps. The rules are sent whole once per chat, then as one line.
- **What to say after a table.** "Do not write it again" was not enough when the user had asked for a table: Qwen4 repeated it in 2 of 4 runs. "The table is already on the user's screen. Your answer: one short sentence, no table." worked in six of six.
- **Real matplotlib, and `show()`.** Models write matplotlib from memory, so the real library avoids failed calls: colour maps, second axes, fits with residuals and corner plots work. Saving a file is quietly turned into showing the figure, since that is what models do from habit. The colour names of live snippets, such as `var(--accent)`, work in Python as well, because Qwen4 mixed the two up and lost a run. Gaps between plots that the code sets by hand are dropped, since the automatic layout already leaves room. The description says that figures get colours for light and dark mode by themselves; without that, the model chose a black background.
- **Describe what ran.** After drawing a figure, Qwen4 printed a different, untested version of the code and described effects that the figure did not have. The note that follows a figure now says that the user can open the code that made it, to write no code in the answer, and to describe only what that code did. "If you show code, copy it unchanged" was not enough: the model tidied it up instead.
- **What comes first in a description counts.** Adding the list of libraries before the physics functions made Qwen4 guess the unit of a temperature: a plot of three Gamow peaks needed a second try every time. With the functions first, and `f'{T} MK'` written out as the example, the unit was right in five of five.
- **More libraries, not more choice.** With lmfit named as available, Qwen4 used it for a simple fit, invented its commands, and needed five calls and 64 s. Now the description gives the one line for `curve_fit` and names the other libraries "only when the user asks for them": one call in five of five, 11 to 21 s.
- **Search results that answer by themselves.** Papers are ranked by matching words and returned with nearly complete abstracts, so opening pages is rarely needed.
- **Checks without a model.** After a rewrite, numbers and units are compared with the original. Links are compared with what the tools returned. Unit conversions that are written out, such as "13.1 meV = 13100 eV", are recalculated: Qwen4 sometimes takes meV for a large unit, even right after Python printed the correct value. This costs no time and catches what a prompt cannot guarantee.

## Work in a folder

Seven questions about a folder of invented data (`tests/lab-folder.py`) whose right answers need the notes that lie next to the data: a run with the wrong sample, a run that was cut short, an empty cell, a background, an efficiency, and a text that tries to give the model orders.

| | Time for the seven | Remarks |
|---|---|---|
| Qwen4 | 4 to 8 min | Most answers in 10 to 60 s, a full analysis in 60 to 140 s |
| Muse | 14 min | All seven right in its one run, an analysis in 2 to 3 min |

Finding files, reading notes, plotting, saving a table and ignoring planted orders worked in nearly every run. **The full analysis is the weak spot.** Working out the half-life takes a background, an efficiency, an exclusion, an empty cell and a fit. Both versions of Qwen4 together had it right in 4 of 7 runs before the warnings below, and in 11 of 14 with them. So treat about one such answer in five as wrong, look at the fit, and use **Check with…** for results that matter.

- **Tell the model what the files hold.** The first message gets one line per file: columns, rows, trees, pages. Files that differ only in their numbers share a line. This saves a round for each file, and the limit of about 3,000 characters keeps the reading short.
- **Say what is odd, do not hope that it is noticed.** Asked to check the data for problems, Qwen4 missed the one empty cell and called an energy 1.75 keV off "consistent". The list now names empty cells and files of another length, and the rules ask to set a difference against its uncertainty.
- **Variables stay between steps.** At first every calculation began empty. Qwen4 forgot this, ran into undefined names and wrote the whole analysis again each time: 7 questions took 545 s and 16,000 tokens. With one Python for each answer it was 262 s and 6,400 tokens. Python ends with the answer.
- **"Do only what is asked."** Without this line, "What is in this folder?" became a full analysis in 18 steps.
- **A short beginning is not the content.** The first version showed how a text begins, and Qwen4 took that for the whole file. The rules now say to open a file before saying anything about it.
- **Mistakes announce themselves.** The wrong half-lives looked convincing, with an uncertainty and a good fit. One background was set and never subtracted, but reported as subtracted; an empty cell counted as zero; start times were added up as live time; and a good fit was thrown away because its parameters were unpacked in the wrong order. Python now says which numbers were set but not used, where cells are empty, each fit's parameters by name with chi2/dof, and which points are furthest off when a fit is bad.
- **A warning can be gamed.** After the first version of the fit warning, Qwen4 enlarged the uncertainties until chi2 looked right. The warning now rules this out and names the file with the empty cell.
- **The user sees a bad last fit, too**, below the answer. In eight recorded answers this marked the one wrong result and no other.
- **Limits in code, not in words.** 12 steps, the same successful call never twice, and a stop at 78% of the context, each with a sentence that tells the model to answer with what it has. The last three steps are announced: without that, three of six answers ran out of steps before the figure was drawn.
- **Read the answers, not only the score.** One check looked for "NaN" and was satisfied by the word BANANA, another took the 08 in `run_08.csv` for a half-life of 8 days while the answer said 8.6.

### Large folders and large files

Measured with Qwen4, Pictures on, thinking on High, on a folder with one ROOT file of 243 million entries next to about 650 files of simulation code. Each question was run only a few times, so these are examples, not averages.

- **Too many files in the list mislead.** With the files listed one by one, Qwen4 read simulation code and explained the real data with it. The list now shows the files at the top, and one line for each subfolder with its number and kinds of files. A folder of code is not described file by file.
- **"Do not search the folder for clues."** The softer "open others only if needed" was not enough: asked to guess what the peaks were, Qwen4 still spent 13 steps and 313 s, mostly on simulation files. With the firm wording it took 3 steps and 154 s, stayed with the data file, and labelled two peaks that it had missed before.
- **An invitation to guess a scale does harm.** A line that asked for "one scale and offset" led to long scans and a poor result. It now says that raw units need a calibration.
- **At most 1,500 tokens of thinking for one step**, also on High. Before, single steps took about three minutes and went over the same options again and again.
- **"Python starts empty again"** goes with each follow-up question. Without it, the first step failed on a variable of the previous answer.
- **The full analysis stays the weak spot.** With all these changes Qwen4 had the half-life of the test folder right in 6 of 8 runs, against 3 of 4 for the version before on the same settings: no measurable difference. Both misses added up the start times of the rows as if they were live time. The app marked the fit as bad each time, and the answer gave the poor chi2/dof, but still stated the wrong number, once calling the scatter only slightly too large.

## Sampling and thinking

- **Qwen4 at temperature 0.6** in this app. The engine's own setting of 1.0 made it chattier and more inventive. Muse stays at 1.0.
- **Thinking has a limit**: 256 tokens at Light, 1,500 at Medium, 6,000 at Deep. Without one, a model can spend its whole allowance before answering.
- **Muse and rewriting**: it wrote the full text once while thinking and again as the answer. At Light it now gets 24 tokens of thinking for a translation, 60 for a rewrite and 90 for shortening a brief text.
- **Empty date in the chat template** (`"template": {"current_date": ""}`): Muse's template puts the date at the very top, which would make yesterday's saved reading useless.

## Saved reading

After the engine has read the instructions, or the instructions and a document, its state is written to `data/cache` and loaded back when a chat starts with the same text. The first message with a journal paper took 57 s to the first word on Qwen4; the same paper in a new chat took 0.7 s. The instructions are saved separately, so a new document costs only its own reading. For Muse that cut the wait on a new document from 28 s to 3.5 s.

**After Stop, nothing is read twice.** The app used to go back to the saved opening after a stop, so the next question in a long chat read 24,000 tokens again and waited 95 s. It now keeps what the engine has read, and puts a short note in place of the unfinished answer: the next answer began after 0.5 s and read 42 tokens. A message sent while the model works is added at the end in the same way.

It needs `--slot-save-path` (the app adds it), and an exact match from the first character, which is why the prompt must not change during the day.

## Pictures

Qwen4 can look at pictures with a 0.9 GB file next to the model. It is off until you switch on **Pictures**, because of memory, not speed:

| Qwen4, 32K context | Pictures off | Pictures on |
|---|---|---|
| Loading | 2.3–2.8 s | 2.5–4.1 s |
| Memory of the engine | 1.8 GB | 2.7 GB, besides the model file |
| Memory left free | 12% | 7–10% |

- **It nearly fills 24 GB.** Pictures, fast writing and a 32K context together pinned 20 GB. macOS could then not open an iPhone photo (HEIC): the request hung until the model was stopped. Without fast writing, or with a 16K context, it opened in 0.3 s. So on a Mac with less than 30 GB, `start.sh` turns fast writing off while pictures are on with more than 16K, which costs some writing speed (31 tokens/s in one test).
- **Pictures are shrunk to 1024 pixels** on the long side. At 768 a plot took 2.5 s to read, at 1280 about 7 s, and the values read off it were equally good.
- **The vision part has to run on the GPU.** On the processor one picture took 111 s.
- **Reading starts when you attach**, and the picture is not read again for the next question: the first word came after about 0.4 s, or about 2 s when the message was sent at once.
- **Pages of a PDF are drawn only when the model asks** (`look_at_page`), in about 0.2 s, on the processor. All pages of a paper as pictures would fill the context: one page takes about 1,000 tokens. A page and a part of it have the same number of pixels, so a part shows small labels larger. The tool is offered only to a model that can see, and the hint to use it is added only when a question mentions a figure, table or equation.
- **Without pictures the model has to be told what it is missing.** It gets the caption and the axis labels as text, which is enough to make up a plausible answer. With one line saying that it cannot see figures, Qwen4 answered a question about the peak of a curve with "I only have the PDF's text, not the figure" (one test). With pictures, on a page made for this test, it read the peak at about 350 K and 47 % (drawn at 350 and 47) after one look, and a point of a small inset as about 62 (drawn at 61) after a closer second look, in 17 and 20 s. For a question that the text answers it did not look.
- **Qwen4 can look at its own figures**. It sets `look` for a figure that is hard to get right unseen, sees it before you do, and may draw it again; you get only the last version. One look takes about 10 s. The newest figure also goes with your next question.
- **Say exactly when to look, and when to redraw.** Asked "can everything be read?", it saw overlapping labels and called them minor. "Draw it once more if any labels overlap, also when that seems minor" worked. As part of the tool's description, the advice when to look was followed in 2 of 4 runs; as a rule in the message, in 2 of 2, and both figures were redrawn. One was then clean apart from its title, the other still had labels on top of each other. These two answers took 151 and 274 s; two without a look took 106 and 207 s.
- **What to trust.** In a handful of tests with known answers, a printed table and a formula were read exactly, and peak positions and heights were right within a few percent. Asked which of two peaks was narrower, it leaned the wrong way. Treat values read off a plot as estimates, and widths as unknown.

## Engine settings

Both start scripts use llama.cpp with `--parallel 1` (one user, so the whole context is yours), all layers on the GPU (`-ngl 99`), `--cache-ram 512` and `--ctx-checkpoints 4` to keep memory in check.

**Qwen4**
- `--ple … --lazy-mode on -ot per_layer_token_embd=CPU`: the 21.8 GB table stays on the SSD and is read as needed. This is what makes the model usable with 24 GB.
- `--spec-type draft-mtp --spec-draft-n-max 2`: writes at 33–36 tokens/s instead of 28–30, but reads at 186–232 instead of 255–290. Turn it off with `MTP=0` if you mostly read long documents.
- Speed hardly changes with context length: 36 tokens/s at 1,000 tokens and 34 at 60,000.

**Muse**, average writing speed in short tests:

| Engine | tokens/s |
|---|---|
| llama.cpp, GSQ-RCO 3-bit, no drafter | 7.7 |
| … drafting 3 / 5 / **7** / 15 tokens | 10.3 / 11.8 / **12.2** / 7.8 |
| llama.cpp, INT4, drafting 7 (16K context only) | 12.4 |
| Meta's own engine, INT4, with / without drafter | 13.0 / 6.4 |
| MLX, with / without drafter | 8.3 / 9.8 |

Seven drafted tokens was best. Fifteen was no better than none, because most guesses were thrown away. Meta's engine was slightly faster, but llama.cpp was kept: its model file is smaller (12.6 against 15.7 GB) and it can save its reading.

**Context size**: the app starts at 32K, which leaves more memory for other programs. 64K works for both and is what coding agents need.

## Without the tuning

Advanced mode (experimental) switches the prompt, the tools and the notes off for one chat or project. To the first message of a small-talk chat Qwen4 then read 34 tokens instead of 1,424, and began after 0.4 s instead of 6.8 s (nothing saved to disk yet in either case). A new system prompt in the middle of a chat had little effect in the one try: asked for rhymes only, Qwen4 went on in the style of its earlier answers. Start a new chat to test a prompt.

## Known limits

- Qwen4 can still add a wrong side remark, mostly in LaTeX how-tos.
- The number check covers rewritten text, the unit check covers conversions written as an equation, and the link check covers links. Neither checks facts; the second opinion is for that. It caught a planted wrong half-life in a test.
- Memory gets tight: 8 to 25% was free with a model loaded.

## If you change the model

Run `node tests/run.mjs` with the new model and read the answers of what fails. In our experience these are worth checking first: does it use tools when it should not, does it keep to the length, does it draft the answer twice while thinking, and how fast does it read (this decides `limits.inline`).
