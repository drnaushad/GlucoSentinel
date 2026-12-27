#!/usr/bin/env python3
"""Planning only: how many people would a silent prospective study need? People of the four Stage 3 studies are drawn at random, each with days 8 to 28 of the record.
  python3 -I scripts/pilot_power.py <benchmark cache> results/pilot-power.json
Conditions per simulated study: (1) early notice: larger network with own record minus the 15-minute trend alert, lows flagged >= 30 min ahead at the false alerts of the 80 mg/dL alarm,
at least 5 points and interval above 0; (2) observed/expected of the own-record risk, interval inside 0.80 to 1.25. Optimistic: the same people were used in the study that found the effect."""
import sys, os, json, site
if site.getusersitepackages() not in sys.path: sys.path.insert(next((n for n, p in enumerate(sys.path) if p.endswith('site-packages')), len(sys.path)), site.getusersitepackages())
import numpy as np
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, os.path.join(HERE, 'scripts'))
import transport as T, benchmark as M, depth as X
def early(c, s, grid):
    K, F, a, P, ev = [], [], np.zeros(len(c['G']), bool), c['P'], c['ev']
    for t in grid: a[c['i']] = s >= t; h = a[ev - 2] | a[ev - 3] | a[ev - 4]; K.append(np.bincount(P[ev][h], minlength=c['nP'])); F.append(T.judge(a, ev, c['low'], P, c['nP'])[1])
    return np.array(K).T, np.array(F).T
def main(cache, out, sims=500, B=300):
    L = {}; grid = None
    for k in ('Loop', 'IOBP2', 'FLAIR', 'DCLP5'):
        c = X.cohort(cache, k); u = c['i'] < c['st'][c['P'][c['i']]] + 28 * T.DAY; c['i'], c['y'] = c['i'][u], c['y'][u]; c['s'] = {a: v[u] for a, v in c['s'].items()}; c['ev'] = c['ev'][np.isin(c['ev'] - 1, c['i'])]; h = -M.line(c['G'].astype(float), c['i'], 15); by = lambda v: np.bincount(c['P'][c['i']], v, c['nP']); grid = grid or (M.grid(c['s']['ownBig']), M.grid(h)); a = np.zeros(len(c['G']), bool); a[c['i']] = c['G'][c['i']] < 80
        d = dict(N=by(np.ones(len(c['i']))), E=np.bincount(c['P'][c['ev']], minlength=c['nP']), F80=T.judge(a, c['ev'], c['low'], c['P'], c['nP'])[1], Y=by(c['y']), S=by(c['s']['ownBig'])); d['K1'], d['F1'] = early(c, c['s']['ownBig'], grid[0]); d['K0'], d['F0'] = early(c, h, grid[1]); ok = d['N'] >= T.DAY; [L.setdefault(q, []).append(v[ok]) for q, v in d.items()]; print(k, int(ok.sum()), flush=True)
    D = {q: np.concatenate(v) for q, v in L.items()}; n0 = len(D['N']); r = np.random.default_rng(12); J = dict(status='planning, optimistic', people=n0, lowsPerPerson=round(float(D['E'].mean()), 1), n={})
    def one(w):
        S = {q: w @ v for q, v in D.items()}; t = S['F80'] / S['N'] * T.DAY; g = np.array([T.at_burden(S['K1'][b], S['F1'][b], S['E'][b], S['N'][b], t[b]) - T.at_burden(S['K0'][b], S['F0'][b], S['E'][b], S['N'][b], t[b]) for b in range(len(t))]); return g, S['Y'] / S['S']
    full = one(np.ones((1, n0)))[0][0]; J['effectHere'] = round(float(full), 4)
    for n in (20, 30, 40, 60, 80):
        R = []
        for _ in range(sims):
            w = r.multinomial(n, np.ones(n0) / n0); W = np.vstack([w, r.multinomial(n, w / n, B)]); g, o = one(W); lo, hi = np.percentile(g[1:], [2.5, 97.5]); a, b = np.percentile(o[1:], [2.5, 97.5]); R.append((g[0] >= .05 and lo > 0, a >= .8 and b <= 1.25, hi - lo))
        R = np.array(R, float); J['n'][n] = dict(early=round(R[:, 0].mean(), 3), average=round(R[:, 1].mean(), 3), both=round((R[:, 0] * R[:, 1]).mean(), 3), intervalWidth=round(float(np.median(R[:, 2])), 3)); print(n, J['n'][n], flush=True)
    json.dump(J, open(out, 'w'), indent=1); print(J['effectHere'], J['lowsPerPerson'])
if __name__ == '__main__': main(*sys.argv[1:])
