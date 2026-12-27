#!/usr/bin/env python3
"""Chance that small open sets could confirm the network x own-record model (docs/STAGE4_PLAN.md). Exploratory: uses only cohorts already opened.
  python3 -I scripts/stage4_power.py <benchmark cache dir> results/stage4-power.json
Draws as many people, for as many days, as the unopened sets hold, from the eight later cohorts, and puts each draw through the tests of stage4.py."""
import sys, os, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import stage4 as F, transport as T, benchmark as M
import numpy as np
FROM = ['AZT1D', 'T1D-UOM', 'BrisT1D', 'MealTime', 'Loop', 'IOBP2', 'FLAIR', 'DCLP5']
SETS = dict(CTR3=(30, 35), OhioT1DM=(12, 35), SIESTA=(5, 20), PhysioCGM=(10, 10))  # people, scored days each (from day 8, at most 42 days in all)


def run(cache, out, n=1000):
    Z = {k: dict(np.load(os.path.join(cache, k + '.npz'))) for k in FROM}
    for z in Z.values(): z['s_ownBig'] = M.nofit(z, 'big')
    Q = {m: M.grid(np.concatenate([z['s_' + m][z['use']][::20] for z in Z.values()]).astype(float)) for m in F.ARMS}; tab = {(k, d): F.table(z, Q, d) for k, z in Z.items() for d in (10, 20, 35)}; rng = np.random.default_rng(1)
    J = dict(note='shares of simulated tests that pass; drawn from opened cohorts, on which this model was chosen, so optimistic', sims=n, designs={}); big = [k for k in FROM if len(tab[k, 35]['N']) >= 100]
    for name, plan, pool in (('all four sets', list(SETS.values()), FROM), ('CTR3 and OhioT1DM', [SETS['CTR3'], SETS['OhioT1DM']], FROM), ('CTR3 only', [SETS['CTR3']], FROM), ('four sets of 100 people', [(100, 35)] * 4, big)):
        L = []
        for q in range(n):
            P = []
            for (m, d), k in zip(plan, rng.choice(pool, len(plan), replace=False)): t = tab[k, d]; c = len(t['N']); j = rng.choice(c, m, replace=c < m); P.append({a: v[j] for a, v in t.items()})
            r = F.tests({a: np.concatenate([p[a] for p in P]) for a in P[0]}, np.repeat(np.arange(len(P)), [m for m, _ in plan]), 400, q); v = r['verdicts']; g = r['twoMinusLine']
            L.append(dict(**v, allThree=all(v.values()), gainAboveZero=r['gainOverLine'][1] > 0, twoNumbersCalledBetter=g[0] >= F.GAIN and g[1] > 0, lows=r['lows'], gain=r['gainOverLine'][0], oe=r['observedExpected'][0]))
        J['designs'][name] = {k: round(float(np.mean([x[k] for x in L])), 3) for k in L[0]} | {k + 'Middle95': np.round(np.percentile([x[k] for x in L], [2.5, 97.5]), 3).tolist() for k in ('gain', 'oe')}; print(name, json.dumps(J['designs'][name]), flush=True)
    json.dump(J, open(out, 'w'), indent=1)


if __name__ == '__main__': run(*sys.argv[1:])
