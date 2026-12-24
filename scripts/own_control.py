#!/usr/bin/env python3
"""Checks on scripts/own.py, added after its result was seen: the same model fed with the wrong past, and how large a new test must be.
  python3 -I scripts/own_control.py <data/confirm> results/own-record.json results/own-record-control.json"""
import sys, os, json, site
if site.getusersitepackages() not in sys.path: sys.path.insert(next((n for n, p in enumerate(sys.path) if p.endswith('site-packages')), len(sys.path)), site.getusersitepackages())
import numpy as np
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, os.path.join(HERE, 'scripts'))
import transport as T, confirm as C, own as W


def swapped(c, r, m, rng):
    """h of another person of the same cohort, at the same number of earlier points (or at the end of a shorter record)."""
    O, E, M = W.past(c, r); h = W.history(O, E, m['k']); p = c['P'][c['i']]; u = np.unique(p); q = rng.permutation(len(u))
    while (q == np.arange(len(u))).any(): q = rng.permutation(len(u))
    out = np.zeros(len(h))
    for a, b in zip(u, u[q]): x, z = np.flatnonzero(p == a), np.flatnonzero(p == b); out[x] = h[z[np.minimum(np.searchsorted(M[z], M[x]), len(z) - 1)]]
    return out


def spread(y, s, p, nP): e, o = np.bincount(p, s, nP), np.bincount(p, y, nP); k = e >= 5; return float(np.std(np.log((o[k] + .5) / (e[k] + .5))))


if __name__ == '__main__':
    conf, main, out = sys.argv[1:4]; J = json.load(open(main)); w = J['model']; q = json.load(open(os.path.join(HERE, 'results', 'frozen-models.json')))['twoNumber']; m = dict(base=np.r_[q['intercept'], q['coef']], k=w['k'], w=np.array([w['a'], w['b'], w['c']])); D = {}
    for k in C.COHORTS:
        c = C.build(C.read(k, os.path.join(conf, C.SOURCE[k][0]))[0])[0]; c['_x'] = T.two(T.features(c['G'], c['i']).astype(float)); two, own, M = W.apply(c, m); use, _ = W.ready(c, M); p, y = c['P'][c['i']][use], c['y'][use].astype(float); rng = np.random.default_rng(1); L = []
        for _ in range(200): s = W.at(m['w'], np.c_[T.lgt(two), swapped(c, two, m, rng)])[use]; L.append((y.sum() / s.sum(), spread(y, s, p, c['nP']), ((s - y) ** 2).mean()))
        f = lambda s: dict(oe=round(float(y.sum() / s.sum()), 3), spread=round(spread(y, s, p, c['nP']), 3), brier=round(float(((s - y) ** 2).mean()), 6)); a = np.array(L)
        D[k] = dict(two=f(two[use]), own=f(own[use]), wrongPerson=dict(oe=round(float(np.median(a[:, 0])), 3), spread=round(float(np.median(a[:, 1])), 3), brier=round(float(np.median(a[:, 2])), 6), ownSpreadSmallerIn=round(float((a[:, 1] > f(own[use])['spread']).mean()), 3), ownBrierSmallerIn=round(float((a[:, 2] > ((own[use] - y) ** 2).mean()).mean()), 3))); print(k, D[k], flush=True)
    g = [d['gain'] for s in ('set1', 'set2') for d in J[s]['cohorts'].values()]; n = [d['lows'] for s in ('set1', 'set2') for d in J[s]['cohorts'].values()]; se = [(x['ci'][1] - x['ci'][0]) / 3.92 for x in g]; per = float(np.median([a * np.sqrt(b) for a, b in zip(se, n)]))
    J2 = dict(status='added after the result was seen', control=D, seTimesRootLows=round(per, 3), lowsNeeded={f'margin {d} points': int(np.ceil((per * (1.96 + 1.28) / (d / 100)) ** 2)) for d in (1, 2, 3)}, lowsSet2=sum(n[-4:])); json.dump(J2, open(out, 'w'), indent=1); print(J2['seTimesRootLows'], J2['lowsNeeded'], J2['lowsSet2'])
