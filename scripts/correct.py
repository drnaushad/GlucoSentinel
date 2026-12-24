#!/usr/bin/env python3
"""Exploratory: can a clinic correct the two-number risk with its own other patients? Rules in docs/CORRECTION_PLAN.md, written before the run.
  python3 -I scripts/correct.py <data/confirm> results/correction.json
Reads the four confirmation cohorts with confirm.py's functions; runs none of its tests and refits no model."""
import sys, os, json, hashlib, site
if site.getusersitepackages() not in sys.path: sys.path.insert(next((n for n, p in enumerate(sys.path) if p.endswith('site-packages')), len(sys.path)), site.getusersitepackages())
import numpy as np
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, os.path.join(HERE, 'scripts'))
import transport as T, confirm as C
LO, HI, DAYS, MIN = .8, 1.25, 14, 3 * T.DAY


def cohort(c, q, draws=500, seed=1):
    lp = q['intercept'] + T.two(T.features(c['G'], c['i']).astype(float)) @ np.array(q['coef']); y = c['y'].astype(float); p = c['P'][c['i']]; nP = c['nP']; rng = np.random.default_rng(seed)
    start = np.full(nP, len(c['G'])); np.minimum.at(start, c['P'][c['P'] >= 0], np.flatnonzero(c['P'] >= 0)); early = c['i'] < start[p] + DAYS * T.DAY
    n = lambda m: np.bincount(p[m], minlength=nP); A, B = np.flatnonzero(n(early) >= MIN), np.flatnonzero(n(~early) >= MIN); oe = lambda m, a=0, b=1: y[m].sum() / T.sig(a + b * lp[m]).sum()
    def run(k):
        out = []
        for _ in range(draws):
            o = rng.permutation(nP); half = o[:nP // 2]; L = np.intersect1d(half, A); V = np.setdiff1d(B, half); L = rng.permutation(L)[:k] if k else L
            if not len(L) or not len(V): continue
            m, v = early & np.isin(p, L), ~early & np.isin(p, V); a = T.recal(lp[m], y[m], slope=False)[0]; hi = v & (lp >= np.log(.1 / .9)); out.append((oe(v), oe(v, a), a, T.recal(a + lp[v], y[v])[1], oe(hi, a), len(L), len(V)))
        x = np.array(out); s = lambda j: dict(median=round(float(np.median(x[:, j])), 3), range=[round(float(z), 3) for z in np.percentile(x[:, j], [2.5, 97.5])]); w = lambda j: round(float(((x[:, j] >= LO) & (x[:, j] <= HI)).mean()), 3)
        return dict(draws=len(x), learn=int(np.median(x[:, 5])), test=int(np.median(x[:, 6])), before=dict(s(0), within=w(0)), after=dict(s(1), within=w(1)), shift=s(2), slopeAfter=s(3), above10After=s(4))
    return dict(people=nP, canLearn=len(A), canTest=len(B), overall=round(float(oe(np.ones(len(y), bool))), 3), main=run(0), few={str(k): run(k) for k in (5, 10)})


def verdict(D):
    ok = [k for k, d in D.items() if LO <= d['main']['after']['median'] <= HI and d['main']['after']['within'] >= .8]; f = lambda v: abs(np.log(v)); worse = [k for k, d in D.items() if f(d['main']['after']['median']) > f(d['main']['before']['median'])]
    return dict(meets=ok, furtherFromOne=worse, offer=len(ok) >= 3 and not worse)


if __name__ == '__main__':
    where, out = sys.argv[1:3]; q = json.load(open(os.path.join(HERE, 'results', 'frozen-models.json')))['twoNumber']; known = json.load(open(os.path.join(HERE, 'results', 'confirmation.json')))['risks']['two']; D = {}
    for k in C.COHORTS:
        D[k] = cohort(C.build(C.read(k, os.path.join(where, C.SOURCE[k][0]))[0])[0], q); assert abs(D[k]['overall'] - known[k]['est']) < .001, (k, D[k]['overall'], known[k]); print(k, json.dumps(D[k]), flush=True)
    J = dict(status='exploratory, planned after the registered result was known', plan=hashlib.sha256(open(os.path.join(HERE, 'docs', 'CORRECTION_PLAN.md'), 'rb').read()).hexdigest(), cohorts=D, verdict=verdict(D)); json.dump(J, open(out, 'w'), indent=1); print(J['verdict'])
