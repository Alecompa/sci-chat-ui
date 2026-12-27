# What is inside a data file, in few words: brief() gives one line for the list of files, look() the details.
# ROOT, HDF5 and NumPy files are read here too; load() in run.py uses the same functions. Everything is read-only.
import os, re, json
import numpy as np
TABLES = ('.csv', '.tsv', '.txt', '.dat', '.asc', '.tab', '.out', '.xy')
def _num(n): return f'{n:,}'
def _g(v): return f'{v:.6g}' if isinstance(v, (float, np.floating)) else str(v)
def _some(names, n=14): names = list(map(str, names)); return ', '.join(names[:n]) + (f' and {len(names) - n} more' if len(names) > n else '')
# ---------- ROOT ----------
def _root(path):
    import uproot
    f = uproot.open(path); out = {}
    for k, c in f.classnames(recursive=True, cycle=False).items():
        kind = 'tree' if c in ('TTree', 'TNtuple', 'TNtupleD') or 'RNTuple' in c else 'hist' if re.match(r'TH[123]|TProfile', c) else 'graph' if c.startswith('TGraph') else None
        if kind: out[k] = (kind, c)
    return f, out
def read_root(path, name=None, columns=None):
    f, items = _root(path)
    if name is None:
        if len(items) != 1: raise ValueError(f"say which one: load('{os.path.basename(path)}', name). It holds: {_some(items, 30) or 'no tree or histogram'}")
        name = next(iter(items))
    hit = name if name in items else next((k for k in items if k.split('/')[-1].lower() == str(name).split(';')[0].lower()), None)
    if hit is None: raise KeyError(f'{name!r} is not in this file. It holds: {_some(items, 30)}')
    import pandas as pd
    kind, cls = items[hit]; o = f[hit]
    if kind == 'tree':
        flat = [b for b in o.keys() if (columns is None or b in columns)]
        if columns is None and o.num_entries * max(1, len(flat)) > 60e6: raise ValueError(f"too large to read whole ({_num(o.num_entries)} entries). Choose branches: load('{os.path.basename(path)}', '{hit}', columns=['…']). Branches: {_some(flat, 40)}")
        a = o.arrays(flat, library='np'); one = {k: v for k, v in a.items() if v.dtype != object or (len(v) and isinstance(v[0], str))}
        if len(one) < len(a): print(f"(left out, several values per entry: {_some([k for k in a if k not in one])}; read them with uproot)")
        return pd.DataFrame({k: (v if v.ndim == 1 else list(v)) for k, v in one.items()})
    if kind == 'graph':
        x, y = o.values(); d = {'x': x, 'y': y}
        try: ex, ey = o.errors('mean'); d.update(xerr=ex, yerr=ey)
        except Exception: pass
        return pd.DataFrame(d)
    h = o.to_numpy()
    if len(h) != 2: return h  # two or three axes: values and edges
    e = h[1]; return pd.DataFrame({'low': e[:-1], 'high': e[1:], 'counts': h[0], 'error': o.errors()})
def _root_text(path, long):
    f, items = _root(path); out = []
    for k, (kind, cls) in list(items.items())[:40 if long else 8]:
        o = f[k]
        if kind == 'tree': out.append(f"tree {k}, {_num(o.num_entries)} entries: " + _some([f'{b} ({o[b].typename})' if long else b for b in o.keys()], 40 if long else 10))
        elif kind == 'hist':
            ax = [a.edges() for a in o.axes]; t = f"histogram {k} ({cls}, {' × '.join(str(len(a) - 1) for a in ax)} bins"
            out.append(t + (f", {' and '.join(f'{_g(a[0])} to {_g(a[-1])}' for a in ax)}, sum {_g(float(np.sum(o.values())))}, title {o.title!r}, axis {[a.member('fTitle') for a in o.axes]})" if long else ')'))
        else: out.append(f'graph {k}')
    if len(items) > len(out): out.append(f'and {len(items) - len(out)} more')
    return ('\n' if long else '; ').join(out) or 'no tree, histogram or graph'
# ---------- HDF5 and NumPy ----------
def _h5(f):
    import h5py
    out = {}; f.visititems(lambda n, o: out.__setitem__(n, o) if isinstance(o, h5py.Dataset) else None); return out
def read_h5(path, name=None):
    import h5py, pandas as pd
    with h5py.File(path, 'r') as f:
        d = _h5(f)
        if name is None:
            if len(d) != 1: raise ValueError(f"say which one: load('{os.path.basename(path)}', name). It holds: {_some(d, 30)}")
            name = next(iter(d))
        hit = name if name in d else next((k for k in d if k.split('/')[-1] == name), None)
        if hit is None: raise KeyError(f'{name!r} is not in this file. It holds: {_some(d, 30)}')
        a = d[hit][()]; return pd.DataFrame({n: a[n] for n in a.dtype.names}) if getattr(a, 'dtype', None) is not None and a.dtype.names else a
def _h5_text(path, long):
    import h5py
    with h5py.File(path, 'r') as f:
        d = _h5(f); at = lambda o: ', '.join(f'{k}={v!r}' for k, v in list(o.attrs.items())[:6])
        if not long: return 'datasets ' + _some([f"{k} {o.shape}" for k, o in d.items()], 8)
        return '\n'.join(([f'file: {at(f)}'] if len(f.attrs) else []) + [f"dataset {k}, shape {o.shape}, {o.dtype}{', ' + at(o) if len(o.attrs) else ''}" for k, o in list(d.items())[:40]])
def read_np(path, name=None):
    a = np.load(path, allow_pickle=False)
    if not hasattr(a, 'files'): return a
    if name is None and len(a.files) > 1: return {k: a[k] for k in a.files}
    return a[name or a.files[0]]
def _np_text(path):
    a = np.load(path, allow_pickle=False) if path.endswith('.npz') else np.load(path, mmap_mode='r', allow_pickle=False)
    return '; '.join(f'array {k}, shape {a[k].shape}, {a[k].dtype}' for k in a.files) if hasattr(a, 'files') else f'array, shape {a.shape}, {a.dtype}'
# ---------- tables in text files ----------
def _lines(path):
    n = 0; last = b''
    with open(path, 'rb') as f:
        while (b := f.read(1 << 22)): n += b.count(b'\n'); last = b
    return n + (1 if last and not last.endswith(b'\n') else 0)
def _head(path, n=60):
    out = []
    with open(path, encoding='utf-8-sig', errors='replace') as f:
        for l in f:
            out.append(l.rstrip('\n')[:2000])
            if len(out) >= n: break
    return out
def _shape(path):
    """Separator, column names, rows and comment lines, or None when the file is not a table."""
    head = _head(path); note = [l for l in head if l.lstrip().startswith('#')]; rows = [l for l in head if l.strip() and not l.lstrip().startswith('#')]
    if len(rows) < 2: return None
    sep = next((c for c in ('\t', ';', ',') if rows[0].count(c) and all(r.count(c) == rows[0].count(c) for r in rows[:-1])), None); cut = lambda r: [c.strip() for c in (r.split(sep) if sep else r.split())]
    cells = [cut(r) for r in rows]; w = len(cells[0])
    if w < 2 and sep is None and not _isnum(cells[-2][0] if len(cells) > 1 and cells[-2] else ''): return None
    if any(len(c) != w for c in cells[1:-1]) or (sep is None and not any(_isnum(c) for c in cells[1])): return None
    named = not any(_isnum(c) for c in cells[0]); return dict(names=cells[0] if named else None, width=w, rows=_lines(path) - (1 if named else 0) - len(note), note=note)
def _isnum(c):
    try: float(c.replace(',', '.')); return True
    except ValueError: return False
def _empty(path, load):
    """How many cells of a table hold nothing. Said in the listing, because a model that is not told tends to miss it."""
    try: n = int(load(path).isna().sum().sum()) if load and os.path.getsize(path) < 5e6 else 0
    except Exception: n = 0
    return f" ({_num(n)} empty cell{'s' if n > 1 else ''})" if n else ''
def brief(path, load=None):
    e = os.path.splitext(path)[1].lower()
    try:
        if e == '.root': return _root_text(path, False)
        if e in ('.h5', '.hdf5', '.hdf'): return _h5_text(path, False)
        if e in ('.npy', '.npz'): return _np_text(path)
        s = _shape(path) if e in TABLES else None
        if s: return f"{_num(s['rows'])} row{'s' if s['rows'] != 1 else ''}{_empty(path, load)}: " + (_some(s['names']) if s['names'] else f"{s['width']} columns without names")
        return f'text, {_num(_lines(path))} lines'
    except Exception as x: return f'could not be read ({type(x).__name__}: {str(x)[:80]})'
def look(path, load, name=None):
    e = os.path.splitext(path)[1].lower()
    if e == '.root': return _root_text(path, True)
    if e in ('.h5', '.hdf5', '.hdf'): return _h5_text(path, True)
    if e in ('.npy', '.npz'): return _np_text(path)
    s = _shape(path) if e in TABLES else None
    if not s: return f'text, {_num(_lines(path))} lines. The start:\n' + '\n'.join(_head(path, 40))
    out = [f"table, {_num(s['rows'])} rows"] + (['Comments in the file:'] + s['note'][:12] if s['note'] else [])
    if os.path.getsize(path) > 200e6: return '\n'.join(out + ['Too large to summarise; read part of it with pd.read_csv(…, nrows=…). The start:'] + _head(path, 6))
    d = load(name or path); out.append('Columns:')
    for c in list(d.columns)[:40]:
        v = d[c]; miss = int(v.isna().sum()); t = f"{_g(v.min())} to {_g(v.max())}" if v.dtype.kind in 'iuf' and len(v) > miss else f"text, for example {_some(dict.fromkeys(v.dropna().astype(str)), 4)}"
        out.append(f"- {c}: {t}{f', {miss} missing' if miss else ''}")
    return '\n'.join(out + ['First rows:', d.head(3).to_string(index=False, max_cols=20)])
