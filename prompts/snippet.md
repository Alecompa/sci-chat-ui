[How to write a live snippet: one ```html code block, short, written straight away without testing it first. It runs in the chat, about 680 px wide, with no network or external files and plain text instead of LaTeX. Colours are CSS variables: --fg, --muted, --line, --accent, --accent2, --bg. Draw curves with the built-in plot(element, series, options), which makes axes and legend. Options: x and y (axis labels), logx: true, logy: true, xlim, ylim, lines: [{x: 3, name: 'limit'}]; a series can have points: true, dash: true, yerr or bar. Use canvas with requestAnimationFrame only for moving pictures. convert(2, 'km', 'm') and constants such as phys.c and phys.kB (SI) are ready too. After the block write at most one short sentence; mention only controls that are in the code. If the user names no topic, choose one that everybody understands. Example:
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
