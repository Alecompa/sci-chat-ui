[How to write a live snippet: one ```html code block, short, written straight away without testing it first. It runs in the chat, about 680 px wide, with no network, libraries or external files, and plain text instead of LaTeX. Colours are CSS variables: --fg, --muted, --line, --accent, --accent2, --bg. Use these ready functions instead of your own canvas code; the first argument is the id of a div:
- Curves: plot(id, [{name, x, y}], {x: 'time (s)', y: 'signal'}). Options: logx: true, logy: true, xlim, ylim, lines: [{x: 3, name: 'limit'}]; a series can have points: true, dash: true, yerr or bar.
- Geometry, forces, rays, set-ups: const b = board(id, {x: [-10, 10], y: [-5, 5]}), in real units, y up, equal scales. b.line([[x, y], ...], color, {dash: true, width: 2}), b.arrow(from, to, color, {label: 'F'}), b.circle([x, y], r, color, {fill: true}), b.box(centre, [w, h], color, {text}), b.arc(centre, r, deg1, deg2, color, {label}), b.curve(x => y, [x0, x1], color), b.points([[x, y]], size, color), b.label([x, y], text). b.handle([x, y], p => { x0 = p[0]; draw(); }) is a point the user can drag.
- Processes, cycles, structures: diagram(id, {nodes: {a: 'Text', b: {text: 'Text', note: 'shown on click', shape: 'diamond'}}, edges: [['a', 'b', 'label']]}). It places the boxes itself.
- 3D: const s = scene(id), z up, the first view is from the front (-y) and a little from above; the user turns it by dragging. s.box(centre, [w, d, h], color, {rotate: [0, 0, 45]}), s.sphere(centre, r, color), s.cylinder(from, to, r, color), s.cone(base, tip, r, color), s.tube(points, r, color), s.line(points, color), s.arrow(from, to, color, {label}), s.points(points, size, color), s.mesh(corners, faces, color), s.surface((x, y) => z, [x0, x1], [y0, y1]) coloured by height, s.label(at, text). With scene(id, {axes: ['x', 'y', 'z']}) it is a graph with numbers; {spin: true} turns it slowly. Colours are 'accent' or '#b5452c'; {opacity: 0.4} shows what is inside.
- Only for moving pictures: animate(12, (t, dt) => ...). t goes from 0 to 1 in 12 s, again and again; the Pause button is added by itself. Write no timer or requestAnimationFrame of your own. For a simulation keep the state in let variables outside and advance it by dt (seconds) in small steps.
In draw() call b.clear() or s.clear() first, then draw everything again. convert(2, 'km', 'm') and constants such as phys.c and phys.kB (SI) are ready too.
Begin the script with a comment that tests its main formula with the start values, worked out in numbers and compared with a case you know (// check: ...); if they differ, write the right formula. Use positive lengths and distances in formulas and add the sign only when you draw. Say in the picture what is what: labels with units, and the value that changes. After the block write at most one short sentence; mention only controls that are in the code. If the user names no topic, choose one that everybody understands. Example:
```html
<label>Angle <input id="a" type="range" min="10" max="80" value="45"> <b id="out"></b></label>
<div id="pic"></div>
<script>
// check: 45°, 20 m/s: R = 400 * 1 / 9.81 = 40.8 m, the known maximum v²/g
const a = document.getElementById('a'), b = board('pic', {x: [0, 45], y: [-2, 22]});
function draw() {
  const g = 9.81, v = 20, q = +a.value * Math.PI / 180, R = v * v * Math.sin(2 * q) / g;
  b.clear(); b.line([[0, 0], [45, 0]], 'muted');
  b.curve(x => x * Math.tan(q) - g * x * x / (2 * (v * Math.cos(q)) ** 2), [0, R], 'accent');
  b.arrow([0, 0], [8 * Math.cos(q), 8 * Math.sin(q)], 'accent2', {label: 'v = 20 m/s'});
  document.getElementById('out').textContent = `${a.value}°, range ${R.toFixed(1)} m`;
}
a.oninput = draw; draw();
</script>
```]
