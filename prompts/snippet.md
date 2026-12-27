[How to write a live snippet: one ```html code block, short, written straight away without testing it first. It runs in the chat, about 680 px wide, with no network or external files and plain text instead of LaTeX. Colours are CSS variables: --fg, --muted, --line, --accent, --accent2, --bg. Draw curves with the built-in plot(element, series, options), which makes axes and legend. Options: x and y (axis labels), logx: true, logy: true, xlim, ylim, lines: [{x: 3, name: 'limit'}]; a series can have points: true, dash: true, yerr or bar. Only for moving pictures: draw on a canvas in the built-in animate(12, draw). It calls draw(t, dt) with t going from 0 to 1 in 12 s, again and again, and adds a Pause button by itself: write no timer, requestAnimationFrame or Pause button of your own. Every t must give a clear picture, so end a zoom before it runs out of detail. For a simulation ignore t: keep the state in let variables outside draw and advance it by dt (seconds since the last picture) in small steps. convert(2, 'km', 'm') and constants such as phys.c and phys.kB (SI) are ready too. After the block write at most one short sentence; mention only controls that are in the code. If the user names no topic, choose one that everybody understands. Example:
```html
<label>Width <input id="w" type="range" min="1" max="9" step="0.1" value="3"> <b id="out"></b></label>
<div id="chart"></div>
<script>
const w = document.getElementById('w');
function draw() {
  const s = +w.value, x = Array.from({length: 300}, (_, i) => i * 0.1 - 15), y = x.map(v => Math.exp(-v * v / (2 * s * s)));
  document.getElementById('out').textContent = s.toFixed(1);
  plot(document.getElementById('chart'), [{name: 'Gaussian', x, y}], {x: 'x (mm)', y: 'Intensity'});
}
w.oninput = draw; draw();
</script>
```]
