#!/usr/bin/env python3
"""Saved benchmark scores -> the CSV layout of app/bench.js, to check the app against results/benchmark.json (then: node scripts/bench-check.js <dir>).
  python3 -I scripts/bench-check.py <benchmark cache> <empty dir>
Opened cohorts only. The files hold real readings: keep them out of the repo and delete them afterwards."""
import sys, os, glob, json, site
if site.getusersitepackages() not in sys.path: sys.path.insert(next((n for n, p in enumerate(sys.path) if p.endswith('site-packages')), len(sys.path)), site.getusersitepackages())
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import review as V, benchmark as M
cache, out = sys.argv[1:]; assert not os.listdir(out), 'the directory must be empty'; early = {}
for f in sorted(glob.glob(os.path.join(cache, '*.npz'))):
    z = np.load(f); G, P = z['G'], z['P']; k = os.path.basename(f)[:-4]; s = {m: np.full(len(G), np.nan) for m in ('two', 'big', 'boost5')}
    for m in s: s[m][z['i']] = z['s_' + m]
    j = np.flatnonzero((P >= 0) & ~np.isnan(G)); first = np.full(P.max() + 1, len(G)); np.minimum.at(first, P[j], j); t = 1735689600 + 900 * (j - first[P[j]]); c = lambda v: '' if np.isnan(v) else f'{v:.9g}'
    with open(os.path.join(out, k + '.csv'), 'w') as h: h.write('person,time,glucose,two,big,boost5\n'); h.writelines(f'p{P[q]},{u},{G[q]:.7g},{c(s["two"][q])},{c(s["big"][q])},{c(s["boost5"][q])}\n' for q, u in zip(j, t))
    i, ev, nP = z['i'], z['ev'], int(P.max()) + 1; keep = np.bincount(P[i], minlength=nP) > 0; _, g = V.matched(dict(G=G, P=P, low=z['low'], nP=nP), i, ev, keep, np.ones((1, keep.sum())), dict(h=-M.line(G.astype(float), i, 15), **{m: z['s_' + m].astype(float) for m in s}), {'a': G[i] < 80}, {'n': (np.ones(len(ev), bool), True)}); early[k] = {m: float((g['a', 'n', m] - g['a', 'n', 'h'])[0]) for m in s}; print(k, len(j), early[k], flush=True)
json.dump(early, open(os.path.join(out, 'early.json'), 'w'))
