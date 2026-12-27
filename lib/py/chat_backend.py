# matplotlib, drawing into the chat. Each figure is sent as an SVG together with the numbers in it. The look is in matplotlibrc, next to this file.
import io, base64, json, os
import numpy as np, matplotlib as mpl
from matplotlib import colors, _pylab_helpers
from matplotlib.backend_bases import FigureManagerBase as FigureManager
from matplotlib.backends.backend_agg import FigureCanvasAgg as FigureCanvas
from matplotlib.collections import PathCollection, QuadMesh
from matplotlib.container import BarContainer, ErrorbarContainer
from matplotlib.figure import Figure
from matplotlib.text import Text

send = __import__('__main__')._send   # run.py's way to the chat: takes one dict
LIMIT = 900_000       # an SVG with very many points is slow to show; above this size a PNG is sent instead
_save = Figure.savefig
_plain = __import__('__main__')._txt
Text.set_usetex = lambda self, usetex: setattr(self, '_usetex', False)   # there is no LaTeX in here; $...$ is drawn by matplotlib itself

def _nums(a, n=5000): return [None if not np.isfinite(v) else float(f'{v:.8g}') for v in np.asarray(a, float).ravel()[:n]]
def _name(o): s = str(o.get_label() or ''); return '' if s.startswith('_') else s
def _half(segs, k): return [abs(s[-1][k] - s[0][k]) / 2 if len(s) else np.nan for s in segs]
def _series(ax):
    out, used = [], set()
    for c in ax.containers:
        if isinstance(c, ErrorbarContainer):
            line, caps, bars = c.lines
            if line is None: continue
            used.update(map(id, [line, *caps])); d = dict(name=_name(c), x=_nums(line.get_xdata()), y=_nums(line.get_ydata())); bars = list(bars)
            if c.has_xerr and bars: d['xerr'] = _nums(_half(bars.pop(0).get_segments(), 0))
            if c.has_yerr and bars: d['yerr'] = _nums(_half(bars.pop(0).get_segments(), 1))
            out.append(d)
        elif isinstance(c, BarContainer): out.append(dict(name=_name(c), x=_nums([p.get_x() + p.get_width() / 2 for p in c.patches]), y=_nums([p.get_height() for p in c.patches])))
    for l in ax.get_lines():
        if id(l) not in used and l.get_transform().contains_branch(ax.transData) and len(l.get_xdata(orig=False)) > 2: out.append(dict(name=_name(l), x=_nums(l.get_xdata(orig=False)), y=_nums(l.get_ydata(orig=False))))
    for c in ax.collections:
        if isinstance(c, PathCollection) and len(c.get_offsets()): o = np.ma.filled(c.get_offsets(), np.nan); out.append(dict(name=_name(c), x=_nums(o[:, 0]), y=_nums(o[:, 1])))
    return out
def _own_look(fig):
    """False when the code chose its own background or text colours. Such a figure is shown on white, also in dark mode."""
    clear = lambda c: colors.to_rgba(c)[3] == 0
    ink = colors.to_hex(mpl.rcParamsDefault['text.color']), INK
    return clear(fig.get_facecolor()) and all(clear(a.get_facecolor()) and all(colors.to_hex(t.get_color()) in ink + (SOFT,) for t in [a.title, a.xaxis.label, a.yaxis.label, *a.get_xticklabels()[:1], *a.get_yticklabels()[:1]]) for a in fig.axes)
INK, SOFT = '#17201d', '#5c6965'

# The colour names of live snippets work here too, because models mix the two up. In dark mode the page swaps these colours for its own.
_mapped = {'fg': INK, 'muted': SOFT, 'line': '#d9e0dd', 'accent': '#00785a', 'accent2': '#b8421a', 'bg': '#fefefe'}
colors.get_named_colors_mapping().update({s: v for k, v in _mapped.items() for s in (f'var(--{k})', f'--{k}')})
def _tidy(fig):
    """The page's own background stays clear, and gaps set by hand do not add to the room that the automatic layout already leaves."""
    for o in (fig, *fig.axes):
        if colors.to_hex(o.get_facecolor()) == _mapped['bg']: o.set_facecolor('none')
    for a in fig.axes:
        if a.images: a.grid(False)  # no lines across a picture
    if fig.get_constrained_layout():
        for a in fig.axes:
            spec = a.get_subplotspec()
            while spec is not None:
                g = spec.get_gridspec()
                for k in ('hspace', 'wspace', '_hspace', '_wspace'):
                    if (vars(g).get(k) or 0) > 0.08: setattr(g, k, None)
                spec = getattr(g, '_subplot_spec', None)
def emit(fig):
    if getattr(fig, '_in_chat', False) or not (fig.axes or fig.texts or fig.images): return
    for a in fig.axes:
        for c in a.collections:
            if isinstance(c, QuadMesh): c.set_rasterized(True)   # as shapes, neighbouring cells show fine white lines between them
    fig._in_chat = True; _tidy(fig); plain = not _own_look(fig); b = io.StringIO(); kw = dict(bbox_inches='tight', pad_inches=0.05, dpi=200, **(dict(facecolor='white') if plain and colors.to_rgba(fig.get_facecolor())[3] == 0 else {}))
    _save(fig, b, format='svg', metadata=dict(Date=None, Creator=None, Format=None, Type=None), **kw); svg = b.getvalue(); svg = svg[svg.index('<svg'):]
    titles = [t for t in [getattr(fig, '_suptitle', None) and fig._suptitle.get_text(), *(a.get_title() or ' against '.join(filter(None, (a.get_ylabel(), a.get_xlabel()))) for a in fig.axes)] if t]
    d = dict(alt='; '.join(map(_plain, titles))[:300] or 'Figure', plain=plain, data=[])
    if any(a.images or any(isinstance(c, QuadMesh) for c in a.collections) for a in fig.axes): d['map'] = True   # black on a colour map must stay black
    try: d['data'] = [dict(s, name=s['name'] or f'series {i + 1}') for i, s in enumerate(s for a in fig.axes for s in _series(a))][:40]
    except Exception: pass
    if len(json.dumps(d['data'])) > 400_000: d['data'] = []
    if len(svg) > LIMIT:
        p = io.BytesIO(); _save(fig, p, format='png', **{**kw, 'facecolor': 'white'}); w, _ = fig.get_size_inches(); d.update(png=base64.b64encode(p.getvalue()).decode(), plain=True, width=round(w * 96))
    else: d['svg'] = svg
    if __import__('__main__').job.get('pictures'):   # a copy for a model that can see, 1000 pixels on the long side
        p = io.BytesIO(); _save(fig, p, format='png', **{**kw, 'facecolor': 'white', 'dpi': 1000 / max(fig.get_size_inches())}); p = p.getvalue()
        d['seen'] = dict(png=base64.b64encode(p).decode(), w=int.from_bytes(p[16:20], 'big'), h=int.from_bytes(p[20:24], 'big'))
    send(d)
def show(*a, **k):
    for m in _pylab_helpers.Gcf.get_all_fig_managers(): emit(m.canvas.figure)
    _pylab_helpers.Gcf.destroy_all()
def savefig(self, fname, *a, **k):
    if isinstance(fname, (str, os.PathLike)): emit(self)   # nothing can be written here, and the chat has a Save button
    else: _save(self, fname, *a, **k)
Figure._really = _save; Figure.savefig = savefig
Figure.tight_layout = lambda self, *a, **k: None   # the layout set in matplotlibrc already does this, and mixing the two can fail
