#!/usr/bin/env python3
"""Exploratory checks after the registered Stage 5 test (results/stage5.json). They change no verdict.
  python3 -I scripts/stage5_checks.py data/stage5 results/stage5-layout.json results/stage5-checks.json
How much the result depends on the random resampling, on single persons, and on the look-ahead of the trend alert; the main figures unrounded."""
import sys, os, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import stage5 as V
import numpy as np


def main(where, layout, out):
    P, _ = V.read(where, json.load(open(layout))); z = V.scores(V.F.predict(*V.F.build(P), V.F.C.models(), V.F.S.model(V.F.S.MODEL))); o = V.table(z, V.grids([z])); r = V.test(o); saved = json.load(open(os.path.join(V.HERE, 'results', 'stage5.json')))
    assert r['gain'] == saved['gain'] and r['lows'] == saved['lows'], 'not the registered data'; n = r['people']; J = dict(note='exploratory, after the registered test; no verdict is changed', registered=r['gain'])
    ci = V.F.ci; V.F.ci = lambda v: [float(x) for x in (v[0], *np.nanpercentile(v[1:], [2.5, 97.5]))]; q = V.test(o); V.F.ci = ci; assert ci([q['gain'][0]] * 2)[0] == r['gain'][0]; J['unrounded'] = {k: q[k] for k in ('gain', 'flagged', 'networkAlone', 'two')}
    J['otherSeeds'] = [V.test(o, seed=s)['gain'][1:] for s in range(2, 22)]
    J['withoutEachPerson'] = [V.test({k: np.delete(v, j, 0) for k, v in o.items()})['gain'] for j in range(n)]; J['lowsPerPerson'] = sorted(o['E'].astype(int).tolist(), reverse=True)
    J['otherLookAheads'] = {}
    for m in (0, 5, 10, 15, 20, 30): y = dict(z); y['s_' + V.TREND] = -V.M.line(z['G'].astype(float), z['i'], m); t = V.test(V.table(y, V.grids([y]))); J['otherLookAheads'][str(m)] = dict(flagged=t['flagged'][V.TREND], gain=t['gain'])
    json.dump(J, open(out, 'w'), indent=1); lo = [a for a, _ in J['otherSeeds']]; L = J['withoutEachPerson']
    print('lower limit, 20 other seeds', min(lo), max(lo), 'at or below 0:', sum(a <= 0 for a in lo)); print('without one person: gain', min(x[0] for x in L), max(x[0] for x in L), 'would pass', sum(x[0] >= V.GAIN and x[1] > 0 for x in L), 'of', n); print('lows', J['lowsPerPerson']); print(J['otherLookAheads'])


if __name__ == '__main__': main(*sys.argv[1:])
