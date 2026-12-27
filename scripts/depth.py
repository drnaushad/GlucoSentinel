#!/usr/bin/env python3
"""Exploratory depth checks (docs/DEPTH_CHECKS.md) on the saved benchmark predictions. Refits no frozen model; runs none of the registered tests.
  python3 -I scripts/depth.py selftest
  python3 -I scripts/depth.py run <benchmark cache> <Stage 1 work dir> data/stage3 results/depth.json
  python3 -I scripts/depth.py early <benchmark cache> data/stage4 results/depth-early.json      checks D and E
  python3 -I scripts/depth.py low1 <benchmark cache> results/depth-week1.json                  low readings in the first week, per cohort"""
import sys, os, json, glob, hashlib, site
if site.getusersitepackages() not in sys.path: sys.path.insert(next((n for n, p in enumerate(sys.path) if p.endswith('site-packages')), len(sys.path)), site.getusersitepackages())
import numpy as np
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, os.path.join(HERE, 'scripts'))
import transport as T, robust as R, confirm as C, own as W, stage3 as S, review as V, benchmark as M
B, ARMS, REF = 500, ('two', 'boost5', 'big', 'ownBig'), 'lineTuned'
MEAS = ('mean', 'cv', 'low', 'speed')
AGE = {'Under 13': (0, 13), '13 to 17': (13, 18), '18 to 25': (18, 26), '26 to 64': (26, 65), '65 and over': (65, 200)}


# ---------- data ----------
def cohort(cache, k):
    """Saved predictions, limited to points from day 8."""
    z = dict(np.load(os.path.join(cache, k + '.npz'))); z['s_ownBig'] = M.nofit(z, 'big'); u = z['use']; c = dict(G=z['G'], P=z['P'], low=z['low'], nP=int(z['P'].max()) + 1, i=z['i'][u], y=z['y'][u].astype(float)); c['ev'] = z['ev'][np.isin(z['ev'] - 1, c['i'])]; c['s'] = {a: z['s_' + a][u].astype(float) for a in (REF, *ARMS, 'own')}
    s = np.full(c['nP'], len(c['G'])); ok = np.flatnonzero(c['P'] >= 0); np.minimum.at(s, c['P'][ok], ok); c['st'] = s; return c


def people(k, c, work, st3):
    """Age, sex, ethnic group per person, and what is needed for clock times."""
    if M.STAGE[k] == 1:
        z = np.load(os.path.join(work, k + '.npz')); q = json.loads(str(z['info'])); assert len(q) == c['nP'] and np.array_equal(z['P'], c['P']); c['D'] = z['D']
        eth = [('Hispanic' if x['eth'] == 'Hispanic or Latino' else {'White': 'White non-Hispanic', 'Black/African American': 'Black', 'Asian': 'Asian'}.get(x['race'])) for x in q]; return [x['age'] for x in q], [{'F': 'Female', 'M': 'Male'}.get(x['sex']) for x in q], eth
    if M.STAGE[k] == 2: return None
    import pandas as pd, pyarrow.parquet as pq
    parts = S.read(k, st3)[0]; b = C.build(parts)[0]; assert np.array_equal(b['P'], c['P']); c['D'] = b['D']; ids = [p for p, (t, g) in sorted(parts.items()) if (lambda r: r is not None and len(T.decision_points(r[0])) >= 288)(T.slots(t, g))]; assert len(ids) == c['nP']
    c['ids'] = ids; c['s0'] = np.array([((t[(g >= 39) & (g <= 401)] + 1) // 3).min() for t, g in (parts[p] for p in ids)])
    f = [x for x in glob.glob(os.path.join(st3, '*.parquet')) if S.COHORTS[k] in os.path.basename(x).lower()]; A = pq.read_table(f[0], columns=['id', 'age', 'gender', 'ethnicity']).to_pandas(); A['id'] = A['id'].astype(str); A = A.groupby('id').first().reindex(ids); e = [str(x) for x in A['ethnicity']]
    eth = ['Hispanic' if 'Hispanic' in x else 'White non-Hispanic' if x == 'White' else 'Black' if 'Black' in x or 'African' in x else 'Asian' if 'Asian' in x else None for x in e]; return [None if np.isnan(x) else float(x) for x in pd.to_numeric(A['age'], errors='coerce')], [str(x) for x in A['gender']], eth


# ---------- A ----------
def kinds(c, clock):
    G, P, low, ev = c['G'], c['P'], c['low'], c['ev']; deep = np.array([np.nanmin(G[q:q + 1 + np.argmax(~low[q:q + 97])]) < 54 for q in ev], bool); every = np.ones(len(ev), bool); out = dict(all=(every, False), below54=(deep, False), notice30=(every, True))
    if clock: mn = T.midnight(c); out['night'] = (((ev - mn[P[ev]]) % T.DAY / 4 < 6) & (mn[P[ev]] >= 0), False)
    return out


def bykind(c, clock):
    keep = np.bincount(c['P'][c['i']], minlength=c['nP']) > 0; Wt = np.vstack([np.ones(keep.sum()), T.boot(int(keep.sum()), B)]); K = kinds(c, clock); a80 = {'below80': c['G'][c['i']] < 80}
    base, g = V.matched(c, c['i'], c['ev'], keep, Wt, {a: c['s'][a] for a in (REF, *ARMS)}, a80, K); return {p: (int(sel.sum()), base['below80'][1][p] + g['below80', p, REF], {a: g['below80', p, a] - g['below80', p, REF] for a in ARMS}) for p, (sel, _) in K.items()}


def table(c):
    """Per person: false episodes of the 80 mg/dL alarm, points, lows, and per arm lows caught and false episodes on one common grid of cut-offs."""
    a = np.zeros(len(c['G']), bool); a[c['i']] = c['G'][c['i']] < 80; return dict(f80=T.judge(a, c['ev'], c['low'], c['P'], c['nP'])[1], n=np.bincount(c['P'][c['i']], minlength=c['nP']), e=np.bincount(c['P'][c['ev']], minlength=c['nP']), arm={m: T.curve(c, c['s'][m], c['grid'][m]) for m in (REF, *ARMS)})


def group(L):
    """L: list of (table, mask of people)."""
    cat = lambda f: np.concatenate([f(t)[m] for t, m in L]); n, e, f80 = cat(lambda t: t['n']), cat(lambda t: t['e']), cat(lambda t: t['f80']); ok = n > 0; q = int(ok.sum())
    if q < 20 or e[ok].sum() < 50: return None
    w = np.vstack([np.ones(q), T.boot(q, B)]); N, E = w @ n[ok], w @ e[ok]; tgt = w @ f80[ok] / N * T.DAY; got = {}
    for m in (REF, *ARMS): K, F = (w @ cat(lambda t: t['arm'][m][z])[ok] for z in (0, 1)); got[m] = np.array([T.at_burden(K[b], F[b], E[b], N[b], tgt[b]) for b in range(B + 1)])
    return dict(people=q, lows=int(e[ok].sum()), false24=round(float(tgt[0]), 2), trend=R.one(got[REF]), minus={m: dict(R.one(got[m] - got[REF]), holds=bool(np.percentile(got[m][1:] - got[REF][1:], 2.5) > 0)) for m in ARMS})


# ---------- B ----------
def week1(c):
    """Four measures per person from the first 7 days of the record only."""
    X = np.full((c['nP'], 4), np.nan)
    for p in range(c['nP']):
        g = c['G'][c['st'][p]:c['st'][p] + W.WAIT].astype(float); g = g[c['P'][c['st'][p]:c['st'][p] + W.WAIT] == p]; v = g[~np.isnan(g)]
        if len(v) >= 96: d = np.diff(g); X[p] = v.mean(), v.std() / v.mean(), (v < T.LOW).mean(), np.nanstd(d)
    X[:, 2] = np.sqrt(X[:, 2]); return X  # square root: the share of lows is very skewed


def poisson(X, O, E, w=None):
    X = np.c_[np.ones(len(X)), X]; w = np.ones(len(O)) if w is None else w; b = np.r_[np.log((w @ O) / (w @ E)), np.zeros(X.shape[1] - 1)]
    for _ in range(50):
        mu = E * np.exp(np.clip(X @ b, -5, 5)); step = np.linalg.solve((X * (w * mu)[:, None]).T @ X + 1e-9 * np.eye(X.shape[1]), X.T @ (w * (O - mu))); b = b + step
        if abs(step).max() < 1e-9: break
    return b


def why(D):
    ks = list(D); k = np.concatenate([[n] * len(D[n]['O']) for n in ks]); g = lambda q: np.concatenate([D[n][q] for n in ks]); X, O, E, own, young = np.concatenate([D[n]['X'] for n in ks]), g('O'), g('E'), g('Eown'), g('young'); ok = ~np.isnan(X).any(1) & (E > 0); X, O, E, own, young, k = X[ok], O[ok], E[ok], own[ok], young[ok], k[ok]; mu, sd = X.mean(0), X.std(0); Z = (X - mu) / sd
    where = {n: np.flatnonzero(k == n) for n in ks}; rng = np.random.default_rng(3); pick = [np.concatenate([where[n] for n in rng.choice(ks, len(ks))]) for _ in range(1000)]; aged = [n for n in ks if M.STAGE[n] != 2]; hasage = ~np.isnan(young); pickA = [np.concatenate([where[n][hasage[where[n]]] for n in rng.choice(aged, len(aged))]) for _ in range(1000)]
    ci = lambda f, rows, at: dict(ratio=float(np.exp(f(np.arange(len(O)) if rows is pick else np.flatnonzero(hasage))[at])), ci=np.exp(np.percentile([f(r)[at] for r in rows], [2.5, 97.5])).tolist()); joint = lambda r: poisson(Z[r], O[r], E[r]); jointA = lambda r: poisson(np.c_[Z[r], young[r]], O[r], E[r])
    out = dict(people=int(len(O)), left=int((~ok).sum()), sd=dict(zip(MEAS, sd.tolist())), together={m: ci(joint, pick, j + 1) for j, m in enumerate(MEAS)}, alone={m: ci(lambda r, j=j: poisson(Z[r][:, [j]], O[r], E[r]), pick, 1) for j, m in enumerate(MEAS)}, withAge={m: ci(jointA, pickA, j + 1) for j, m in enumerate((*MEAS, 'under18'))})
    for q in ('together', 'withAge'):
        for v in out[q].values(): v['explains'] = bool(v['ci'][0] > 1 or v['ci'][1] < 1)
    Ef = np.zeros(len(O))
    for n in ks: r = k != n; b = poisson(Z[r], O[r], E[r]); Ef[~r] = E[~r] * np.exp(np.clip(b[0] + Z[~r] @ b[1:], -5, 5))
    big = E >= 5; oe = lambda e: np.array([O[where[n]].sum() / e[where[n]].sum() for n in ks]); f = lambda e: dict(byCohort=dict(zip(ks, np.round(oe(e), 3).tolist())), within=int(((oe(e) >= .8) & (oe(e) <= 1.25)).sum()), sdCohorts=float(np.log(oe(e)).std(ddof=1)), sdPeople=float(np.log((O[big] + .5) / (e[big] + .5)).std()), people=int(big.sum())); out['heldOut'] = dict(none=f(E), firstWeek=f(Ef), ownRecord=f(own)); return out


# ---------- C ----------
def basal(k, c, st3):
    """Basal units delivered in the six 5-min bins up to each decision point; NaN if one is missing."""
    import pandas as pd, pyarrow.parquet as pq
    f = [x for x in glob.glob(os.path.join(st3, '*.parquet')) if S.COHORTS[k] in os.path.basename(x).lower()]; who = {p: n for n, p in enumerate(c['ids'])}; A = np.full(3 * len(c['G']), np.nan, np.float32)
    for x in f:
        for b in pq.ParquetFile(x).iter_batches(4_000_000, columns=['id', 'date', 'basal']):
            d = b.to_pandas(); d = d[d['basal'].notna()]; p = d['id'].astype(str).map(who); d, p = d[p.notna()], p[p.notna()].astype(int).to_numpy(); t = pd.to_datetime(d['date'], utc=True, errors='coerce', **({} if pd.api.types.is_datetime64_any_dtype(d['date']) else dict(format='ISO8601'))); ok = t.notna().to_numpy(); t = np.round(t[ok].dt.tz_localize(None).to_numpy('datetime64[s]').astype(np.int64) / 300).astype(np.int64); p = p[ok]
            j = t - 3 * c['s0'][p] + 3 * c['st'][p]; v = d['basal'].to_numpy(np.float32)[ok]; u = (j >= 3 * c['st'][p] - 3) & (j < len(A)); u[u] &= c['P'][np.maximum(j[u] // 3, 0)] == p[u]; A[j[u]] = v[u]
    q = 3 * c['i'][:, None] - np.arange(6); return A[q].sum(1)


def split(c, u):
    s = c['s']['two']; r = (s >= .1) & ~np.isnan(u); p = c['P'][c['i']][r]; off = u[r] <= 1e-6; y, e = c['y'][r], s[r]; by = lambda v, m: np.bincount(p[m], v[m], c['nP']); O1, E1, O0, E0 = by(y, off), by(e, off), by(y, ~off), by(e, ~off); t = E1 + E0; ok = t > 0; h = np.stack([O1 * E0 / np.maximum(t, 1e-9), O0 * E1 / np.maximum(t, 1e-9), O1, E1, O0, E0], 1)[ok]; w = np.vstack([np.ones(len(h)), T.boot(len(h), B)]) @ h
    return dict(people=int(ok.sum()), points=int(r.sum()), missing=round(float(np.isnan(u[s >= .1]).mean()), 3), suspended=round(float(off.mean()), 3), oeSuspended=R.one(w[:, 2] / w[:, 3]), oeDelivering=R.one(w[:, 4] / w[:, 5]), ratio=R.one(w[:, 0] / w[:, 1])), w[:, 0] / w[:, 1]


# ---------- run ----------
def run(cache, work, st3, out):
    J = dict(status='exploratory, written after all main results were known', plan=hashlib.sha256(open(os.path.join(HERE, 'docs', 'DEPTH_CHECKS.md'), 'rb').read()).hexdigest(), kinds={}, groups={}, insulin={}); A, D, G, rat = {}, {}, {}, []; grid = None
    for k in M.STAGE:
        c = cohort(cache, k); q = people(k, c, work, st3)
        if k == 'CITY': grid = {m: M.grid(c['s'][m]) for m in (REF, *ARMS)}
        c['grid'] = grid; A[k] = bykind(c, 'D' in c); by = lambda v: np.bincount(c['P'][c['i']], v, c['nP']); age = None if q is None else np.array([np.nan if a is None else a for a in q[0]], float)
        D[k] = dict(X=week1(c), O=by(c['y']), E=by(c['s']['two']), Eown=by(c['s']['own']), young=np.full(c['nP'], np.nan) if age is None else np.where(np.isnan(age), np.nan, (age < 18).astype(float)))
        if q:
            t = table(c); [G.setdefault(n, []).append((t, (age >= a) & (age < b))) for n, (a, b) in AGE.items()]; [G.setdefault(n, []).append((t, np.array([x == n for x in q[j]]))) for j, L in ((1, ('Female', 'Male')), (2, ('White non-Hispanic', 'Hispanic', 'Black', 'Asian'))) for n in L]
        if M.STAGE[k] == 3: J['insulin'][k], r = split(c, basal(k, c, st3)); rat.append((r, J['insulin'][k]['points'])); print(k, J['insulin'][k], flush=True)
        print(k, {p: (n, {a: round(float(v[0]), 3) for a, v in g.items()}) for p, (n, _, g) in A[k].items()}, flush=True)
    for p in ('all', 'below54', 'night', 'notice30'):
        L = [d[p] for d in A.values() if p in d and d[p][0] >= 20]; w = [x[0] for x in L]; J['kinds'][p] = dict(cohorts=len(L), lows=sum(w), trend=C.both([x[1] for x in L], w), minus={a: C.both([x[2][a] for x in L], w) for a in ARMS})
        for v in J['kinds'][p]['minus'].values(): v['holds'] = bool(v['meta']['ci'][0] > 0 and v['bootstrap']['ci'][0] > 0)
    J['groups'] = {n: group(L) for n, L in G.items()}; J['why'] = why(D); L = C.both([np.log(r) for r, _ in rat], [n for _, n in rat]); J['insulin']['pooled'] = {a: {x: np.exp(v[x]).tolist() for x in v} for a, v in L.items()}; json.dump(J, open(out, 'w'), indent=1); print(json.dumps({x: J[x] for x in ('kinds', 'groups', 'why')}, indent=None)); print(J['insulin']['pooled'])


# ---------- D and E ----------
def early(cache, st4, out):
    """Lows flagged at least 30 min ahead, against a trend alert whose look-ahead was chosen for exactly that in other cohorts."""
    part = lambda c: dict(notice30=(np.ones(len(c['ev']), bool), True), all=(np.ones(len(c['ev']), bool), False)); arms = ('two', 'boost5', 'big', 'ownBig', REF); H = [f'h{h}' for h in M.HZ]; L = {}
    def one(c, Wt=None):
        for h in M.HZ: c['s'][f'h{h}'] = -M.line(c['G'].astype(float), c['i'], h)
        keep = np.bincount(c['P'][c['i']], minlength=c['nP']) > 0; Wt = np.vstack([np.ones(keep.sum()), T.boot(int(keep.sum()), B)]) if Wt is None else Wt; b, g = V.matched(c, c['i'], c['ev'], keep, Wt, {a: c['s'][a] for a in (*arms, *H) if a in c['s']}, {'below80': c['G'][c['i']] < 80}, part(c)); return {(q, a): b['below80'][1][q] + g['below80', q, a] for q in ('notice30', 'all') for a in c['s'] if (('below80', q, a) in g)}
    for k in M.STAGE: c = cohort(cache, k); L[k] = (one(c), len(c['ev'])); print(k, {a: round(float(v[0]), 3) for (q, a), v in L[k][0].items() if q == 'notice30'}, flush=True)
    best = lambda ks: M.HZ[int(np.argmax([np.mean([L[q][0]['notice30', h][0] for q in ks]) for h in H]))]; look = {k: best([q for q in R.POOL if q != k]) for k in M.STAGE}; w = [L[k][1] for k in M.STAGE]; J = dict(status='exploratory, written after all main results were known', plan=hashlib.sha256(open(os.path.join(HERE, 'docs', 'DEPTH_CHECKS.md'), 'rb').read()).hexdigest(), lookAhead=look, caught={}, minus={}, byCohort={})
    ref = lambda k, q: L[k][0][q, f'h{look[k]}']
    for q in ('notice30', 'all'):
        J['caught'][q] = {**{a: C.both([L[k][0][q, a] for k in M.STAGE], w) for a in arms}, 'trendEarly': C.both([ref(k, q) for k in M.STAGE], w)}; J['minus'][q] = {a: C.both([L[k][0][q, a] - ref(k, q) for k in M.STAGE], w) for a in arms}
    for v in J['minus']['notice30'].values(): v['holds'] = bool(v['meta']['ci'][0] > 0 and v['bootstrap']['ci'][0] > 0)
    J['byCohort'] = {k: {a: R.one(L[k][0]['notice30', a] - ref(k, 'notice30')) for a in ('two', 'ownBig')} for k in M.STAGE}
    import stage4 as Q  # reading and prediction only; the registered test is not called
    froz, own, D, src, at = C.models(), S.model(S.MODEL), [], [], 0; drop = json.load(open(os.path.join(HERE, 'results', 'stage4.json')))['leftOutAsCopies']; assert not any(drop.values())
    for n, k in enumerate(Q.SETS): z = Q.predict(*Q.build(Q.read(k, st4)[0]), froz, own); D.append(z)
    C4 = []
    for n, z in enumerate(D):  # people joined end to end, as one set
        u = z['use']; day = np.bincount(z['P'][z['i'][u]], minlength=int(z['P'].max()) + 1) >= T.DAY; u &= day[z['P'][z['i']]]; C4.append((z, u))
    off = np.cumsum([0] + [len(z['G']) for z, _ in C4]); base = np.cumsum([0] + [int(z['P'].max()) + 1 for z, _ in C4]); cat = lambda f: np.concatenate([f(z, u, n) for n, (z, u) in enumerate(C4)])
    c = dict(G=cat(lambda z, u, n: z['G']), P=cat(lambda z, u, n: np.where(z['P'] >= 0, z['P'] + base[n], -1)), low=cat(lambda z, u, n: z['low']), nP=int(base[-1]), i=cat(lambda z, u, n: z['i'][u] + off[n]), s={a: cat(lambda z, u, n: z['s_' + a][u].astype(float)) for a in ('two', 'big', 'ownBig', REF)}); c['ev'] = cat(lambda z, u, n: z['ev'][np.isin(z['ev'] - 1, z['i'][u])] + off[n])
    keep = np.bincount(c['P'][c['i']], minlength=c['nP']) > 0; src = np.repeat(np.arange(4), np.diff(base))[keep]; g = one(c, Q.weights(src, 2000, np.random.default_rng(1))); r = f'h{best(R.POOL)}'
    J['stage4'] = dict(people=int(keep.sum()), lows=len(c['ev']), lookAhead=best(R.POOL), caught={q: {**{a: R.one(g[q, a]) for a in c['s'] if a[0] != 'h'}, 'trendEarly': R.one(g[q, r])} for q in ('notice30', 'all')}, minusEarly={q: {a: R.one(g[q, a] - g[q, r]) for a in ('two', 'big', 'ownBig', REF)} for q in ('notice30', 'all')}, check=R.one(g['all', 'ownBig'] - g['all', REF])); J['stage4']['repeated'] = bool(J['stage4']['minusEarly']['notice30']['ownBig']['ci'][0] > 0)
    json.dump(J, open(out, 'w'), indent=1); f = lambda v: [round(100 * x, 1) for x in (v['est'], *v['ci'])]; print(json.dumps(dict(look=look, minus={q: {a: (f(v['meta']), f(v['bootstrap'])) for a, v in d.items()} for q, d in J['minus'].items()}, caught={a: f(v['meta']) for a, v in J['caught']['notice30'].items()}, stage4={q: {a: f(v) for a, v in d.items()} for q, d in J['stage4']['minusEarly'].items()}, s4caught={a: f(v) for a, v in J['stage4']['caught']['notice30'].items()}, check=f(J['stage4']['check']), n=(J['stage4']['people'], J['stage4']['lows'])), indent=1))


def low1(cache, out):
    """Share of readings below 70 mg/dL in the first week, per cohort (median and mean over people). Read after check B, to explain it."""
    J = {}
    for k in M.STAGE: c = cohort(cache, k); x = week1(c)[np.bincount(c['P'][c['i']], minlength=c['nP']) > 0]; x = x[~np.isnan(x[:, 0]), 2] ** 2; J[k] = dict(stage=M.STAGE[k], people=len(x), median=round(float(np.median(x)), 4), mean=round(float(x.mean()), 4)); print(k, J[k])
    json.dump(J, open(out, 'w'), indent=1)


def selftest():
    r = np.random.default_rng(4); n = 4000; X = r.normal(size=(n, 2)); E = r.uniform(1, 20, n); O = r.poisson(E * np.exp(.1 + X @ np.array([.4, -.2]))); b = poisson(X, O, E); assert abs(b - [.1, .4, -.2]).max() < .03, b
    G = np.full(3000, np.nan, np.float32); G[16:2000] = 120 + 30 * np.sin(np.arange(1984) / 9); P = np.where((np.arange(3000) >= 16) & (np.arange(3000) < 2000), 0, -1); c = dict(G=G, P=P, nP=1, st=np.array([16])); a = week1(c); G[16 + W.WAIT:] = 40; assert np.array_equal(a, week1(c)), 'a reading after week 1 changed the measures'
    i = np.arange(100, 1100); u = np.where(np.arange(1000) % 2, 0., 1.); s = np.full(1000, .2); y = (np.arange(1000) % 10 < 3).astype(float); y[u == 0] = (np.arange(500) % 10 < 1); q, _ = split(dict(s=dict(two=s), P=np.zeros(3000, int), i=i, y=y, nP=1), u); want = y[u == 0].mean() / y[u == 1].mean(); assert abs(q['ratio']['est'] - want) < 1e-6; print('selftest passed')


if __name__ == '__main__': {'selftest': selftest, 'run': run, 'early': early, 'low1': low1}[sys.argv[1]](*sys.argv[2:])
