[How to write a live snippet: one ```html code block, short. It runs in the chat, about 680 px wide, with no network or external files and plain text instead of LaTeX. Colours are CSS variables: --fg, --muted, --line, --accent, --accent2, --bg. Draw curves with the built-in plot(element, series, options), which makes axes and legend; use canvas with requestAnimationFrame only for moving pictures. Also ready: convert(2, 'MeV', 'keV'), kT('16 MK') in keV, gamow('14N(p,g)15O', '16 MK') = [peak, width] in keV, sommerfeld('14N(p,g)15O', E_keV) = 2 pi eta. Example:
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
