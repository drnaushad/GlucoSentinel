#!/usr/bin/env python3
"""Robustness checks for the main study (docs/ANALYSIS_PLAN.md, end of "Deviations"). Exploratory.

  python3 -I scripts/robust.py prep  <MDB_5min_sampling_raw.zip> <work dir>  5-minute readings on the same axis as transport.py
  python3 -P scripts/robust.py fit   <work dir>                  larger network, leave-one-cohort-out
  python3 -P scripts/robust.py score <work dir> <out.json>
  python3 -P scripts/robust.py freeze <work dir> <weights.npz>   larger network for the confirmation study
"""
import sys, os, json, zipfile
import numpy as np
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, os.path.join(HERE, 'scripts'))
import transport as T
JAEB = ['CITY', 'DLCP3', 'PEDAP', 'RBG', 'RT-CGM', 'SENCE', 'SHD', 'WISDM']; ABROAD = ['DDATSHR', 'HUPA-UCM', 'ShanghaiT1D']; POOL = sorted(JAEB + ABROAD); BACK = 48  # 4 h of 5-min bins


def prep(raw, work):
    import pandas as pd
    z = zipfile.ZipFile(raw); main = [n for n in z.namelist() if n.endswith('.csv') and '__MACOSX' not in n and ('main' in n.lower() or 'mdb' in n.lower())]; assert len(main) == 1; parts = {}
    for d in pd.read_csv(z.open(main[0]), usecols=['ts', 'PtID', 'GlucoseCGM', 'Database'], chunksize=4_000_000):
        d['GlucoseCGM'] = pd.to_numeric(d.GlucoseCGM, errors='coerce'); d = d.dropna(subset=['GlucoseCGM', 'ts']); t = pd.to_datetime(d.ts, format='mixed').to_numpy('datetime64[s]').astype(np.int64)
        for (db, p), ix in d.groupby(['Database', 'PtID']).indices.items(): parts.setdefault((db, str(p)), []).append((np.round(t[ix] / 300).astype(np.int64), d.GlucoseCGM.to_numpy(np.float32)[ix]))
    os.makedirs(os.path.join(work, 'five'), exist_ok=True); by = {}
    for (db, p), L in sorted(parts.items()):  # same order and same exclusions as transport.prep
        t, g = np.concatenate([x[0] for x in L]), np.concatenate([x[1] for x in L]); r = T.slots(t, g)
        if r is None or len(T.decision_points(r[0])) < 288: continue
        ok = (g >= 39) & (g <= 401); t, g = t[ok], g[ok]; s0 = ((t + 1) // 3).min(); by.setdefault(db, []).append((r[0], t - 3 * s0, g))
    for db, L in by.items():
        G, _, st = T.join([x[0] for x in L]); assert np.array_equal(G, np.load(os.path.join(work, f'{db}.npz'))['G'], equal_nan=True), db
        F = np.full(3 * len(G), np.nan, np.float32)
        for (a, t, g), s in zip(L, st): u, f = np.unique(t, return_index=True); k = u < 3 * len(a) - 1; F[u[k] + 3 * s] = g[f][k]
        np.savez_compressed(os.path.join(work, 'five', f'{db}.npz'), F=F); print(db, len(L), 'patients, 5-min bins filled:', round(float((~np.isnan(F)).sum() / (~np.isnan(G)).sum() / 3), 2), flush=True)


def seq(G, F, i):
    """4 h of 5-min bins up to the check; the last one is the slot value every other method sees. Missing: last value carried forward, flagged."""
    X = F[3 * i[:, None] + np.arange(-BACK, 1)].copy(); X[:, -1] = G[i]; m = np.isnan(X)
    ix = np.where(m, 0, np.arange(BACK + 1)); np.maximum.accumulate(ix, 1, out=ix); X = np.take_along_axis(X, ix, 1); X = np.where(np.isnan(X), G[i][:, None], X)
    return np.stack([(X - 140) / 50, m], 2).astype(np.float32)


def four(G, F, i):
    """Two-number features plus the changes over the last 5 and 10 min, from the same bins the larger network sees."""
    x = seq(G, F, i)[:, -4:, 0] * 50 + 140; g = x[:, 3]; return np.c_[T.two(np.c_[g, G[i - 1]]), (g - x[:, 2]) / 10, (g - x[:, 1]) / 10, g * (g - x[:, 2]) / 1000]


def net():
    import torch.nn as nn

    class M(nn.Module):
        def __init__(s): super().__init__(); s.r = nn.GRU(2, 128, 2, batch_first=True); s.o = nn.Linear(128, 1)
        def forward(s, x): return s.o(s.r(x)[0][:, -1])[:, 0]
    return M()


def data(work):
    C = {k: c for k, c in T.load(work).items() if k != 'ShanghaiT2D'}; F = {k: np.load(os.path.join(work, 'five', f'{k}.npz'))['F'] for k in C}; rng = np.random.default_rng(1); D = {}
    for n, (k, c) in enumerate(C.items()): j = T.sample(c, rng, 2000); D[k] = (seq(c['G'], F[k], c['i'][j]), c['y'][j].astype(np.float32), c['P'][c['i'][j]] + 10000 * n)
    return C, F, D


def train(D, leave=None):
    """One network on every cohort but `leave`; one seed, stopped early on 10% of training patients."""
    import torch, torch.nn as nn
    torch.manual_seed(1); X, y, g = (np.concatenate([D[q][z] for q in D if q != leave]) for z in range(3)); u = np.unique(g); val = np.isin(g, np.random.default_rng(1).choice(u, len(u) // 10, replace=False))
    A, b, Av, bv = (torch.tensor(v, device='cuda') for v in (X[~val], y[~val], X[val], y[val])); m = net().cuda(); opt = torch.optim.Adam(m.parameters(), 1e-3); L = nn.BCEWithLogitsLoss(); best, keep, bad = 9, None, 0
    for ep in range(20):
        for ix in torch.randperm(len(A), device='cuda').split(4096): opt.zero_grad(); L(m(A[ix]), b[ix]).backward(); opt.step()
        with torch.no_grad(): v = L(torch.cat([m(x) for x in Av.split(8192)]), bv).item()
        if v < best - 1e-5: best, bad, keep = v, 0, {a: t.clone() for a, t in m.state_dict().items()}
        else: bad += 1
        if bad == 3: break
    m.load_state_dict(keep); return m, dict(points=len(b), patients=len(u), epochs=ep + 1, valLoss=round(best, 5))


def predict(m, G, F, i):
    import torch
    dev = next(m.parameters()).device
    with torch.no_grad(): return np.concatenate([torch.sigmoid(m(torch.tensor(seq(G, F, q), device=dev))).cpu().numpy() for q in np.array_split(i, len(i) // 8192 + 1)])


def fit(work):
    C, F, D = data(work)
    for k in POOL: m, info = train(D, k); np.savez_compressed(os.path.join(work, 'five', f'pred_{k}.npz'), big=predict(m, C[k]['G'], F[k], C[k]['i'])); print(k, info, flush=True)


def freeze(work, out):
    """Larger network from all 13 type 1 cohorts, for test 3 of docs/CONFIRMATION_PLAN.md. Same recipe as `fit`; never refitted."""
    import torch, hashlib
    assert not os.path.exists(out), out + ' exists: frozen models are not refitted'
    C, F, D = data(work); m, info = train(D); np.savez_compressed(out, **{a: v.cpu().numpy() for a, v in m.state_dict().items()})
    m2 = net().cuda(); m2.load_state_dict({a: torch.tensor(v) for a, v in np.load(out).items()}); c = C['CITY']; i = c['i'][:20000]; a, b = predict(m, c['G'], F['CITY'], i), predict(m2, c['G'], F['CITY'], i); assert np.array_equal(a, b)
    print(json.dumps(dict(info, cohorts=len(D), sha256=hashlib.sha256(open(out, 'rb').read()).hexdigest(), meanRiskCITY=float(a.mean()), lowRateCITY=float(c['y'][:20000].mean()))), flush=True)


def pool(L):
    r = T.reml([x[0] for x in L], [max(x[1:].var(), 1e-8) for x in L]); return dict(est=float(r['est']), ci=[float(v) for v in r['ci']], pi=[float(v) for v in r['pi']])


def one(v): return dict(est=float(v[0]), ci=[float(q) for q in np.percentile(v[1:], [2.5, 97.5])])


def score(work, out):
    from sklearn.linear_model import LogisticRegression
    C = T.load(work); rng = np.random.default_rng(1); S = {}; R = {}; F5 = {k: np.load(os.path.join(work, 'five', f'{k}.npz'))['F'] for k in C if k != 'ShanghaiT2D'}; Q = {}
    for k, c in C.items():
        if k != 'ShanghaiT2D': j = T.sample(c, rng); S[k] = (T.features(c['G'], c['i'][j]), c['y'][j]); Q[k] = four(c['G'], F5[k], c['i'][j])
    lr = lambda tr: LogisticRegression(C=1e3, max_iter=5000).fit(T.two(np.concatenate([S[q][0] for q in tr])), np.concatenate([S[q][1] for q in tr]))
    away = [q for q in S if q not in JAEB]; split = {k: lr(away if k in JAEB else JAEB) for k in POOL}
    for k in POOL:
        c = C[k]; X = T.features(c['G'], c['i']); P, nP, p = c['P'], c['nP'], c['P'][c['i']]; W = np.vstack([np.ones(nP), T.boot(nP)]); N, E = W @ np.bincount(p, minlength=nP), W @ np.bincount(P[c['ev']], minlength=nP)
        s15 = 2 * X[:, 0] - X[:, 1]; line = (X[:, 0] + X[:, 1] + X[:, 2]) / 3 + (X[:, 0] - X[:, 2]) / 2; pred = np.load(os.path.join(work, f'pred_{k}.npz'))
        V = dict(two=lr([q for q in S if q != k]).predict_proba(T.two(X))[:, 1], logistic=pred['logistic'], gru=pred['gru'], rule=-s15, big=np.load(os.path.join(work, 'five', f'pred_{k}.npz'))['big'], split=split[k].predict_proba(T.two(X))[:, 1])
        tr = [q for q in S if q != k]; V['four'] = LogisticRegression(C=1e3, max_iter=5000).fit(np.concatenate([Q[q] for q in tr]), np.concatenate([S[q][1] for q in tr])).predict_proba(four(c['G'], F5[k], c['i']))[:, 1]
        cur = {}
        for a, s in V.items(): K, F = T.curve(c, s, np.unique(np.quantile(s, 1 - np.geomspace(.0005, .5, 90)))[::-1]); cur[a] = (W @ K, W @ F)
        ref = {**{f'alarm{q}': X[:, 0] < q for q in (75, 80, 85, 90, 100)}, 'line15': line + (X[:, 0] - X[:, 2]) / 2 < 70, 'line30': line + (X[:, 0] - X[:, 2]) < 70}; r = R[k] = {}; al = np.zeros(len(c['G']), bool)
        for q, m in ref.items():
            al[:] = False; al[c['i']] = m; kk, ff, _ = T.judge(al, c['ev'], c['low'], P, nP); tgt = (W @ ff) / N * T.DAY; r[q] = dict(caught=(W @ kk) / E, burden=tgt)
            for a in V: r[q][a] = np.array([T.at_burden(cur[a][0][b], cur[a][1][b], E[b], N[b], tgt[b]) for b in range(len(W))])
        o = W @ np.bincount(p, c['y'], nP); r['oe'] = {a: o / (W @ np.bincount(p, V[a], nP)) for a in ('two', 'split', 'big', 'four')}; print(k, flush=True)
    gain = lambda a, q, ks: pool([R[k][q][a] - R[k][q]['caught'] for k in ks]); lo = lambda a, ks: {z: ([float(np.exp(x)) for x in v] if isinstance(v, list) else float(np.exp(v))) for z, v in pool([np.log(R[k]['oe'][a]) for k in ks]).items()}
    J = dict(status='exploratory, chosen after the main results', comparator={q: dict(caught=pool([R[k][q]['caught'] for k in POOL]), burden=pool([R[k][q]['burden'] for k in POOL]), **{a: gain(a, q, POOL) for a in ('two', 'logistic', 'gru', 'rule')}) for q in R['CITY'] if q != 'oe'})
    J['blinded'] = {a: dict(SHD=one(R['SHD']['alarm80'][a] - R['SHD']['alarm80']['caught']), others=gain(a, 'alarm80', [k for k in POOL if k != 'SHD'])) for a in ('two', 'logistic', 'gru', 'rule')}
    J['larger'] = dict(gain=gain('big', 'alarm80', POOL), minusTwo=pool([R[k]['alarm80']['big'] - R[k]['alarm80']['two'] for k in POOL]), minusRule=pool([R[k]['alarm80']['big'] - R[k]['alarm80']['rule'] for k in POOL]), minusGru=pool([R[k]['alarm80']['big'] - R[k]['alarm80']['gru'] for k in POOL]), oe=lo('big', POOL), byCohort={k: float((R[k]['alarm80']['big'] - R[k]['alarm80']['two'])[0]) for k in POOL})
    d = lambda a, b: pool([R[k]['alarm80'][a] - R[k]['alarm80'][b] for k in POOL]); J['fourReadings'] = dict(gain=gain('four', 'alarm80', POOL), minusTwo=d('four', 'two'), largerMinusFour=d('big', 'four'), oe=lo('four', POOL), byCohort={k: float((R[k]['alarm80']['four'] - R[k]['alarm80']['two'])[0]) for k in POOL})
    J['noSharedPeople'] = dict(trainPeople=dict(outside=sum(C[q]['nP'] for q in away), jaeb=sum(C[q]['nP'] for q in JAEB)), testJaeb=dict(gain=gain('split', 'alarm80', JAEB), usual=gain('two', 'alarm80', JAEB), oe=lo('split', JAEB), oeUsual=lo('two', JAEB)), testOutside={k: dict(gain=one(R[k]['alarm80']['split'] - R[k]['alarm80']['caught']), oe=one(R[k]['oe']['split'])) for k in ABROAD})
    n = {k: len(C[k]['ev']) for k in ABROAD}; mix = lambda a: one(sum(n[k] * (R[k]['alarm80'][a] - R[k]['alarm80']['caught']) for k in ABROAD) / sum(n.values()))
    J['abroad'] = dict(people=sum(C[k]['nP'] for k in ABROAD), lows=sum(n.values()), together={a: mix(a) for a in ('two', 'logistic', 'gru', 'rule')}, byCohort={k: dict(people=C[k]['nP'], lows=n[k], two=one(R[k]['alarm80']['two'] - R[k]['alarm80']['caught']), logistic=one(R[k]['alarm80']['logistic'] - R[k]['alarm80']['caught']), oe=one(R[k]['oe']['two'])) for k in ABROAD})
    json.dump(J, open(out, 'w'), indent=1); print(json.dumps(J))


if __name__ == '__main__': a = sys.argv[1:]; {'prep': prep, 'fit': fit, 'score': score, 'freeze': freeze}[a[0]](*a[1:])
