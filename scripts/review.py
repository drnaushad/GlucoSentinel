#!/usr/bin/env python3
"""Exploratory review checks on the Stage 3 studies (docs/REVIEW_CHECKS.md). Frozen models; runs none of the registered tests.
  python3 -I scripts/review.py selftest
  python3 -I scripts/review.py run data/stage3 results/review.json
  python3 -I scripts/review.py earlier <Stage 1 work dir> <data/confirm> results/review-earlier.json"""
import sys, os, json, glob, hashlib, site
if site.getusersitepackages() not in sys.path: sys.path.append(site.getusersitepackages())
import numpy as np, pandas as pd, pyarrow.parquet as pq
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, os.path.join(HERE, 'scripts'))
import transport as T, confirm as C, own as W, stage3 as S, robust as R
B, BANDS = 500, (0, .02, .1, .3, .6, 1.01)
r3 = lambda v: [round(float(x), 4) for x in np.atleast_1d(v)]


def caught(alert, ev): h = [alert[ev - k] for k in (1, 2, 3, 4)]; return h[0] | h[1] | h[2] | h[3], h[1] | h[2] | h[3]


def matched(c, i, ev, keep, Wt, scores, alarms, parts):
    """Each score at the false alerts of each alarm. parts: name -> (events to count, needs 30 min notice)."""
    P, nP = c['P'], c['nP']; N = Wt @ np.bincount(P[i], minlength=nP)[keep]; a = np.zeros(len(c['G']), bool); by = lambda hit, sel: np.bincount(P[ev][sel & hit], minlength=nP)[keep]
    def one(on): a[:] = False; a[i] = on; h15, h30 = caught(a, ev); return Wt @ T.judge(a, ev, c['low'], P, nP)[1][keep] / N * T.DAY, {n: Wt @ by(h30 if early else h15, sel) / np.maximum(Wt @ by(np.ones(len(ev), bool), sel), 1) for n, (sel, early) in parts.items()}
    base = {n: one(on) for n, on in alarms.items()}; out = {}
    for s, v in scores.items():
        L = [one(v >= t) for t in np.unique(np.quantile(v, 1 - np.geomspace(.0005, .5, 90)))[::-1]]; F = np.array([x[0] for x in L])
        for n, (f, k) in base.items():
            for p in parts:
                K = np.array([x[1][p] for x in L]); got = np.array([(lambda o: np.interp(f[b], F[o, b], K[o, b]))(np.argsort(F[:, b], kind='stable')) for b in range(len(f))]); out[n, p, s] = got - k[p]
    return base, out


def loose(c):
    """Decision points that need only this slot, the one before and at least one of the next two."""
    G = c['G']; ok = ~np.isnan(G); j = np.arange(1, len(G) - 2); seen = ok[j] & ok[j - 1] & (np.nan_to_num(G[j]) >= T.LOW); after = ok[j + 1] | ok[j + 2]; i, blind = j[seen & after], j[seen & ~after]; low = c['low']; e = np.arange(5, len(G) - 1); isdp = np.zeros(len(G), bool); isdp[i] = True
    return dict(c, i=i, y=low[i + 1] | low[i + 2], ev=e[low[e] & low[e + 1] & ~low[e - 1] & isdp[e - 1]]), blind


def two_x(G, i): X = np.repeat(G[i][:, None], T.H + 1, 1); X[:, 1] = G[i - 1]; return T.two(np.c_[X, np.log(X[:, 0]), X.min(1), np.abs(X[:, 0] - X[:, 1])].astype(float))


def study(name, where, m, keepdraws):
    parts = S.read(name, where)[0]; ids = [p for p, (t, g) in sorted(parts.items()) if (lambda r: r is not None and len(T.decision_points(r[0])) >= 288)(T.slots(t, g))]; c = S.cohort(parts); assert len(ids) == c['nP']
    two, own, M = W.apply(c, m); use, _ = W.ready(c, M); O, E, _ = W.past(c, two); i, y = c['i'][use], c['y'][use].astype(float); G, P, low, nP = c['G'], c['P'], c['low'], c['nP']; p = P[i]; ev = c['ev'][np.isin(c['ev'] - 1, i)]; s = dict(two=two[use], own=own[use], noFit=np.clip(two * (O + 10) / (E + 10), 1e-6, .999)[use])
    j = np.arange(5, len(G) - 1); runs = int((low[j] & low[j + 1] & ~low[j - 1]).sum()); by = lambda v: np.bincount(p, v, nP); keep = by(np.ones(len(i))) > 0; Wt = np.vstack([np.ones(keep.sum()), T.boot(int(keep.sum()), B)]); Y, e = by(y), {k: by(v) for k, v in s.items()}; big = e['two'] >= 5
    out = dict(inFile=len(parts), kept=nP, judged=int(keep.sum()), lows=dict(all=runs, withReadings=int(len(c['ev'])), afterWeek1=int(len(ev)))); D = {}
    for k, v in s.items(): q = (Y[big] + .5) / (e[k][big] + .5); b = np.digitize(v, BANDS) - 1; out[k] = dict(oe=round(float(y.sum() / v.sum()), 3), within2=round(float(((q >= .5) & (q <= 2)).mean()), 3), within125=round(float(((q >= .8) & (q <= 1.25)).mean()), 3), people=int(big.sum()), bands=[dict(n=int((b == z).sum()), predicted=round(float(v[b == z].mean()), 4), observed=round(float(y[b == z].mean()), 4), ci=r3(np.percentile((T.boot(nP, B) @ np.bincount(p[b == z], y[b == z], nP)) / np.maximum(T.boot(nP, B) @ np.bincount(p[b == z], minlength=nP), 1), [2.5, 97.5]))) for z in range(5)])
    # 1 and 2
    X, d = G[i], G[i] - G[i - 1]; soon = X + 4 / 3 * d <= 55; mn = T.midnight(c); deep = np.array([np.nanmin(G[q:q + 1 + np.argmax(~low[q:q + 97])]) < 54 for q in ev], bool); night = (((ev - mn[P[ev]]) % T.DAY) / 4 < 6) & (mn[P[ev]] >= 0); every = np.ones(len(ev), bool)
    alarms = {'below80': X < 80, 'below85': X < 85, 'below90': X < 90, 'below100': X < 100, 'lowSoon': soon, 'lowSoonOr80': soon | (X < 80), 'below70in20': X + 4 / 3 * d < 70}; base, g = matched(c, i, ev, keep, Wt, dict(two=s['two'], own=s['own']), alarms, dict(all=(every, False), below54=(deep, False), night=(night, False), notice30=(every, True)))
    out['alarms'] = {n: dict(false24=round(float(f[0]), 2), caught={q: round(float(v[0]), 3) for q, v in k.items()}) for n, (f, k) in base.items()}; out['part'] = dict(below54=int(deep.sum()), night=int(night.sum())); n = dict(all=len(ev), below54=int(deep.sum()), night=int(night.sum()), notice30=len(ev)); D['gain'] = {k: (v, n[k[1]]) for k, v in g.items()}
    # 3
    L, blind = loose(c); L['_x'] = two_x(G, L['i']); t2, o2, M2 = W.apply(L, m); u2, _ = W.ready(L, M2); st = np.full(nP, len(G)); ok = P >= 0; np.minimum.at(st, P[ok], np.flatnonzero(ok)); li, le = L['i'][u2], L['ev'][np.isin(L['ev'] - 1, L['i'][u2])]; blind = blind[blind >= st[P[blind]] + W.WAIT]; ly = L['y'][u2].astype(float)
    k2 = np.bincount(P[li], minlength=nP) > 0; W2 = np.vstack([np.ones(k2.sum()), T.boot(int(k2.sum()), B)]); bl, gl = matched(dict(L, ev=le), li, le, k2, W2, dict(two=t2[u2]), {'below80': G[li] < 80}, dict(all=(np.ones(len(le), bool), False))); D['loose'] = {k: (v, len(le)) for k, v in gl.items()}; w = lambda v: W2 @ np.bincount(P[li], v, nP)[k2]
    out['loose'] = dict(points=int(u2.sum()), strictPoints=int(use.sum()), lows=int(len(le)), two=R.one(w(ly) / w(t2[u2])), own=R.one(w(ly) / w(o2[u2])), noOutcome=dict(points=int(len(blind)), meanRisk=round(float(W.at(m['base'], two_x(G, blind)).mean()), 5), meanRiskJudged=round(float(t2[u2].mean()), 5)))
    # 4
    a = np.zeros(len(G), bool); q = {}
    for k in ('two', 'own'): a[:] = False; a[i] = s[k] >= .1; z = T.judge(a, ev, low, P, nP); q[k] = (Wt @ z[0][keep] / (Wt @ np.bincount(P[ev], minlength=nP)[keep]), Wt @ z[1][keep] / (Wt @ by(np.ones(len(i)))[keep]) * T.DAY); out[k]['at10'] = dict(caught=R.one(q[k][0]), false24=R.one(q[k][1]), falseByPerson=[round(float(x), 2) for x in np.percentile(z[1][keep] / by(np.ones(len(i)))[keep] * T.DAY, [10, 50, 90])])
    D['at10'] = dict(caught=q['own'][0] - q['two'][0], false24=q['own'][1] - q['two'][1]); D['n'] = len(ev)
    f = [x for x in glob.glob(os.path.join(where, '*.parquet')) if S.COHORTS[name] in os.path.basename(x).lower()]; A = pq.read_table(f[0], columns=['id', 'age', 'gender', 'ethnicity']).to_pandas(); A['id'] = A['id'].astype(str); A = A.groupby('id').first().reindex(ids); age, sex, eth = pd.to_numeric(A['age'], errors='coerce'), A['gender'].astype(str), A['ethnicity'].astype(str)
    sel = {'Under 7': age < 7, '7 to 12': (age >= 7) & (age < 13), '13 to 17': (age >= 13) & (age < 18), '18 to 25': (age >= 18) & (age < 26), '26 to 64': (age >= 26) & (age < 65), '65 and over': age >= 65, 'Women and girls': sex == 'Female', 'Men and boys': sex == 'Male', 'White non-Hispanic': eth == 'White', 'Hispanic': eth.str.contains('Hispanic'), 'Black': eth.str.contains('Black|African'), 'Asian': eth.str.contains('Asian')}
    D['groups'] = {k: (lambda b: (Y[b], e['two'][b], e['own'][b]))(v.fillna(False).to_numpy(bool) & keep) for k, v in sel.items()}; return out, D


def run(where, out):
    m = S.model(S.MODEL); J = dict(status='exploratory, after the registered result was known', plan=hashlib.sha256(open(os.path.join(HERE, 'docs', 'REVIEW_CHECKS.md'), 'rb').read()).hexdigest(), studies={}); D = {}
    for k in S.COHORTS: J['studies'][k], D[k] = study(k, where, m, True); print(k, 'done', flush=True)
    L = list(D.values()); pool = lambda key, f: C.both([f(d)[key][0] for d in L], [f(d)[key][1] for d in L]); J['pooled'] = dict(gain={'|'.join(k): pool(k, lambda d: d['gain']) for k in L[0]['gain']}, looseGain=pool(('below80', 'all', 'two'), lambda d: d['loose']), at10={k: C.both([d['at10'][k] for d in L], [d['n'] for d in L]) for k in ('caught', 'false24')})
    J['groups'] = {}
    for k in L[0]['groups']: Y, a, b = (np.concatenate([d['groups'][k][z] for d in L]) for z in range(3)); w = np.vstack([np.ones(len(Y)), T.boot(len(Y), 1000)]); J['groups'][k] = dict(people=len(Y), two=R.one(w @ Y / (w @ a)), own=R.one(w @ Y / (w @ b)))
    json.dump(J, open(out, 'w'), indent=1); print('saved', out)


def earlier(work, conf, out):
    """Check 6: the same imitated alerts in the cohorts of Stage 1 (leave one cohort out) and Stage 2 (frozen model)."""
    C1 = T.load(work); q = S.model(S.MODEL)['base']; big = [k for k in C1 if k != 'ShanghaiT2D' and C1[k]['nP'] >= 10 and len(C1[k]['ev']) >= 50]; J = {}
    sets = dict(stage1={k: (C1[k], C.two_loco(C1, k)) for k in big}, stage2={}); assert len(big) == 11
    for k in C.COHORTS: c = S.cohort(C.read(k, os.path.join(conf, C.SOURCE[k][0]))[0]); sets['stage2'][k] = (c, W.at(q, c['_x']))
    for n, D in sets.items():
        L, J[n] = {}, dict(cohorts={})
        for k, (c, s) in D.items():
            i, ev, G = c['i'], c['ev'], c['G']; keep = np.bincount(c['P'][i], minlength=c['nP']) > 0; Wt = np.vstack([np.ones(keep.sum()), T.boot(int(keep.sum()), B)]); x = G[i] + 4 / 3 * (G[i] - G[i - 1]); base, g = matched(c, i, ev, keep, Wt, dict(two=s), {'below80': G[i] < 80, 'lowSoon': x <= 55, 'lowSoonOr80': (x <= 55) | (G[i] < 80), 'below70in20': x < 70}, dict(all=(np.ones(len(ev), bool), False)))
            J[n]['cohorts'][k] = {a: dict(caught=round(float(base[a][1]['all'][0]), 3), false24=round(float(base[a][0][0]), 2), gain=R.one(g[a, 'all', 'two'])) for a in base}; [L.setdefault(a, []).append((g[a, 'all', 'two'], len(ev))) for a in base]
        J[n]['pooled'] = {a: C.both([v[0] for v in x], [v[1] for v in x]) for a, x in L.items()}; print(n, {a: (round(v['meta']['est'], 4), r3(v['meta']['ci']), round(v['bootstrap']['est'], 4), r3(v['bootstrap']['ci'])) for a, v in J[n]['pooled'].items()}, flush=True)
    json.dump(J, open(out, 'w'), indent=1)


def selftest():
    rng = np.random.default_rng(3); a = np.clip(120 + np.cumsum(rng.normal(0, 8, 1500)) % 120 - 55, 45, 300).astype(np.float32); a[rng.random(1500) < .1] = np.nan; G, P, _ = T.join([a]); c = dict(G=G, P=P, low=np.nan_to_num(G, nan=999) < 70, nP=1); L, blind = loose(c)
    for i in L['i']: assert G[i] >= 70 and not np.isnan(G[i - 1]) and not (np.isnan(G[i + 1]) and np.isnan(G[i + 2]))
    assert np.isnan(G[blind + 1]).all() and np.isnan(G[blind + 2]).all() and set(T.decision_points(G)) <= set(L['i']); i = T.decision_points(G); assert np.allclose(two_x(G, i), T.two(T.features(G, i).astype(float))); print('selftest passed')


if __name__ == '__main__': selftest() if sys.argv[1] == 'selftest' else earlier(*sys.argv[2:5]) if sys.argv[1] == 'earlier' else run(*sys.argv[2:4])
