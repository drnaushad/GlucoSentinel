#!/usr/bin/env python3
"""Do low-glucose warnings transport to a new cohort, and what repairs them? Follows docs/ANALYSIS_PLAN.md (hash-locked).

  python3 -P scripts/transport.py selftest
  python3 -I scripts/transport.py prep  <raw5.zip> <dir with DiaData csvs> <shanghai csv dir> <work dir>
  python3 -P scripts/transport.py fit   <work dir>            leave-one-cohort-out predictions
  python3 -P scripts/transport.py score <work dir> <out.json>  aggregate results only
  python3 -P scripts/transport.py explore <work dir> <out.json>  follow-up checks chosen after the planned results were seen
  python3 -P scripts/transport.py freeze <work dir> <models.json>  final models for the confirmation study and the app
Only prep reads downloaded files, so it runs isolated (-I). Needs numpy, pandas, scipy, scikit-learn, torch.
"""
import sys, os, json, glob, hashlib, zipfile, warnings
import numpy as np
from scipy import stats
warnings.filterwarnings('ignore')
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
H, LOW, DAY, ML, RULES = 8, 70, 96, ['logistic', 'boosting', 'gru'], ['threshold', 'slope']  # H earlier slots; 96 slots = 24 h
sig = lambda z: 1 / (1 + np.exp(-np.clip(z, -30, 30)))
lgt = lambda p: np.log(np.clip(p, 1e-6, 1 - 1e-6) / (1 - np.clip(p, 1e-6, 1 - 1e-6)))


# ---------- slots, decision points, events ----------
def slots(t5, g, days=42):
    """5-min bin numbers + glucose -> (first slot, dense 15-min array, day index per slot). Centre bin, else earlier, else later."""
    ok = (g >= 39) & (g <= 401); t5, g = t5[ok].astype(np.int64), g[ok].astype(np.float32)
    if not len(t5): return None
    s, pos = (t5 + 1) // 3, (t5 + 1) % 3
    o = np.lexsort((np.choose(pos, [1, 0, 2]), s)); s, g = s[o], g[o]
    f = np.r_[True, s[1:] != s[:-1]]; s, g = s[f], g[f]
    d = s // DAY; u = np.unique(d)[:days]; k = d <= u[-1]; s, g, d = s[k], g[k], d[k]
    a = np.full(s[-1] - s[0] + 1, np.nan, np.float32); a[s - s[0]] = g
    di = np.full(len(a), -1, np.int16); di[s - s[0]] = np.searchsorted(u, d)
    return a, di


def window28(t5, g):
    """First 28 consecutive calendar days with >=70% of slots in each 14-day half -> (absolute slots, glucose, slot where the second half starts), or None."""
    r = slots(t5, g, 10 ** 6)
    if r is None: return None
    a = r[0]; s0 = ((t5[(g >= 39) & (g <= 401)].astype(np.int64) + 1) // 3).min(); lead = s0 % DAY; a = np.r_[np.full(lead, np.nan, np.float32), a]; a = np.r_[a, np.full(-len(a) % DAY, np.nan, np.float32)]
    n = (~np.isnan(a)).reshape(-1, DAY).sum(1); c = np.r_[0, np.cumsum(n)]; k = np.arange(len(n) - 27)
    if not len(k): return None
    ok = np.flatnonzero((c[k + 14] - c[k] >= .7 * 14 * DAY) & (c[k + 28] - c[k + 14] >= .7 * 14 * DAY))
    if not len(ok): return None
    j = np.arange(ok[0] * DAY, (ok[0] + 28) * DAY); j = j[~np.isnan(a[j])]; return j + s0 - lead, a[j], (ok[0] + 14) * DAY + s0 - lead


def decision_points(a):
    ok = ~np.isnan(a); c = np.r_[0, np.cumsum(ok)]; i = np.arange(len(a))
    full = np.zeros(len(a), bool); j = i[(i >= H) & (i + 2 < len(a))]
    full[j] = (c[j + 3] - c[j - H]) == H + 3
    return np.flatnonzero(full & (np.nan_to_num(a) >= LOW))


def join(arrs, gap=16):
    """Patients end to end on one axis, separated by missing slots so nothing can cross between them."""
    n = sum(len(a) for a in arrs) + gap * (len(arrs) + 1); G = np.full(n, np.nan, np.float32); P = np.full(n, -1, np.int32); at = gap; st = []
    for k, a in enumerate(arrs): G[at:at + len(a)] = a; P[at:at + len(a)] = k; st.append(at); at += len(a) + gap
    return G, P, np.array(st)


def events(G, isdp):
    low = np.nan_to_num(G, nan=999) < LOW; i = np.arange(5, len(G) - 1)
    return i[low[i] & low[i + 1] & ~low[i - 1] & isdp[i - 1] & isdp[i - 2]]


def judge(alert, ev, low, P, nP):
    """alert: bool per slot. -> per patient: events caught, false episodes, lead time (min) of each caught event."""
    caught = np.zeros(len(ev), bool); lead = np.zeros(len(ev))
    for k in (1, 2, 3, 4): h = alert[ev - k]; caught |= h; lead[h] = 15 * k
    a = np.flatnonzero(alert)
    if not len(a): return np.bincount(P[ev][caught], minlength=nP), np.zeros(nP), lead[caught]
    new = np.r_[True, np.diff(a) > 2]; s = a[new]; e = a[np.r_[new[1:], True]]
    cl = np.r_[0, np.cumsum(low)]; false = cl[np.minimum(e + 5, len(low))] - cl[s + 1] == 0
    return np.bincount(P[ev][caught], minlength=nP), np.bincount(P[s][false], minlength=nP), lead[caught]


def features(G, i):
    L = np.stack([G[i - k] for k in range(H + 1)], 1)
    return np.c_[L, np.log(L[:, 0]), L.min(1), np.abs(L[:, 0] - L[:, 1])].astype(np.float32)


rule_scores = lambda X: {'threshold': -X[:, 0], 'slope': -((X[:, 0] + X[:, 1] + X[:, 2]) / 3 + 3 * (X[:, 0] - X[:, 2]) / 2)}  # least squares, 3 slots, +2 slots
STANDARD = {'threshold': -80 + 1e-3, 'slope': -70 + 1e-3}


# ---------- statistics ----------
def reml(y, v):
    """Random effects: REML tau2, Hartung-Knapp CI, 95% prediction interval (t, k-2)."""
    y, v = np.asarray(y, float), np.asarray(v, float); k = len(y); t2 = max(0, y.var(ddof=1) - v.mean())
    for _ in range(500):
        w = 1 / (v + t2); m = (w * y).sum() / w.sum()
        n = max(0, (w ** 2 * ((y - m) ** 2 - v)).sum() / (w ** 2).sum() + 1 / w.sum())
        if abs(n - t2) < 1e-12: break
        t2 = n
    w = 1 / (v + t2); m = (w * y).sum() / w.sum(); se = np.sqrt((w * (y - m) ** 2).sum() / (k - 1) / w.sum())
    c, p = stats.t.ppf(.975, k - 1) * se, stats.t.ppf(.975, k - 2) * np.sqrt(t2 + se ** 2)
    return dict(k=k, est=m, ci=[m - c, m + c], pi=[m - p, m + p], tau2=t2)


def recal(lp, y, w=None, slope=True):
    """Logistic recalibration y ~ a + b*lp (Newton, tiny ridge toward a=0, b=1)."""
    a, b = 0., 1.; w = np.ones(len(lp)) if w is None else w
    for _ in range(50):
        p = sig(a + b * lp); r, q = w * (y - p), w * p * (1 - p)
        ga, gb = r.sum() - 1e-3 * a, (r * lp).sum() - 1e-3 * (b - 1); haa, hab, hbb = q.sum() + 1e-3, (q * lp).sum(), (q * lp * lp).sum() + 1e-3
        if slope: D = haa * hbb - hab ** 2; da, db = (hbb * ga - hab * gb) / D, (haa * gb - hab * ga) / D
        else: da, db = ga / haa, 0.
        a += np.clip(da, -2, 2); b += np.clip(db, -1, 1)
        if abs(da) + abs(db) < 1e-8: break
    return a, b


def boot(nP, B=500, seed=1): return np.random.default_rng(seed).multinomial(nP, np.ones(nP) / nP, B)


# ---------- steps ----------
def prep(raw, meta, shang, work):
    import pandas as pd
    os.makedirs(work, exist_ok=True); z = zipfile.ZipFile(raw); names = [n for n in z.namelist() if n.endswith('.csv') and '__MACOSX' not in n]
    main = [n for n in names if 'main' in n.lower() or 'mdb' in n.lower()]; assert len(main) == 1, names
    parts = {}
    for d in pd.read_csv(z.open(main[0]), usecols=['ts', 'PtID', 'GlucoseCGM', 'Database'], chunksize=4_000_000):
        d['GlucoseCGM'] = pd.to_numeric(d.GlucoseCGM, errors='coerce'); d = d.dropna(subset=['GlucoseCGM', 'ts'])
        t = pd.to_datetime(d.ts, format='mixed').to_numpy('datetime64[s]').astype(np.int64)
        for (db, p), ix in d.groupby(['Database', 'PtID']).indices.items(): parts.setdefault((db, str(p)), []).append((np.round(t[ix] / 300).astype(np.int64), d.GlucoseCGM.to_numpy(np.float32)[ix]))
        print('rows', len(d), 'patients so far', len(parts), flush=True)
    for f in sorted(glob.glob(os.path.join(shang, '2*.csv'))):  # type 2 patients have IDs 2xxx; repeat records of one patient are joined
        d = pd.read_csv(f); p = os.path.basename(f).split('_')[0]
        parts.setdefault(('ShanghaiT2D', p), []).append((np.round(pd.to_datetime(d.time).to_numpy('datetime64[s]').astype(np.int64) / 300).astype(np.int64), d.glucose.to_numpy(np.float32)))
    dem = pd.read_csv(os.path.join(meta, 'Demographics.csv'), low_memory=False).set_index('PtID'); out = {}; flow = {}; coh = {}; os.makedirs(os.path.join(work, 'csv28'), exist_ok=True)
    for (db, p), L in sorted(parts.items()):
        w = window28(np.concatenate([x[0] for x in L]), np.concatenate([x[1] for x in L])) if db != 'ShanghaiT2D' else None
        if w is not None:
            f = f'{db}-{len(coh):04d}'; iso = lambda x: np.datetime_as_string((np.asarray(x) * 900).astype('datetime64[s]')); coh[f] = dict(patient=f, cohort=db, mid=str(iso(w[2]))); open(os.path.join(work, 'csv28', f + '.csv'), 'w').write('time,glucose\n' + ''.join(f'{t},{int(v)}\n' for t, v in zip(iso(w[0]), w[1])))
        r = slots(np.concatenate([x[0] for x in L]), np.concatenate([x[1] for x in L])); fl = flow.setdefault(db, dict(patients=0, kept=0)); fl['patients'] += 1
        if r is None or len(decision_points(r[0])) < 288: continue
        fl['kept'] += 1; q = dem.loc[p] if p in dem.index else None; get = lambda c: None if q is None or pd.isna(q[c]) else q[c]
        out.setdefault(db, []).append((p, r, dict(age=None if get('AgeAtEnrollment') is None else float(str(get('AgeAtEnrollment')).split('-')[0]), sex=get('Sex'), race=get('Race'), eth=get('Ethnicity'))))
    json.dump(coh, open(os.path.join(work, 'csv28', 'cohort.json'), 'w'))
    for db, L in out.items():
        G, P, st = join([x[1][0] for x in L]); D = np.full(len(G), -1, np.int16)
        for s, x in zip(st, L): D[s:s + len(x[1][1])] = x[1][1]
        np.savez_compressed(os.path.join(work, f'{db}.npz'), G=G, P=P, D=D, info=json.dumps([x[2] for x in L]))
    json.dump(flow, open(os.path.join(work, 'flow.json'), 'w'), indent=1); print(json.dumps(flow, indent=1))


def load(work):
    C = {}
    for f in sorted(glob.glob(os.path.join(work, '*.npz'))):
        if os.path.basename(f).startswith('pred_'): continue
        z = np.load(f); G, P = z['G'], z['P']; i = decision_points(G); low = np.nan_to_num(G, nan=999) < LOW; isdp = np.zeros(len(G), bool); isdp[i] = True
        C[os.path.basename(f)[:-4]] = dict(G=G, P=P, D=z['D'], i=i, low=low, ev=events(G, isdp), y=(low[i + 1] | low[i + 2]), info=json.loads(str(z['info'])), nP=int(P.max()) + 1)
    return C


def sample(c, rng, n=300):
    p = c['P'][c['i']]; o = np.lexsort((rng.random(len(p)), p)); q = p[o]; first = np.r_[True, q[1:] != q[:-1]]; st = np.flatnonzero(first)
    rank = np.arange(len(q)) - np.repeat(st, np.diff(np.r_[st, len(q)])); return np.sort(o[rank < n])


def gru(X, y, g, seed=1):
    import torch, torch.nn as nn
    torch.manual_seed(seed); torch.backends.cudnn.deterministic = True; dev = 'cuda' if torch.cuda.is_available() else 'cpu'
    seq = lambda X: torch.tensor((X[:, H::-1].copy() - 140) / 50, dtype=torch.float32, device=dev)[..., None]

    class M(nn.Module):
        def __init__(s): super().__init__(); s.r = nn.GRU(1, 64, batch_first=True); s.o = nn.Linear(64, 1)
        def forward(s, x): return s.o(s.r(x)[0][:, -1])[:, 0]
    m = M().to(dev); opt = torch.optim.Adam(m.parameters(), 1e-3); L = nn.BCEWithLogitsLoss(); u = np.unique(g); rng = np.random.default_rng(seed)
    val = np.isin(g, rng.choice(u, max(1, len(u) // 10), replace=False)); A, b = seq(X[~val]), torch.tensor(y[~val], dtype=torch.float32, device=dev); Av, bv = seq(X[val]), torch.tensor(y[val], dtype=torch.float32, device=dev)
    best, keep, bad = 9, None, 0; tg = torch.Generator().manual_seed(seed)
    for _ in range(15):
        for ix in torch.randperm(len(A), generator=tg).split(2048): ix = ix.to(dev); opt.zero_grad(); L(m(A[ix]), b[ix]).backward(); opt.step()
        with torch.no_grad(): v = L(m(Av), bv).item()
        if v < best - 1e-5: best, bad, keep = v, 0, {k: t.clone() for k, t in m.state_dict().items()}
        else: bad += 1
        if bad == 3: break
    m.load_state_dict(keep)

    def pred(X):
        with torch.no_grad(): return np.concatenate([torch.sigmoid(m(x)).cpu().numpy() for x in seq(X).split(200000)])
    pred.state = m.state_dict(); return pred


def fit(work):
    from sklearn.linear_model import LogisticRegression
    from sklearn.ensemble import HistGradientBoostingClassifier
    C = load(work); rng = np.random.default_rng(1); T = {}
    for k, c in C.items():
        if k != 'ShanghaiT2D': j = sample(c, rng); T[k] = (features(c['G'], c['i'][j]), c['y'][j], c['P'][c['i'][j]])
    coefs = {}
    for k, c in C.items():
        # Shanghai T1D and T2D come from one hospital study: neither is trained on for the other
        tr = [q for q in T if q != k and not (k == 'ShanghaiT2D' and q == 'ShanghaiT1D')]
        X = np.concatenate([T[q][0] for q in tr]); y = np.concatenate([T[q][1] for q in tr]); g = np.concatenate([T[q][2] + 10000 * n for n, q in enumerate(tr)])
        mu, sd = X.mean(0), X.std(0); lr = LogisticRegression(C=1, max_iter=2000).fit((X - mu) / sd, y)
        hb = HistGradientBoostingClassifier(max_iter=200, max_leaf_nodes=31, learning_rate=.1, min_samples_leaf=200, l2_regularization=1, early_stopping=False, random_state=1).fit(X, y)
        Xt = features(c['G'], c['i'])
        np.savez_compressed(os.path.join(work, f'pred_{k}.npz'), logistic=lr.predict_proba((Xt - mu) / sd)[:, 1].astype(np.float32), boosting=hb.predict_proba(Xt)[:, 1].astype(np.float32), gru=gru(X, y, g)(Xt).astype(np.float32))
        coefs[k] = dict(train=len(y), prevalence=float(y.mean())); print(k, 'trained on', len(y), 'from', len(tr), 'cohorts; tested on', len(Xt), flush=True)
    json.dump(coefs, open(os.path.join(work, 'fit.json'), 'w'))


def curve(c, s, grid):
    """Per patient x cut-off: events caught, false episodes."""
    K, F = [], []; a = np.zeros(len(c['G']), bool)
    for t in grid: a[c['i']] = s >= t; k, f, _ = judge(a, c['ev'], c['low'], c['P'], c['nP']); K.append(k); F.append(f)
    return np.array(K).T, np.array(F).T


def at_burden(Kb, Fb, E, N, target):
    """Share of events caught at a given false-alert burden, by interpolation along the curve."""
    f = Fb / N * DAY; o = np.argsort(f, kind='stable'); return np.interp(target, f[o], (Kb / E)[o])


def score_cohort(c, pred, B=500):
    i, P, nP = c['i'], c['P'], c['nP']; p, y = P[i], c['y'].astype(float); X = features(c['G'], i); S = {**rule_scores(X), **{m: pred[m] for m in ML}}
    N = np.bincount(p, minlength=nP); Y = np.bincount(p, y, nP); E = np.bincount(P[c['ev']], minlength=nP); W = np.vstack([np.ones(nP), boot(nP, B)]); w = lambda v: W @ v
    ci = lambda v: [float(np.nanpercentile(v[1:], 2.5)), float(np.nanpercentile(v[1:], 97.5))]; est = lambda v: dict(est=float(v[0]), se=float(np.nanstd(v[1:])), ci=ci(v))
    r = dict(patients=nP, points=int(len(i)), days=float(len(i) / DAY), events=int(E.sum()), lowRate=float(y.mean()), tbr=float(c['low'].sum() / (~np.isnan(c['G'])).sum()), arms={}, _raw={})
    curves = {}
    for m, s in S.items():
        grid = -np.arange(71, 141) + 1e-3 if m == 'threshold' else np.quantile(s, 1 - np.geomspace(.002, .5, 60)); K, F = curve(c, s, grid); curves[m] = (W @ K, W @ F)
    a = np.zeros(len(c['G']), bool); a[i] = S['threshold'] >= STANDARD['threshold']; _, f80, _ = judge(a, c['ev'], c['low'], P, nP); Eb, Nb = w(E), w(N); target = w(f80) / Nb * DAY
    r['burden80'] = est(target)
    for m, s in S.items():
        A = r['arms'].setdefault(m, {}); Kb, Fb = curves[m]
        match = np.array([at_burden(Kb[b], Fb[b], Eb[b], Nb[b], target[b]) for b in range(B + 1)]); r['_raw'][m] = match; A['caughtMatched'] = est(match)
        A['caughtAt1'] = est(np.array([at_burden(Kb[b], Fb[b], Eb[b], Nb[b], 1.) for b in range(B + 1)]))
        # AUROC from per-patient score histograms
        q = np.unique(np.quantile(s, np.linspace(0, 1, 401)[1:-1])); h = np.searchsorted(q, s, 'right'); n = len(q) + 1
        pos, neg = W @ np.bincount(p * n + h, y, nP * n).reshape(nP, n), W @ np.bincount(p * n + h, 1 - y, nP * n).reshape(nP, n)
        A['auroc'] = est(((np.cumsum(neg, 1) - neg / 2) * pos).sum(1) / (pos.sum(1) * neg.sum(1)))
        if m in RULES: use = {pt: s >= STANDARD[m] for pt in (.05, .1, .2)}; op = use[.1]
        else:
            use = {pt: s >= pt for pt in (.05, .1, .2)}; op = use[.1]; oe = w(Y) / w(np.bincount(p, s, nP)); A['oe'] = est(oe); A['oe']['logSe'] = float(np.std(np.log(oe[1:])))
            lp = lgt(s); ca, cb = recal(lp, y); u = (y - sig(ca + cb * lp)); U = np.stack([np.bincount(p, u, nP), np.bincount(p, u * lp, nP)]); v = sig(ca + cb * lp); v = v * (1 - v)
            I = np.linalg.inv(np.array([[v.sum(), (v * lp).sum()], [(v * lp).sum(), (v * lp * lp).sum()]])); A['slope'] = dict(est=float(cb), se=float(np.sqrt((I @ (U @ U.T) @ I)[1, 1])))
            A['brier'] = float(((s - y) ** 2).mean())
        A['nb'] = {}
        for pt, u in use.items():
            t, f = np.bincount(p, u * y, nP), np.bincount(p, u * (1 - y), nP); A['nb'][str(pt)] = est((w(t) - w(f) * pt / (1 - pt)) / Nb * 1000); r['_raw'][f'nb{pt}{m}'] = (w(t) - w(f) * pt / (1 - pt)) / Nb * 1000
        a[:] = False; a[i] = op; k, f, lead = judge(a, c['ev'], c['low'], P, nP)
        A['alert'] = dict(caught=est(w(k) / Eb), false24=est(w(f) / Nb * DAY), ppv=est(w(np.bincount(p, op * y, nP)) / np.maximum(w(np.bincount(p, op, nP)), 1)), lead=float(np.median(lead)) if len(lead) else None)
    r['nbAll'] = {str(pt): float(1000 * (y.mean() - (1 - y.mean()) * pt / (1 - pt))) for pt in (.05, .1, .2)}
    return r


def subgroups(C, preds):
    band = lambda a: None if a is None else '0–13' if a < 14 else '14–24' if a < 25 else '25–59' if a < 60 else '60+'
    race = lambda q: 'Hispanic' if q['eth'] == 'Hispanic or Latino' else {'White': 'White, not Hispanic', 'Black/African American': 'Black', 'Asian': 'Asian'}.get(q['race'])
    out = {}
    for name, f in dict(age=lambda q: band(q['age']), sex=lambda q: q['sex'], race=race).items():
        acc = {}
        for k, c in C.items():
            if k == 'ShanghaiT2D': continue
            lab = [f(q) for q in c['info']]; p = c['P'][c['i']]; s = preds[k]['logistic']; nP = c['nP']; a = np.zeros(len(c['G']), bool); a[c['i']] = s >= .1; kk, ff, _ = judge(a, c['ev'], c['low'], c['P'], nP)
            M = np.stack([np.bincount(p, c['y'], nP), np.bincount(p, s, nP), kk, np.bincount(c['P'][c['ev']], minlength=nP), ff, np.bincount(p, minlength=nP)], 1)
            for l in set(lab) - {None}: acc.setdefault(l, []).append(M[[x == l for x in lab]])
        for l, L in sorted(acc.items()):
            M = np.concatenate(L); n = len(M)
            if n < 20: continue
            W = np.vstack([np.ones(n), boot(n)]) @ M; z = lambda v: dict(est=float(v[0]), ci=[float(np.percentile(v[1:], 2.5)), float(np.percentile(v[1:], 97.5))])
            out[f'{name}:{l}'] = dict(patients=n, lowRate=float(W[0, 0] / W[0, 5]), oe=z(W[:, 0] / W[:, 1]), caught=z(W[:, 2] / W[:, 3]), false24=z(W[:, 4] / W[:, 5] * DAY))
    return out


def repair(c, s, draws=200, seed=1):
    p, y, d, lp, nP = c['P'][c['i']], c['y'].astype(float), c['D'][c['i']], lgt(s), c['nP']
    days = np.array([len(np.unique(d[p == k])) for k in range(nP)]) if nP < 60 else np.bincount(np.unique(p.astype(np.int64) * 100 + d) // 100, minlength=nP)
    who = np.flatnonzero(days >= 21)
    if len(who) < 60: return None
    b = np.linspace(lp.min(), lp.max() + 1e-6, 801); mid = (b[1:] + b[:-1]) / 2; h = np.clip(np.searchsorted(b, lp, 'right') - 1, 0, 799); late = d >= 14
    cnt = np.bincount(p[late].astype(np.int64) * 800 + h[late], minlength=nP * 800).reshape(nP, 800); O = np.bincount(p[late], y[late], nP)
    loc = {n: (np.bincount(p[d < n].astype(np.int64) * 800 + h[d < n], minlength=nP * 800).reshape(nP, 800), np.bincount(p[d < n].astype(np.int64) * 800 + h[d < n], y[d < n], nP * 800).reshape(nP, 800)) for n in (3, 7, 14)}
    rng = np.random.default_rng(seed); res = {}; ok = lambda v: float(np.mean((np.array(v) >= .8) & (np.array(v) <= 1.25)))
    base = O[who].sum() / (cnt[who].sum(0) * sig(mid)).sum()
    for n in (5, 10, 20, 40):
        for nd in (3, 7, 14):
            v = {'intercept': [], 'both': []}
            for _ in range(draws):
                L = rng.choice(who, n, replace=False); R = np.setdiff1d(who, L); tot, pos = loc[nd][0][L].sum(0), loc[nd][1][L].sum(0); u = tot > 0; T, Ob = cnt[R].sum(0), O[R].sum()
                for kind, sl in (('intercept', False), ('both', True)):
                    ab = recal(mid[u], pos[u] / tot[u], tot[u].astype(float), sl); v[kind].append(Ob / (T * sig(ab[0] + ab[1] * mid)).sum())
            res[f'{n}x{nd}'] = {k: dict(within=ok(x), oe=[float(q) for q in np.percentile(x, [5, 50, 95])]) for k, x in v.items()}
    return dict(patients=len(who), before=float(base), after=res)


def score(work, out):
    C = load(work); preds = {k: dict(np.load(os.path.join(work, f'pred_{k}.npz'))) for k in C}; plan = open(os.path.join(HERE, 'docs', 'ANALYSIS_PLAN.md'), 'rb').read().split(b'## Deviations')[0]
    R = {k: score_cohort(c, preds[k]) for k, c in C.items()}; inc = [k for k, r in R.items() if r['patients'] >= 10 and r['events'] >= 50 and k != 'ShanghaiT2D']; ex = np.exp
    def pool(f, back=lambda x: x):
        q = [f(R[k]) for k in inc]; r = reml([a for a, _ in q], [b ** 2 for _, b in q]); return dict(k=r['k'], est=float(back(r['est'])), ci=[float(back(x)) for x in r['ci']], pi=[float(back(x)) for x in r['pi']], tau2=float(r['tau2']))
    P = {m: dict(caughtMatched=pool(lambda r: (r['arms'][m]['caughtMatched']['est'], r['arms'][m]['caughtMatched']['se'])), caughtAt1=pool(lambda r: (r['arms'][m]['caughtAt1']['est'], r['arms'][m]['caughtAt1']['se'])),
                 false24=pool(lambda r: (r['arms'][m]['alert']['false24']['est'], r['arms'][m]['alert']['false24']['se'])), caught=pool(lambda r: (r['arms'][m]['alert']['caught']['est'], r['arms'][m]['alert']['caught']['se'])),
                 auroc=pool(lambda r: (lgt(r['arms'][m]['auroc']['est']), r['arms'][m]['auroc']['se'] / (r['arms'][m]['auroc']['est'] * (1 - r['arms'][m]['auroc']['est']))), sig)) for m in RULES + ML}
    for m in ML: P[m]['oe'] = pool(lambda r: (np.log(r['arms'][m]['oe']['est']), r['arms'][m]['oe']['logSe']), ex); P[m]['slope'] = pool(lambda r: (r['arms'][m]['slope']['est'], r['arms'][m]['slope']['se']))
    ref = max(RULES, key=lambda m: P[m]['caughtMatched']['est']); diff = {}
    for m in ML + [q for q in RULES if q != ref]:
        g = lambda r: r['_raw'][m] - r['_raw'][ref]; diff[m] = pool(lambda r: (g(r)[0], g(r)[1:].std()))
        for k in R: R[k]['arms'][m]['gain'] = float(g(R[k])[0])
    nb = {f'{m}-{q}@{pt}': pool(lambda r: ((r['_raw'][f'nb{pt}{m}'] - r['_raw'][f'nb{pt}{q}'])[0], (r['_raw'][f'nb{pt}{m}'] - r['_raw'][f'nb{pt}{q}'])[1:].std())) for m in ML for q in RULES for pt in (.05, .1, .2)}
    for r in R.values(): del r['_raw']
    rep = {k: v for k in inc if (v := repair(C[k], preds[k]['logistic']))}
    J = dict(plan=hashlib.sha256(plan).hexdigest(), data='DiaData v3 raw (doi:10.5281/zenodo.17285631, CC BY-NC 4.0); Shanghai T2DM (doi:10.6084/m9.figshare.20444397, CC BY 4.0)', flow=json.load(open(os.path.join(work, 'flow.json'))), pooledCohorts=inc,
             reference=ref, pooled=P, gain=diff, netBenefitGain=nb, repair=rep, subgroups=subgroups(C, preds), cohorts=R, leakageFlags=[f'{k}:{m}' for k, r in R.items() for m, a in r['arms'].items() if a['auroc']['est'] > .99])
    json.dump(J, open(out, 'w'), indent=1, ensure_ascii=False); print('saved', out)


# ---------- follow-up checks, chosen AFTER seeing the planned results (exploratory; to be confirmed in Stage 2) ----------
GB, CB = [70, 80, 90, 100, 110, 120, 140, 160, 180, 1e9], [-1e9, -45, -30, -15, 15, 1e9]  # card: glucose now x change over the last 15 min (3, 2, 1 mg/dL/min)
card_cell = lambda X: (np.searchsorted(GB, X[:, 0], 'right') - 1) * 5 + np.clip(np.searchsorted(CB, X[:, 0] - X[:, 1], 'right') - 1, 0, 4)
two = lambda X: np.c_[X[:, 0] / 100, np.log(X[:, 0]), (X[:, 0] - X[:, 1]) / 10, X[:, 0] * (X[:, 0] - X[:, 1]) / 1000]


def midnight(c):
    D, P = c['D'], c['P']; j = np.flatnonzero((D[1:] >= 0) & (D[:-1] >= 0) & (D[1:] != D[:-1]) & (P[1:] == P[:-1])) + 1; o = np.full(c['nP'], -1); o[P[j][::-1]] = j[::-1] % DAY; return o


def freeze(work, out):
    """Final models from all 13 type 1 cohorts, for the locked confirmation (docs/CONFIRMATION_PLAN.md) and the app."""
    from sklearn.linear_model import LogisticRegression
    import torch
    C = load(work); rng = np.random.default_rng(1); T = []
    for n, (k, c) in enumerate(q for q in C.items() if q[0] != 'ShanghaiT2D'): j = sample(c, rng); T.append((features(c['G'], c['i'][j]), c['y'][j], c['P'][c['i'][j]] + 10000 * n))
    X, y, g = (np.concatenate([t[q] for t in T]) for q in range(3)); mu, sd = X.mean(0), X.std(0); a = LogisticRegression(C=1, max_iter=2000).fit((X - mu) / sd, y); b = LogisticRegression(C=1e3, max_iter=5000).fit(two(X), y)
    pred = gru(X, y, g); f = out.replace('.json', '-gru.npz'); np.savez_compressed(f, **{k: v.cpu().numpy() for k, v in pred.state.items()})
    J = dict(trainedOn=dict(points=len(y), patients=len(np.unique(g)), cohorts=len(T)), logistic=dict(features='glucose now, -15 ... -120 min; ln(now); 2-h minimum; |last change|', intercept=float(a.intercept_[0] - (a.coef_[0] * mu / sd).sum()), coef=(a.coef_[0] / sd).tolist()),
             twoNumber=dict(features='now/100; ln(now); (now - 15 min ago)/10; now*(now - 15 min ago)/1000', intercept=float(b.intercept_[0]), coef=b.coef_[0].tolist()), rule='alert when now - (15 min ago - now) < 70', gruSha256=hashlib.sha256(open(f, 'rb').read()).hexdigest())
    json.dump(J, open(out, 'w'), indent=1); print(json.dumps(J))


def explore(work, out):
    from sklearn.linear_model import LogisticRegression
    C = load(work); T1 = [k for k in C if k != 'ShanghaiT2D']; inc = json.load(open(os.path.join(HERE, 'results', 'transport.json')))['pooledCohorts']; rng = np.random.default_rng(1); T, J = {}, dict(cohorts={}, pooled={})
    for k in T1: c = C[k]; j = sample(c, rng); T[k] = (features(c['G'], c['i'][j]), c['y'][j])
    for k, c in C.items():
        tr = [q for q in T1 if q != k and not (k == 'ShanghaiT2D' and q == 'ShanghaiT1D')]; X = np.concatenate([T[q][0] for q in tr]); y = np.concatenate([T[q][1] for q in tr]); Xt = features(c['G'], c['i'])
        n, m = np.bincount(card_cell(X), minlength=45), np.bincount(card_cell(X), y, 45); pred = dict(np.load(os.path.join(work, f'pred_{k}.npz')))
        S = dict(threshold=-Xt[:, 0], logistic=pred['logistic'], gru=pred['gru'], twoNumber=LogisticRegression(C=1e3, max_iter=5000).fit(two(X), y).predict_proba(two(Xt))[:, 1], card=((m + .5) / (n + 1))[card_cell(Xt)], project15=-(2 * Xt[:, 0] - Xt[:, 1]))
        G, P, nP, i, low, ev, Y = c['G'], c['P'], c['nP'], c['i'], c['low'], c['ev'], c['y'].astype(float); W = np.vstack([np.ones(nP), boot(nP)]); p = P[i]; N = np.bincount(p, minlength=nP); w = lambda v: W @ v
        deep = np.array([np.nanmin(G[e:e + 1 + np.argmax(~low[e:e + 97])]) < 54 for e in ev]); mn = midnight(c); hour = ((ev - mn[P[ev]]) % DAY) / 4; night = (hour < 6) & (mn[P[ev]] >= 0)
        al = np.zeros(len(G), bool); al[i] = S['threshold'] >= STANDARD['threshold']; _, f80, _ = judge(al, ev, low, P, nP); target = f80.sum() / N.sum() * DAY; r = J['cohorts'][k] = dict(patients=nP, arms={})
        allruns = low[1:-1] & ~low[:-2] & low[2:] & ~np.isnan(G[:-2]); r['evaluable'] = float(len(ev) / allruns.sum()); r['level2'] = int(deep.sum()); r['night'] = int(night.sum())
        F = {}  # fixed rules, no matching: alarm at 80 now, and at 'now minus the last 15-min fall' below 70 or 75
        for a, m_ in (('alarm80', Xt[:, 0] < 80), ('fall70', 2 * Xt[:, 0] - Xt[:, 1] < 70), ('fall75', 2 * Xt[:, 0] - Xt[:, 1] < 75)):
            al[:] = False; al[i] = m_; kk, f, _ = judge(al, ev, low, P, nP); F[a] = (w(kk) / w(np.bincount(P[ev], minlength=nP)), w(f) / w(N) * DAY)
        r['fixed'] = {a: dict(caught=float(v[0][0]), false24=float(v[1][0])) for a, v in F.items()}; r['_F'] = F
        for a, s in S.items():
            lo, hi = np.quantile(s, [.5, .9999]); cut = STANDARD['threshold'] if a == 'threshold' else None
            if cut is None:  # smallest cut-off whose false alerts do not exceed those of the 80 mg/dL alarm
                cand = np.unique(s[s >= lo]) if a == 'card' else np.quantile(s, 1 - np.geomspace(.002, .4, 120)); best = None
                for t in np.sort(cand):
                    al[:] = False; al[i] = s >= t; kk, f, _ = judge(al, ev, low, P, nP)
                    if f.sum() / N.sum() * DAY <= target: best = t; break
                cut = best
            al[:] = False; al[i] = s >= cut; h30 = np.any([al[ev - q] for q in (2, 3, 4)], 0); h15 = h30 | al[ev - 1]; A = r['arms'][a] = dict(false24=float(judge(al, ev, low, P, nP)[1].sum() / N.sum() * DAY)); A['_'] = {}
            for name, hit, sel in (('all', h15, np.ones(len(ev), bool)), ('notice30', h30, np.ones(len(ev), bool)), ('below54', h15, deep), ('night', h15, night)):
                E = np.bincount(P[ev][sel], minlength=nP); K = np.bincount(P[ev][sel & hit], minlength=nP); v = w(K) / np.maximum(w(E), 1); A['_'][name] = v; A[name] = float(v[0])
            if a in ('twoNumber', 'card'):
                oe = w(np.bincount(p, Y, nP)) / w(np.bincount(p, s, nP)); A['oe'] = float(oe[0]); A['_']['logoe'] = np.log(oe); q = np.argsort(s); u, inv = np.unique(s, return_inverse=True); pos, neg = np.bincount(inv, Y), np.bincount(inv, 1 - Y); A['auroc'] = float(((np.cumsum(neg) - neg / 2) * pos).sum() / pos.sum() / neg.sum())
        wk = c['D'][i] // 7; r['oeByWeek'] = [float(Y[wk == q].sum() / S['logistic'][wk == q].sum()) if (wk == q).sum() > 2000 else None for q in range(6)]
    for a in ('logistic', 'gru', 'twoNumber', 'project15', 'card'):
        J['pooled'][a] = {}
        for name in ('all', 'notice30', 'below54', 'night'):
            d = [J['cohorts'][k]['arms'][a]['_'][name] - J['cohorts'][k]['arms']['threshold']['_'][name] for k in inc]; r = reml([x[0] for x in d], [max(x[1:].var(), 1e-8) for x in d]); l = reml([J['cohorts'][k]['arms'][a][name] for k in inc], [max(J['cohorts'][k]['arms'][a]['_'][name][1:].var(), 1e-8) for k in inc]); t = reml([J['cohorts'][k]['arms']['threshold'][name] for k in inc], [max(J['cohorts'][k]['arms']['threshold']['_'][name][1:].var(), 1e-8) for k in inc])
            J['pooled'][a][name] = dict(alarm80=float(t['est']), caught=float(l['est']), gain=float(r['est']), ci=[float(x) for x in r['ci']], pi=[float(x) for x in r['pi']])
        if a in ('twoNumber', 'card'): r = reml([J['cohorts'][k]['arms'][a]['_']['logoe'][0] for k in inc], [J['cohorts'][k]['arms'][a]['_']['logoe'][1:].var() for k in inc]); J['pooled'][a]['oe'] = dict(est=float(np.exp(r['est'])), ci=[float(np.exp(x)) for x in r['ci']], pi=[float(np.exp(x)) for x in r['pi']])
    mt = lambda d: (lambda r: dict(est=float(r['est']), ci=[float(x) for x in r['ci']], pi=[float(x) for x in r['pi']]))(reml([x[0] for x in d], [max(x[1:].var(), 1e-8) for x in d])); Q = J['cohorts']
    J['gruMinus'] = {a: mt([Q[k]['arms']['gru']['_']['all'] - Q[k]['arms'][a]['_']['all'] for k in inc]) for a in ('project15', 'twoNumber', 'logistic')}
    J['fixed'] = {a: dict(caught=mt([Q[k]['_F'][a][0] for k in inc]), false24=mt([Q[k]['_F'][a][1] for k in inc]), **({} if a == 'alarm80' else dict(caughtGain=mt([Q[k]['_F'][a][0] - Q[k]['_F']['alarm80'][0] for k in inc]), falseChange=mt([Q[k]['_F'][a][1] - Q[k]['_F']['alarm80'][1] for k in inc])))) for a in ('alarm80', 'fall70', 'fall75')}
    for r in Q.values():
        del r['_F']
        for A in r['arms'].values(): del A['_']
    # the card itself: observed share of 15-min checks followed by a low within 30 min; every patient weighs the same through equal sampling
    X = np.concatenate([T[k][0] for k in inc]); y = np.concatenate([T[k][1] for k in inc]); g = np.concatenate([np.full(len(T[k][1]), n) for n, k in enumerate(inc)]); cc = card_cell(X); n, m = np.bincount(cc, minlength=45), np.bincount(cc, y, 45)
    per = np.array([[np.bincount(cc[g == q], y[g == q], 45)[z] / max(1, (cc[g == q] == z).sum()) if (cc[g == q] == z).sum() >= 50 else np.nan for z in range(45)] for q in range(len(inc))])
    J['card'] = dict(glucose=GB[:-1], change=['fell 45+', 'fell 30-44', 'fell 15-29', 'steady', 'rose 15+'], n=n.reshape(9, 5).tolist(), risk=(m / np.maximum(n, 1)).reshape(9, 5).round(4).tolist(), cohortMin=[None if np.isnan(v) else round(float(v), 4) for v in np.nanmin(per, 0)], cohortMax=[None if np.isnan(v) else round(float(v), 4) for v in np.nanmax(per, 0)])
    # repair where it is needed: cohorts whose risks were furthest off but whose records are too short for the planned test
    J['repairShort'] = {}
    for k in ('ShanghaiT2D', 'SHD'):
        c = C[k]; s = np.load(os.path.join(work, f'pred_{k}.npz'))['logistic']; p, Y, d, lp, nP = c['P'][c['i']], c['y'].astype(float), c['D'][c['i']], lgt(s), c['nP']; r = np.random.default_rng(1); res = {}
        for n in (10, 20, 40):
            v = []
            for _ in range(200):
                L = np.isin(p, r.choice(nP, n, replace=False)); a, b = recal(lp[L & (d < 7)], Y[L & (d < 7)], None, False); v.append(Y[~L].sum() / sig(a + b * lp[~L]).sum())
            res[str(n)] = dict(within=float(np.mean((np.array(v) >= .8) & (np.array(v) <= 1.25))), oe=[float(x) for x in np.percentile(v, [5, 50, 95])])
        J['repairShort'][k] = dict(before=float(Y.sum() / s.sum()), days=7, after=res)
    json.dump(J, open(out, 'w'), indent=1); print('saved', out)


def selftest():
    # slot choice: centre beats earlier beats later; no patient's 5-min reading leaks into the next slot
    a, d = slots(np.array([2, 3, 4, 5, 7, 10]), np.array([100, 110, 120, 130, 140, 150])); assert a.tolist() == [110, 130, 150], a
    # decision points need 8 earlier and 2 later slots, and glucose >= 70 now
    g = np.full(20, 100, np.float32); assert decision_points(g).tolist() == list(range(8, 18)); g[5] = np.nan; assert decision_points(g).tolist() == list(range(14, 18))
    # one two-slot low, one alert 30 min before, one unrelated alert -> 1 caught, 30 min lead, 1 false episode
    g = np.full(60, 100, np.float32); g[[30, 31]] = 60; G, P, st = join([g]); i = decision_points(G); dp = np.zeros(len(G), bool); dp[i] = True; ev = events(G, dp); assert (ev - st[0]).tolist() == [30]
    al = np.zeros(len(G), bool); al[st[0] + np.array([28, 12, 13])] = True; k, f, lead = judge(al, ev, np.nan_to_num(G, nan=999) < 70, P, 1); assert k[0] == 1 and f[0] == 1 and lead.tolist() == [30]
    # a single-slot dip is not an event but does make an alert true
    g[31] = 100; G, P, st = join([g]); i = decision_points(G); dp[:] = False; dp[i] = True; assert len(events(G, dp)) == 0; _, f, _ = judge(al, np.array([], int), np.nan_to_num(G, nan=999) < 70, P, 1); assert f[0] == 1
    assert abs(rule_scores(np.array([[80, 90, 100]], float))['slope'][0] + 60) < 1e-9  # -10 per slot, two slots ahead of 80
    # 28-day window: earliest one with >=70% in both halves; readings on days 0 and 11-44 -> starts day 7 (10 of 14 days present)
    t = np.r_[np.arange(0, 288), np.arange(288 * 11, 288 * 45)]; w = window28(t, np.full(len(t), 100.)); assert w[0][0] == 96 * 11 and len(w[0]) == 24 * 96 and w[2] == 96 * 21, (w[0][0], len(w[0]), w[2])
    # REML against metafor, BCG vaccine trials: -0.7145, tau2 0.3132, Hartung-Knapp SE 0.1808 region checked by CI
    y = [-.8893, -1.5854, -1.3481, -1.4416, -.2175, -.7861, -1.6209, .0120, -.4694, -1.3713, -.3394, .4459, -.0173]; v = [.3256, .1946, .4154, .0200, .0512, .0069, .2230, .0040, .0564, .0730, .0124, .5325, .0714]
    r = reml(y, v); assert abs(r['est'] + .7145) < 2e-3 and abs(r['tau2'] - .3132) < 2e-3, r
    # recalibration recovers a known shift and slope
    rng = np.random.default_rng(0); lp = rng.normal(-3, 1.5, 200000); yy = rng.random(200000) < sig(.7 + .8 * lp); a, b = recal(lp, yy); assert abs(a - .7) < .06 and abs(b - .8) < .03, (a, b)
    print('selftest ok')


if __name__ == '__main__':
    a = sys.argv[1:]; {'selftest': selftest, 'prep': prep, 'fit': fit, 'score': score, 'explore': explore, 'freeze': freeze}[a[0]](*a[1:])
