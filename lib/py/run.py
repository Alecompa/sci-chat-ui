# Runs calculations inside the sandbox set up by lib/python.mjs: one, or with "session" several that share their variables, one JSON line each. Reads {code, files, folder, phys} on stdin, writes figures, tables and formulas as JSON lines to fd 3.
import sys, json, os, re, ast, math, types, traceback, importlib, importlib.util
_in = sys.stdin; job = json.loads(_in.readline()); sys.stdin = open(os.devnull); PH = job['phys']; sys.setrecursionlimit(5000)
chan = os.fdopen(3, 'w')
import tempfile; tempfile.tempdir = os.getcwd()  # some libraries ask where they could write when they load; nothing can be written there
def _send(d): chan.write(json.dumps(d) + '\n'); chan.flush()
HAS = lambda m: importlib.util.find_spec(m) is not None

# ---------- units and constants ----------
class _Phys(types.SimpleNamespace):
    def __getattr__(self, k): raise AttributeError(f"phys.{k} does not exist. Available: {', '.join('phys.' + n for n in vars(self))}")
phys = _Phys(**PH['constants']); phys.k = phys.kB
_U = {k: (v[0], tuple(v[1:]) + (0,) * (7 - len(v))) for k, v in PH['units'].items()}
_ALIAS = {'µ': 'u', 'μ': 'u', 'Å': 'angstrom', '°': 'deg', '·': ' ', '*': ' ', '×': ' ', '²': '^2', '³': '^3', '⁻¹': '^-1', '⁻²': '^-2', '⁻³': '^-3', '**': '^', 'Ω': 'ohm', '−': '-'}
_WORD = {'hours': 'h', 'hour': 'h', 'hr': 'h', 'days': 'd', 'minutes': 'min', 'seconds': 's', 'sec': 's', 'years': 'yr', 'year': 'yr', 'barns': 'b', 'degrees': 'deg', 'kelvin': 'K', 'Torr': 'torr', 'M_sun': 'Msun', 'L_sun': 'Lsun', 'amu': 'u', 'inches': 'inch', 'feet': 'ft', 'miles': 'mile', 'molar': 'M', 'atoms': '1', 'counts': '1', 'particles': '1', 'l': 'L', 'ml': 'mL', 'weeks': 'week'}
def _unit(text):
    t = str(text).strip()
    for a in sorted(_ALIAS, key=len, reverse=True): t = t.replace(a, _ALIAS[a])
    val, dim, sign = 1.0, [0] * 6, 1
    for tok in re.findall(r'/|\(|\)|[A-Za-z_%]+(?:\^?-?\d+)?|1|\S+', t.replace('per ', '/')):
        if tok == '/': sign = -1; continue
        if tok in '()': continue
        m = re.fullmatch(r'([A-Za-z_%]+|1)(?:\^?(-?\d+))?', tok)
        name = m and _WORD.get(m[1], m[1])
        if not m or name not in _U: raise ValueError(f"unknown unit '{tok}' in '{text}'")
        p = int(m[2] or 1) * sign; f, d = _U[name]; val *= f ** p
        for i in range(6): dim[i] += d[i] * p
        if '(' not in t: sign = 1
    return val, tuple(dim)
_TEMP, _EN = (0, 0, 0, 0, 1, 0), (2, 1, -2, 0, 0, 0)
_ZERO = {'degC': (1, 273.15), 'degF': (5 / 9, 459.67 * 5 / 9), 'celsius': (1, 273.15), 'fahrenheit': (5 / 9, 459.67 * 5 / 9)}
def _split(q):
    m = re.fullmatch(r'\s*([-+]?[\d.]+(?:[eE][-+]?\d+)?)\s*(.+)', str(q)); 
    if not m: raise ValueError(f"write a quantity as '15.7 MK', got {q!r}")
    return float(m[1]), m[2]
_SAID = []  # a model once took meV for a large unit, distrusted the right result and 'corrected' it by a factor of a million
def convert(value, unit, to=None):
    """convert(15.7, 'MK', 'K') or convert('15.7 MK', 'K')"""
    if to is None: to = unit; value, unit = _split(value)
    deg = [_ZERO.get(str(u).replace('°', 'deg').strip()) for u in (unit, to)]
    if any(deg):  # °C and °F do not start at zero, so a factor is not enough
        (k, z), (m, y) = [d or (_unit(u)[0], 0) for d, u in zip(deg, (unit, to))]
        if any(not d and _unit(u)[1] != _TEMP for d, u in zip(deg, (unit, to))): raise ValueError(f"'{unit}' and '{to}' are different kinds of quantity")
        v = (value * k + z - y) / m; return float(f'{v:.13g}') if isinstance(v, (int, float)) else v
    (a, da), (b, db) = _unit(unit), _unit(to)
    if da != db: raise ValueError(f"'{unit}' and '{to}' are different kinds of quantity" + (". Use kT('0.2 GK') for the thermal energy of a temperature." if {da, db} == {_TEMP, _EN} else ''))
    if 'meV' in f'{unit} {to}' and not _SAID: _SAID.append(1); print('[meV is milli-electronvolt: 1 meV = 0.001 eV. This is not MeV. The converted value is right as it stands.]')
    v = value * (a / b); return float(f'{v:.13g}') if isinstance(v, (int, float)) else v
def kT(T, to='keV'):
    """Thermal energy of a temperature: kT('0.2 GK') in keV. A bare number is taken as GK."""
    k = T * 1e9 if not isinstance(T, str) else convert(T, 'K')
    return _KT(float(f'{k * phys.kB / _unit(to)[0]:.13g}')) if np.ndim(k) == 0 else k * phys.kB / _unit(to)[0]
class _KT(float):
    """A number that can still be called, because \"kT = kT('0.2 GK')\" is such a natural thing to write."""
    def __call__(self, T, to='keV'): return kT(T, to)
    def to(self, unit): return convert(float(self), 'keV', unit)
def _T9(T): return convert(T, 'GK') if isinstance(T, str) else T
_SYM = 'n H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U'.split()
_LIGHT = {'n': (0, 1.00866), 'p': (1, 1.00728), 'd': (1, 2.01355), 't': (1, 3.01550), '3He': (2, 3.01493), 'a': (2, 4.00151), '4He': (2, 4.00151), '1H': (1, 1.00728), '2H': (1, 2.01355), '3H': (1, 3.01550)}
def _nuc(x):
    x = x.strip().translate(str.maketrans('⁰¹²³⁴⁵⁶⁷⁸⁹', '0123456789')).replace('alpha', 'a').replace('α', 'a').replace('proton', 'p')
    if x in _LIGHT: return _LIGHT[x]
    m = re.fullmatch(r'(\d+)[- ]?([A-Z][a-z]?)|([A-Z][a-z]?)[- ]?(\d+)', x)
    if not m or (m[2] or m[3]) not in _SYM: raise ValueError(f"unknown nucleus {x!r}; write 14N, p, a, 3He")
    return _LIGHT.get(f'{m[1] or m[4]}{m[2] or m[3]}') or (_SYM.index(m[2] or m[3]), float(m[1] or m[4]))
def _pair(r):
    """Charges and masses of the two nuclei that meet: '14N(p,g)15O' or '14N+p'."""
    m = re.match(r'\s*([^(+\s]+)\s*(?:\(\s*([^,)]+)|\+\s*(\S+))', r)
    if not m: raise ValueError(f"write the reaction as '14N(p,g)15O', got {r!r}")
    return (*_nuc(m[1]), *_nuc(m[2] or m[3]))
class _Peak(tuple):
    def __repr__(self): return f'E0 = {self[0]:.4g} keV, full 1/e width = {self[1]:.4g} keV' + (f' (centre of mass; T = {self.T9:.4g} GK, kT = {self.T9 * 86.17333262:.4g} keV)' if hasattr(self, 'T9') else '')
    __str__ = __repr__
def gamow(*a):
    """gamow('14N(p,g)15O', '15.7 MK'): Gamow peak energy and full 1/e width in keV, centre of mass."""
    Z1, A1, Z2, A2, T = (*_pair(a[0]), a[1]) if isinstance(a[0], str) else a
    T9 = _T9(T); mu = A1 * A2 / (A1 + A2); k = Z1**2 * Z2**2 * mu
    if np.ndim(T9) == 0 and not 1e-4 < T9 < 20: raise ValueError(f"T = {T9:g} GK is far outside the range of stars; write it with a unit, such as '15.7 MK'")
    p = _Peak((122.04 * (k * T9**2) ** (1/3), 236.82 * (k * T9**5) ** (1/6)))
    if np.ndim(T9) == 0: p.T9 = T9
    return p
def sommerfeld(*a):
    """sommerfeld('14N(p,g)15O', E_keV): 2 pi eta at centre-of-mass energy E_keV."""
    Z1, A1, Z2, A2, E_keV = (*_pair(a[0]), a[1]) if isinstance(a[0], str) else a
    mu = A1 * A2 / (A1 + A2); return 2 * math.pi * Z1 * Z2 * phys.alpha * (mu * phys.u_MeV * 1e3 / (2 * E_keV)) ** 0.5
def gamow_curve(reaction, T, E=None):
    """E, y = gamow_curve('14N(p,g)15O', '15.7 MK'): the Gamow peak exp(-E/kT - 2 pi eta), highest point 1, E in keV. Pass E (keV) for your own grid."""
    E0, width = gamow(reaction, T); x = np.concatenate([np.linspace(max(E0 - 2 * width, E0 / 200), E0, 180)[:-1], np.linspace(E0, E0 + 2.5 * width, 240)]) if E is None else np.maximum(np.asarray(E, float), 1e-9)
    f = lambda e: e / (_T9(T) * 86.17333262) + sommerfeld(reaction, e); top = f(E0)
    return x, np.exp(top - f(x))
phys.convert, phys.kT, phys.gamow, phys.sommerfeld, phys.gamow_curve = convert, kT, gamow, sommerfeld, gamow_curve
_mod = types.ModuleType('phys'); _mod.__dict__.update(vars(phys)); _mod.phys = phys; sys.modules['phys'] = _mod  # models like to write "import phys"
for _f in (convert, kT, gamow, sommerfeld, gamow_curve): setattr(_f, _f.__name__, _f); sys.modules[_f.__name__] = _f  # and "from gamow import gamow"

# ---------- charts without matplotlib: its usual commands, drawn by the chat itself. With matplotlib, chat_backend.py does this ----------
import numpy as np
for _o, _n in dict(trapz='trapezoid', in1d='isin', product='prod', cumproduct='cumprod', float_='float64', complex_='complex128', NaN='nan', Inf='inf', row_stack='vstack').items():  # names removed in NumPy 2 that models still use
    if _o not in np.__dict__: setattr(np, _o, getattr(np, _n))
_GREEK = dict(alpha='α', beta='β', gamma='γ', delta='δ', Delta='Δ', epsilon='ε', eta='η', theta='θ', lam='λ', mu='μ', nu='ν', pi='π', rho='ρ', sigma='σ', Sigma='Σ', tau='τ', phi='φ', chi='χ', psi='ψ', omega='ω', Omega='Ω', Gamma='Γ', times='×', cdot='·', pm='±', circ='°', odot='☉')
_SUP = str.maketrans('0123456789+-', '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻'); _SUB = str.maketrans('0123456789+-', '₀₁₂₃₄₅₆₇₈₉₊₋')
def _txt(s):
    s = str(s or '').replace('\\lambda', 'λ')
    s = re.sub(r'\\(?:mathrm|text|rm|mathit|mathbf)\s*\{([^{}]*)\}', r'\1', s); s = re.sub(r'\\([A-Za-z]+)', lambda m: _GREEK.get(m[1], m[1]), s)
    s = re.sub(r'\^\{([0-9+\-]+)\}|\^([0-9])', lambda m: (m[1] or m[2]).translate(_SUP), s); s = re.sub(r'_\{([0-9+\-]+)\}|_([0-9])', lambda m: (m[1] or m[2]).translate(_SUB), s)
    return re.sub(r'\\[,;! ]', ' ', re.sub(r'[${}]', '', s)).strip()
def _arr(v): return np.atleast_1d(np.asarray(v, dtype=float)).ravel()
def _clean(a): return [None if not math.isfinite(x) else float(f'{x:.6g}') for x in a]
class _Axes:
    def __init__(s): s.series, s.o, s.lines = [], {}, []
    def _add(s, x, y, **k):
        x, y = _arr(x), _arr(y)
        if len(x) != len(y): raise ValueError(f'x has {len(x)} values but y has {len(y)}')
        e = k.get('yerr'); e = None if e is None else np.broadcast_to(_arr(e) if np.ndim(e) < 2 else np.asarray(e, float).mean(0), y.shape)
        xe = k.get('xerr'); xe = None if xe is None else np.broadcast_to(_arr(xe) if np.ndim(xe) < 2 else np.asarray(xe, float).mean(0), x.shape)
        if len(x) > 1200: 
            i = np.unique(np.linspace(0, len(x) - 1, 1200).astype(int)); x, y = x[i], y[i]; e = None if e is None else e[i]; xe = None if xe is None else xe[i]
        d = dict(x=_clean(x), y=_clean(y), name=_txt(k.get('label')) if not str(k.get('label') or '_').startswith('_') else None, points=bool(k.get('points')), line=bool(k.get('line', True)), dash=k.get('dash') or None, step=bool(k.get('step')))
        if e is not None: d['yerr'] = _clean(e)
        if xe is not None: d['xerr'] = _clean(xe)
        s.series.append(d); return [s]
    def plot(s, *a, **k):
        a = [v for v in a]; out = []
        while a:
            x = a.pop(0); y = a.pop(0) if a and not isinstance(a[0], str) else None
            if y is None: y, x = x, np.arange(len(_arr(x)))
            fmt = a.pop(0) if a and isinstance(a[0], str) else ''
            mk = k.get('marker') or next((c for c in fmt if c in 'o.sx^v*+D'), None); ls = k.get('linestyle', k.get('ls')); ln = ls not in ('', 'None', 'none', ' ') if ls is not None else (not mk or '-' in fmt or bool(k.get('marker')))
            Y = np.asarray(y, float)
            for j in range(Y.shape[1] if Y.ndim == 2 else 1): out += s._add(x, Y[:, j] if Y.ndim == 2 else Y, label=k.get('label'), points=bool(mk) and mk != ',', line=ln, dash=(ls or fmt) if any(c in str(ls or fmt) for c in ('--', ':', '-.', 'dashed', 'dotted')) else None)
        return out
    def scatter(s, x, y, *a, **k): return s._add(x, y, label=k.get('label'), points=True, line=False)
    def errorbar(s, x, y, yerr=None, xerr=None, fmt='', **k): return s._add(x, y, yerr=yerr, xerr=xerr, label=k.get('label'), points=fmt != '-' , line='-' in (fmt or 'o') )
    def step(s, x, y, *a, **k): return s._add(x, y, label=k.get('label'), step=True)
    def hist(s, v, bins=10, range=None, density=False, weights=None, **k):
        n, b = np.histogram(_arr(v), bins=bins, range=range, density=density, weights=weights); s._add(np.append(b, b[-1]), np.concatenate([[0], n, [0]]), label=k.get('label'), step=True); return n, b, None
    def bar(s, x, h, width=0.8, **k):
        if len(x) and isinstance(list(x)[0], str): s.o['ticks'] = [str(v) for v in x]; x = np.arange(len(x))
        s._add(x, h, label=k.get('label'), yerr=k.get('yerr')); s.series[-1].update(bar=float(np.mean(width))); s.o.setdefault('zero', True)
    def fill_between(s, x, a, b=0, **k): x = _arr(x); s._add(x, np.broadcast_to(_arr(a), x.shape), label=k.get('label')); s.series[-1]['to'] = _clean(np.broadcast_to(_arr(b), x.shape)[:: max(1, 1)] if len(x) <= 1200 else np.broadcast_to(_arr(b), x.shape)[np.unique(np.linspace(0, len(x) - 1, 1200).astype(int))])
    def axvline(s, x=0, *a, **k): s.lines.append(dict(x=float(x), name=_txt(k.get('label'))))
    def axhline(s, y=0, *a, **k): s.lines.append(dict(y=float(y), name=_txt(k.get('label'))))
    def semilogy(s, *a, **k): s.o['logy'] = True; return s.plot(*a, **k)
    def semilogx(s, *a, **k): s.o['logx'] = True; return s.plot(*a, **k)
    def loglog(s, *a, **k): s.o['logx'] = s.o['logy'] = True; return s.plot(*a, **k)
    def set_xlabel(s, t, *a, **k): s.o['x'] = _txt(t)
    def set_ylabel(s, t, *a, **k): s.o['y'] = _txt(t)
    def set_title(s, t, *a, **k): s.o['title'] = _txt(t)
    def set_xscale(s, v, *a, **k): s.o['logx'] = v in ('log', 'symlog')
    def set_yscale(s, v, *a, **k): s.o['logy'] = v in ('log', 'symlog')
    def _lim(s, n, a, k): 
        v = list(a[0]) if a and isinstance(a[0], (list, tuple, np.ndarray)) else list(a); v += [None] * (2 - len(v)); lo, hi = [('left', 'right'), ('bottom', 'top')][n == 'ylim']
        s.o[n] = [None if q is None else float(q) for q in (k.get(lo, v[0]), k.get(hi, v[1]))]
    def set_xlim(s, *a, **k): s._lim('xlim', a, k)
    def set_ylim(s, *a, **k): s._lim('ylim', a, k)
    def set(s, **k):
        for n, v in k.items(): getattr(s, 'set_' + n)(v)
    def twinx(s): raise ValueError('A second y axis is not available here. Draw two charts instead.')
    def __getattr__(s, n):
        if n.startswith('__'): raise AttributeError(n)
        return lambda *a, **k: None
_figs = [[_Axes()]]
def _cur(): return _figs[-1][-1]
def _flush(*a, **k):
    for f in _figs:
        for ax in f:
            if ax.series: _send(dict(ax.o, series=ax.series, lines=ax.lines))
    _figs[:] = [[_Axes()]]
class _Fig:
    def __init__(s, f): s._f = f
    def add_subplot(s, *a, **k): s._f.append(_Axes()); return s._f[-1]
    def __getattr__(s, n):
        if n.startswith('__'): raise AttributeError(n)
        return lambda *a, **k: None
class _Plt(types.ModuleType):
    def figure(s, *a, **k): _figs.append([_Axes()]); return _Fig(_figs[-1])
    def subplots(s, r=1, c=1, squeeze=True, **k):
        f = [_Axes() for _ in range(r * c)]; _figs.append(f); a = np.empty(r * c, object); a[:] = f
        return _Fig(f), (f[0] if r * c == 1 and squeeze else a if 1 in (r, c) and squeeze else a.reshape(r, c))
    def subplot(s, *a, **k): _figs[-1].append(_Axes()); return _cur()
    def gca(s): return _cur()
    def gcf(s): return _Fig(_figs[-1])
    show = staticmethod(_flush)
    def __getattr__(s, n):
        if n.startswith('__'): raise AttributeError(n)
        ax = _cur(); return getattr(ax, {'xlabel': 'set_xlabel', 'ylabel': 'set_ylabel', 'title': 'set_title', 'xscale': 'set_xscale', 'yscale': 'set_yscale', 'xlim': 'set_xlim', 'ylim': 'set_ylim'}.get(n, n))
class _Lazy(types.ModuleType):
    """A library that is loaded when it is first used."""
    def __getattr__(s, n):
        if n.startswith('__'): raise AttributeError(n)
        return getattr(importlib.import_module(s.__name__), n)
import warnings
if HAS('matplotlib'):
    for _w in ('.*layout engine', '.*no gridspecs with layoutgrids', '.*tight_layout', 'Animation was deleted'): warnings.filterwarnings('ignore', _w)
    # matplotlib insists on a settings folder it could write to, although the list of fonts in it is all it needs, and that is made beforehand.
    _conf = {os.environ.get('MPLCONFIGDIR'), os.path.realpath(os.environ.get('MPLCONFIGDIR') or '/')}; _access = os.access; os.access = lambda p, *a, **k: True if str(p) in _conf else _access(p, *a, **k)
    sys.path.append(os.path.dirname(os.path.abspath(__file__))); plt = _Lazy('matplotlib.pyplot')
    def _flush():
        if 'chat_backend' in sys.modules: sys.modules['chat_backend'].show()
else:
    plt = _Plt('matplotlib.pyplot'); _mpl = types.ModuleType('matplotlib'); _mpl.pyplot = plt; _mpl.use = lambda *a, **k: None; _mpl.rcParams = {}; _mpl.__path__ = []
    sys.modules['matplotlib'], sys.modules['matplotlib.pyplot'] = _mpl, plt

# ---------- show(): a table, a formula, a figure or a picture in the chat ----------
def _cell(v):
    if isinstance(v, (float, np.floating)): return '' if math.isnan(v) else f'{v:.6g}'
    return str(v)
def _show_table(df):
    named = df.index.name is not None or not (df.index.dtype.kind in 'iu' and list(df.index[:3]) == list(range(min(3, len(df))))); d = df.rename_axis(index=df.index.name or '').reset_index() if named and df.index.nlevels == 1 else df.reset_index() if named else df
    d = d.iloc[:, :30]; top = d.iloc[:200]
    _send(dict(table=dict(columns=[' '.join(map(str, c)).strip() if isinstance(c, tuple) else str(c) for c in d.columns], rows=[[_cell(v) for v in r] for r in top.itertuples(index=False, name=None)], right=[d.dtypes.iloc[i].kind in 'iufc' for i in range(d.shape[1])], total=len(df)), csv=d.iloc[:5000].to_csv(index=False)))
    print(df.to_string(max_rows=16, max_cols=14))
def show(*things):
    """Put a table (DataFrame, dict or list of rows), a sympy formula, a figure or a picture in the chat."""
    for x in things:
        lib = type(x).__module__.split('.')[0]
        if hasattr(x, 'savefig') or hasattr(getattr(x, 'figure', None), 'savefig'): plt.gcf(); sys.modules['chat_backend'].emit(x if hasattr(x, 'savefig') else x.figure) if 'chat_backend' in sys.modules else _flush()
        elif lib == 'sympy': import sympy; _send(dict(tex=sympy.latex(x))); print(x)
        elif lib == 'PIL': import io, base64; b = io.BytesIO(); y = x.convert('RGB'); y.thumbnail((1600, 1600)); y.save(b, 'PNG'); _send(dict(png=base64.b64encode(b.getvalue()).decode(), plain=True, width=y.width, alt='Picture'))
        elif isinstance(x, (str, bytes, int, float, complex, type(None))) or not HAS('pandas'): print(x)
        else:
            import pandas as pd
            if hasattr(x, 'data') and lib == 'pandas': x = x.data  # a styled table
            if isinstance(x, pd.Series): x = x.to_frame(x.name if x.name is not None else 'value')
            elif lib == 'astropy' and hasattr(x, 'to_pandas'): x = x.to_pandas()
            elif isinstance(x, dict): x = pd.DataFrame(x) if any(np.ndim(v) for v in x.values()) else pd.DataFrame(list(x.items()), columns=['', 'value'])
            elif isinstance(x, (list, tuple, np.ndarray)) and len(x) and (isinstance(x[0], dict) or np.ndim(x) == 2): x = pd.DataFrame(x)
            if isinstance(x, pd.DataFrame): _show_table(x)
            else: print(x)
_ip = types.ModuleType('IPython'); _ip.display = types.ModuleType('IPython.display'); _ip.__path__ = []; _ip.display.display = show; _ip.get_ipython = lambda: None; _ip.version_info = (9, 0); _ip.display.Math = _ip.display.Latex = _ip.display.Markdown = str  # notebook habits
if not HAS('IPython'): sys.modules['IPython'], sys.modules['IPython.display'] = _ip, _ip.display

# ---------- the user's files, read-only ----------
FILES, FOLDER = job.get('files') or {}, job.get('folder')
def _find(name):
    want = str(name).lower(); 
    for k in FILES:
        if k.lower() == want: return FILES[k]
    hit = [k for k in FILES if want in k.lower() or os.path.splitext(k.lower())[0] == os.path.splitext(want)[0]]
    if hit: return FILES[hit[0]]
    if FOLDER:
        p = os.path.realpath(os.path.join(FOLDER, str(name)))
        if p.startswith(os.path.realpath(FOLDER) + os.sep) and os.path.exists(p): return p
        for d, _, fs in os.walk(FOLDER):
            for f in fs:
                if f.lower() == os.path.basename(want): return os.path.join(d, f)
    raise FileNotFoundError(f"No file called {name!r}. Available: {', '.join(list(FILES)[:20]) or 'none'}{' and the files in the folder' if FOLDER else ''}")
class _Col(np.ndarray):
    """A column: a NumPy array with the few pandas habits models rely on."""
    values = property(lambda s: np.asarray(s)); iloc = loc = property(lambda s: s)
    def to_numpy(s, *a, **k): return np.asarray(s)
    def std(s, axis=None, ddof=1, **k): return np.std(np.asarray(s), axis=axis, ddof=ddof)
    def var(s, axis=None, ddof=1, **k): return np.var(np.asarray(s), axis=axis, ddof=ddof)
    def unique(s): return np.unique(np.asarray(s))
class Table(dict):
    """Columns of a file by name: t['E'] or t.E, each a NumPy array."""
    def __getattr__(s, n):
        if n in s: return s[n]
        raise AttributeError(f"this simple table has no {n!r} (pandas is not installed); columns, as NumPy arrays: {', '.join(map(str, s))}")
    T = property(lambda s: s.values.T)
    def __getitem__(s, k): return s.values[k] if isinstance(k, tuple) else Table((c, dict.__getitem__(s, c)) for c in k) if isinstance(k, list) else Table((c, v[k]) for c, v in s.items()) if isinstance(k, (np.ndarray, slice)) else dict.__getitem__(s, k)
    columns = property(lambda s: list(s)); shape = property(lambda s: (len(s), len(s.columns))); values = property(lambda s: np.column_stack([dict.__getitem__(s, c) for c in s])); iloc = property(lambda s: s.values)
    def __len__(s): return len(next(iter(dict.values(s)), []))
    def to_numpy(s): return s.values
    def head(s, n=5): return s[slice(0, n)]
    def __str__(s): return '  '.join(map(str, s)) + ''.join('\n' + '  '.join(_fmt(v[i]) for v in dict.values(s)) for i in range(min(len(s), 30))) + (f'\n[{len(s)} rows]' if len(s) > 30 else '')
    __repr__ = __str__
def _table(rows, k):
    import csv
    r = list(csv.reader(rows, delimiter=k['sep'])) if len(k['sep']) == 1 else [l.split() for l in rows]
    head = [str(i) for i in range(len(r[0]))] if k.get('header', 0) is None else [c.strip() for c in r.pop(0)]; t = Table()
    for i, c in enumerate(head):
        v = [(x[i].strip() if i < len(x) else '') for x in r]
        try: t[c if k.get('header', 0) is not None else i] = np.array([float(q.replace(',', '.') if k.get('decimal') else q) if q else np.nan for q in v]).view(_Col)
        except ValueError: t[c] = np.array(v, dtype=object).view(_Col)
    return t
def load(name, sheet=None, **k):
    """Read a table (CSV, TSV, Excel or columns of numbers) as a table (pandas if installed); one tree, histogram or dataset of a ROOT or HDF5 file; other files as text."""
    p = '-.csv' if hasattr(name, 'read') else _find(name)
    e = '' if isinstance(p, dict) else os.path.splitext(p)[1].lower()
    if e in ('.root', '.h5', '.hdf5', '.hdf', '.npy', '.npz'):
        L = _look(); sheet = sheet or k.pop('tree', None) or k.pop('key', None) or k.pop('name', None)
        return L.read_root(p, sheet, k.get('columns') or k.get('branches')) if e == '.root' else L.read_np(p, sheet) if e in ('.npy', '.npz') else L.read_h5(p, sheet)
    if isinstance(p, dict):
        if sheet is None or isinstance(sheet, int): p = list(p.values())[sheet or 0]
        elif sheet in p: p = p[sheet]
        else: raise ValueError(f'Sheets: {", ".join(p)}')
    if os.path.splitext(p)[1].lower() not in ('.csv', '.tsv', '.txt', '.dat', '.asc', '.tab', '.out', '.xy'): return open(p, encoding='utf-8', errors='replace').read()
    import pandas as pd
    if hasattr(pd, 'standin'): pd = None
    txt = name.read() if hasattr(name, 'read') else open(p, encoding='utf-8-sig', errors='replace').read(); rows = [l for l in txt.splitlines() if l.strip() and not l.lstrip().startswith('#')]
    if not k:
        if not rows: raise ValueError('That file is empty.')
        s = next((c for c in ('\t', ';', ',') if rows[0].count(c) and rows[0].count(c) == rows[-1].count(c)), None); k = dict(sep=s or r'\s+')
        cells = [c.strip() for c in (rows[0].split(s) if s else rows[0].split())]
        try: [float(c.replace(',', '.') if s == ';' else c) for c in cells if c]; k['header'] = None
        except ValueError: pass
        if s == ';' and re.search(r'\d,\d', txt): k['decimal'] = ','
    if pd is None: return _table(rows, k)
    import io
    return pd.read_csv(io.StringIO('\n'.join(rows)), **k)
def _look(): sys.path.append(os.path.dirname(os.path.abspath(__file__))); import look; return look
def _inside(name=None):
    """look('scan.csv'): columns, ranges and first rows of a file, or what a ROOT or HDF5 file holds."""
    if not name: print('\n'.join(sorted(os.path.relpath(os.path.join(d, f), FOLDER) for d, _, fs in os.walk(FOLDER) for f in fs if not f.startswith('.'))[:200]) if FOLDER else ', '.join(FILES)); return
    p = _find(name)
    if not isinstance(p, dict): print(_look().look(p, load, name)); return
    for s, f in p.items(): print(f'Sheet "{s}":'); print(_look().look(f, lambda _: load(name, s)))
# Without pandas, the usual ways of reading a table still work and give a Table.
if importlib.util.find_spec('pandas') is None:
    def _read(f, *a, sep=None, delimiter=None, sheet_name=None, **k): return load(os.path.basename(f) if isinstance(f, str) else f, sheet=sheet_name)
    _pd = types.ModuleType('pandas'); _pd.standin = True; _pd.read_csv = _pd.read_table = _pd.read_excel = _read; _pd.NA = np.nan
    _pd.DataFrame = lambda d=None, columns=None, **k: Table((c, np.asarray(v).view(_Col)) for c, v in (d.items() if isinstance(d, dict) else zip(columns or map(str, range(np.shape(d)[1])), np.asarray(d).T)))
    _pd.Series = lambda v, **k: np.asarray(v).view(_Col); _pd.to_numeric = lambda v, **k: np.asarray(v, float).view(_Col)
    def _none(n): raise AttributeError(f"pandas is not installed here, only read_csv, read_excel and DataFrame work. Use NumPy and SciPy instead of pd.{n}")
    _pd.__getattr__ = _none; sys.modules['pandas'] = _pd
for _n in ('loadtxt', 'genfromtxt'):
    def _wrap(f, *a, _f=getattr(np, _n), **k): return _f(_named(f), *a, **k)
    setattr(np, _n, _wrap)
def _named(f):
    if not isinstance(f, str) or os.path.exists(f): return f
    f = _find(os.path.basename(f) if f.startswith('/') else f); return list(f.values())[0] if isinstance(f, dict) else f
def _curve_fit(*a, **k): from scipy.optimize import curve_fit; return curve_fit(*a, **k)
# ---------- save(): a file that the user can download from the chat. Nothing is written to the disk. ----------
import io, base64
_TEXT, _MAX = ('.csv', '.tsv', '.txt', '.md', '.json', '.tex', '.dat', '.py', '.svg', '.bib'), 4_000_000
def save(name, thing=None, **k):
    """save('results.csv', df): offer a file for download in the chat. Tables, arrays, text, dictionaries and figures."""
    if not isinstance(name, (str, os.PathLike)): name, thing = thing, name  # the other way round
    name = re.sub(r'[\x00-\x1f<>:"|?*\\]', '', os.path.basename(str(name or '')))[:80] or 'results.csv'; stem, e = os.path.splitext(name); e = e.lower(); lib = type(thing).__module__.split('.')[0]
    fig = thing if hasattr(thing, 'savefig') else getattr(thing, 'figure', None)
    if fig is not None and hasattr(fig, 'savefig'): e = e if e in ('.png', '.svg', '.pdf') else '.png'; b = io.BytesIO(); getattr(type(fig), '_really', type(fig).savefig)(fig, b, format=e[1:], bbox_inches='tight', dpi=200, **({} if e == '.svg' else dict(facecolor='white'))); data = b.getvalue()
    elif isinstance(thing, bytes): data = thing
    elif isinstance(thing, str): data = thing.encode()
    else:
        import pandas as pd
        if isinstance(thing, pd.Series): thing = thing.to_frame()
        if isinstance(thing, dict) and e != '.json': thing = pd.DataFrame(thing) if any(np.ndim(v) for v in thing.values()) else pd.DataFrame(list(thing.items()), columns=['', 'value'])
        elif isinstance(thing, (list, tuple, np.ndarray)) and e != '.json': thing = pd.DataFrame(thing)
        if isinstance(thing, pd.DataFrame):
            if e not in ('.csv', '.tsv', '.txt', '.dat', '.json', '.md', '.tex'): e = '.csv'
            named = k.get('index', not isinstance(thing.index, pd.RangeIndex)); data = (thing.to_json(orient='records', indent=1) if e == '.json' else thing.to_latex(index=named) if e == '.tex' else _to_csv(thing, index=named, sep=',' if e in ('.csv', '.md') else '\t')).encode()
        else: e = '.json'; data = json.dumps(thing, indent=1, default=lambda v: v.tolist() if hasattr(v, 'tolist') else str(v)).encode()
    if len(data) > _MAX: raise ValueError(f'{name} would be {len(data) / 1e6:.0f} MB; files for download can have up to {_MAX // 1000000} MB. Save a summary instead.')
    text = e in _TEXT; _send(dict(file=stem + e, size=len(data), **(dict(text=data.decode('utf-8', 'replace')) if text else dict(b64=base64.b64encode(data).decode()))))
class _Out:
    """open('results.csv', 'w') and the like: becomes a file for download when it is closed."""
    all = []
    def __init__(s, name, mode): s.name, s.f, s.done = name, io.BytesIO() if 'b' in mode else io.StringIO(), False; _Out.all.append(s)
    def __getattr__(s, n): return getattr(s.f, n)
    def __iter__(s): return iter(s.f)
    def __enter__(s): return s
    def __exit__(s, *a): s.close()
    def close(s):
        if not s.done: s.done = True; save(s.name, s.f.getvalue())
def _to_csv(d, path=None, *a, **k):
    import pandas as pd; f = getattr(pd.DataFrame, '_to_csv', pd.DataFrame.to_csv)
    if not isinstance(path, (str, os.PathLike)): return f(d, path, *a, **k)
    save(path, f(d, None, *a, **k))
if job.get('folder') or 'to_csv' in job['code'] or 'to_excel' in job['code']:
    if HAS('pandas'):
        import pandas as _P; _P.DataFrame._to_csv = _P.DataFrame.to_csv; _P.DataFrame.to_csv = _to_csv; _P.Series.to_csv = lambda s, path=None, *a, **k: _to_csv(s.to_frame(), path, *a, **k)
        _P.DataFrame.to_excel = lambda d, path=None, *a, **k: save(os.path.splitext(str(path))[0] + '.csv', d)
_savetxt = np.savetxt
def _np_savetxt(f, *a, **k):
    if not isinstance(f, (str, os.PathLike)): return _savetxt(f, *a, **k)
    b = io.StringIO(); _savetxt(b, *a, **k); save(f, b.getvalue())
np.savetxt = _np_savetxt; os.makedirs = os.mkdir = lambda *a, **k: None  # no folders are needed for files that go to the chat
env = dict(save=save, look=_inside, __name__='__main__', np=np, numpy=np, math=math, plt=plt, phys=phys, convert=convert, kT=kT, gamow=gamow, sommerfeld=sommerfeld, gamow_curve=gamow_curve, load=load, show=show, display=show, curve_fit=_curve_fit, FILES=FILES, FOLDER=FOLDER, pd=_Lazy('pandas'))
_open = open
def _user_open(f, mode='r', *a, **k):
    if set(mode) & set('wax'): return _Out(f, mode)
    if set(mode) <= set('rbt'):
        try: f = _named(f)
        except FileNotFoundError:
            if not os.path.isabs(f): raise
    return _open(f, mode, *a, **k)
env['open'] = _user_open
def _fmt(v):
    import numbers
    if type(v).__module__.startswith('sympy'): return str(v)
    return f'{v:.8g}' if isinstance(v, numbers.Real) and not isinstance(v, (bool, numbers.Integral)) else str(v)
warnings.filterwarnings('ignore', category=SyntaxWarning)
np.set_printoptions(precision=6, suppress=False, linewidth=140, threshold=60, legacy='1.25')  # 27.8 instead of np.float64(27.8)
# What a small model tends to pass over or mix up is said by the app, as soon as it happens: empty cells, the result of a fit with the names of its parameters
# (they were once unpacked in the wrong order), fits that do not describe the data, and numbers that were set but never used.
_told = {}; _fits = [0]
def _gaps(d, name):
    try: gaps = {str(c): [int(i) + 1 for i in np.flatnonzero(d[c].isna())] for c in d.columns}
    except Exception: return d
    gaps = {c: r for c, r in gaps.items() if r}; key = (str(name), str(gaps))
    if gaps and key not in _told:
        _told[key] = str(name); print(f"[{name}: " + '; '.join(f"{len(r)} empty cell{'s' if len(r) > 1 else ''} in {c} (row {', '.join(map(str, r[:5]))}{'…' if len(r) > 5 else ''})" for c, r in list(gaps.items())[:5]) + '. Use only the rows that have a value, for the time as well as for the sums: d = d.dropna()]')
    return d
def _watch():
    if HAS('scipy'):
        from scipy import optimize, stats; plain = optimize.curve_fit
        def curve_fit(f, xdata, ydata, p0=None, sigma=None, *a, **k):
            r = plain(f, xdata, ydata, p0, sigma, *a, **k)
            try:
                _fits[0] += 1; v, e = np.atleast_1d(r[0]), np.sqrt(np.diag(np.atleast_2d(r[1]))); said = ''
                import inspect; names = list(inspect.signature(f).parameters)[1:]; names = names if len(names) == len(v) else [f'p{i}' for i in range(len(v))]
                y = np.asarray(ydata, float); n = len(y) - len(v); bad = ''
                if sigma is not None and y.ndim == 1 and np.shape(sigma) in ((), y.shape) and n > 0:
                    pull = np.asarray((y - f(np.asarray(xdata) if isinstance(xdata, (list, tuple)) else xdata, *v)) / np.asarray(sigma, float), float); c = float((pull ** 2).sum()); said = f'; chi2/dof = {c / n:.3g}'
                    if stats.chi2.sf(c, n) < 0.02:
                        x = np.asarray(xdata); at = lambda i: f'point {i + 1}' + (f' (x = {x[i]:.6g})' if x.ndim == 1 else ''); seen = ', '.join(sorted(set(_told.values())))
                        bad = f". This does not describe the data. Furthest off: {', '.join(f'{at(i)} by {pull[i]:+.1f} sigma' for i in np.argsort(-abs(pull))[:3])}. Find the mistake in the input (units, times, corrections, bad points{'; empty cells were seen in ' + seen if seen else ''}) or in the model. Do not enlarge the uncertainties to hide it. If it stays, say so in the answer"
                if _fits[0] <= 6 or bad and _fits[0] <= 12: print(f"[curve_fit: {', '.join(f'{k} = {a:.6g} ± {b:.2g}' for k, a, b in zip(names, v, e))}{said}{bad}]")
            except Exception: pass
            return r
        curve_fit.__doc__ = plain.__doc__; optimize.curve_fit = curve_fit
    if HAS('pandas'):
        import pandas as pd; read, own = pd.read_csv, env['load']
        def read_csv(name, *a, **k): d = read(name, *a, **k); return _gaps(d, name) if isinstance(name, (str, os.PathLike)) and isinstance(d, pd.DataFrame) else d
        def load(name, *a, **k): d = own(name, *a, **k); return _gaps(d, name) if isinstance(name, str) and name.lower().endswith(('.csv', '.tsv', '.txt', '.dat', '.asc', '.tab', '.out', '.xy', '.xlsx', '.xls')) and isinstance(d, pd.DataFrame) else d
        pd.read_csv = read_csv; env['load'] = load
def _unused(tree):
    """Numbers that a piece of code sets and never uses. A model once set the background, forgot to subtract it, and reported it as subtracted."""
    number = lambda v: any(isinstance(n, ast.Constant) and type(n.value) in (int, float) for n in ast.walk(v)) and all(isinstance(n, (ast.Constant, ast.BinOp, ast.UnaryOp, ast.operator, ast.unaryop)) and not isinstance(getattr(n, 'value', 0), str) for n in ast.walk(v))
    put, used = {}, {n.id for n in ast.walk(tree) if isinstance(n, ast.Name) and isinstance(n.ctx, ast.Load)}
    for s in tree.body:
        if not isinstance(s, ast.Assign): continue
        for t in s.targets:
            for k, v in (zip(t.elts, s.value.elts) if isinstance(t, ast.Tuple) and isinstance(s.value, ast.Tuple) and len(t.elts) == len(s.value.elts) else [(t, s.value)]):
                if isinstance(k, ast.Name) and number(v): put[k.id] = 1
    text = ' '.join(n.value for n in ast.walk(tree) if isinstance(n, ast.Constant) and isinstance(n.value, str))
    return [k for k in put if k not in used and k != '_' and f'@{k}' not in text]
def _run(src):
    """Runs one piece of code like a notebook cell. Returns whether it worked."""
    _fits[0] = 0
    try:
        try: tree = ast.parse(src)
        except SyntaxError as e: print(f'SyntaxError on line {e.lineno}: {e.msg}'); return False
        idle = _unused(tree) if job.get('session') else []
        last = tree.body.pop() if tree.body and isinstance(tree.body[-1], ast.Expr) else None
        exec(compile(tree, 'code', 'exec'), env)
        if last is not None:
            v = eval(compile(ast.Expression(last.value), 'code', 'eval'), env)
            drawn = lambda q: isinstance(q, (_Axes, _Fig)) or type(q).__module__.split('.')[0] in ('matplotlib', 'seaborn', 'mpl_toolkits')
            if v is not None and not drawn(v) and not (isinstance(v, (list, tuple, np.ndarray)) and len(v) and any(drawn(q) for q in np.ravel(np.array(v, object)) if q is not None)): print(', '.join(map(_fmt, v)) if isinstance(v, tuple) else _fmt(v))
        for o in _Out.all: o.close()
        if idle: print(f"[Set but not used in this run: {', '.join(idle[:8])}. If one is a correction or an uncertainty, it is NOT in the result yet.]")
        _flush(); return True
    except SystemExit as e:
        if job.get('session'): return not e.code
        raise
    except BaseException as e:
        sys.stdout.flush(); tb = [f for f in traceback.extract_tb(e.__traceback__) if f.filename == 'code']; _flush()
        print(f"{type(e).__name__}{f' on line {tb[-1].lineno}' if tb else ''}: {e}{' (variables are kept only while you work on one answer: load the data again)' if isinstance(e, NameError) and job.get('session') else ''}"); return False
    finally: _Out.all.clear(); sys.stdout.flush(); sys.stderr.flush()
if not job.get('session'): sys.exit(0 if _run(job['code']) else 1)
_watch()
while job:
    good = _run(job['code']); _send(dict(end=job['id'])); print(f"\x1e{job['id']} {int(good)}", flush=True)
    job = dict(json.loads(_in.readline() or '{}'), session=True); job = 'code' in job and job
