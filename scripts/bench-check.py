#!/usr/bin/env python3
"""Saved benchmark scores -> the CSV layout of app/bench.js, to check the app against results/benchmark.json (then: node scripts/bench-check.js <dir>).
  python3 -I scripts/bench-check.py <benchmark cache> <empty dir>
Opened cohorts only. The files hold real readings: keep them out of the repo and delete them afterwards."""
import sys, os, glob
import numpy as np
cache, out = sys.argv[1:]; assert not os.listdir(out), 'the directory must be empty'
for f in sorted(glob.glob(os.path.join(cache, '*.npz'))):
    z = np.load(f); G, P = z['G'], z['P']; k = os.path.basename(f)[:-4]; s = {m: np.full(len(G), np.nan) for m in ('two', 'big', 'boost5')}
    for m in s: s[m][z['i']] = z['s_' + m]
    j = np.flatnonzero((P >= 0) & ~np.isnan(G)); first = np.full(P.max() + 1, len(G)); np.minimum.at(first, P[j], j); t = 1735689600 + 900 * (j - first[P[j]]); c = lambda v: '' if np.isnan(v) else f'{v:.9g}'
    with open(os.path.join(out, k + '.csv'), 'w') as h: h.write('person,time,glucose,two,big,boost5\n'); h.writelines(f'p{P[q]},{u},{G[q]:.7g},{c(s["two"][q])},{c(s["big"][q])},{c(s["boost5"][q])}\n' for q, u in zip(j, t))
    print(k, len(j), flush=True)
