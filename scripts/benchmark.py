#!/usr/bin/env python3
"""Exploratory benchmark of all methods on all 19 type 1 cohorts (docs/BENCHMARK_PLAN.md). Frozen models are only read; runs none of the registered tests.
  python3 -I scripts/benchmark.py selftest
  python3 -I scripts/benchmark.py copies <Stage 1 work> <data/confirm> <data/stage3> results/benchmark-copies.json
  python3 -I scripts/benchmark.py fit    <Stage 1 work> <data/confirm> <data/stage3> <cache dir>      new opponents and all predictions
  python3 -I scripts/benchmark.py shuffle <Stage 1 work> <data/confirm> results/benchmark-shuffle.json
  python3 -I scripts/benchmark.py score  <cache dir> results/benchmark.json [data/benchmark-repeats.json]   with the last file: without repeated people"""
import sys, os, json, glob, hashlib, site
if site.getusersitepackages() not in sys.path: sys.path.insert(next((n for n, p in enumerate(sys.path) if p.endswith('site-packages')), len(sys.path)), site.getusersitepackages())
import numpy as np
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, os.path.join(HERE, 'scripts'))
import transport as T, robust as R, confirm as C, own as W, stage3 as S
B, HZ, BURDEN = 500, (0, 10, 15, 20, 30, 45, 60), (1., 2., 3.)
STAGE = {**{k: 1 for k in R.POOL}, **{k: 2 for k in C.COHORTS}, **{k: 3 for k in S.COHORTS}}
line = lambda G, i, h: G[i] + h / 15 * (G[i] - G[i - 1])
lx = lambda v: np.c_[v / 100, np.log(np.clip(v, 20, None))]
lrfit = lambda X, y: W.lr(X.astype(float), y)


def cohorts(conf, st3):
    for k in C.COHORTS: yield k, C.build(C.read(k, os.path.join(conf, C.SOURCE[k][0]))[0])[:2]
    for k in S.COHORTS: yield k, C.build(S.read(k, st3)[0])[:2]


# ---------- integrity: copied recordings ----------
def prints(F, P, n=24, per=3):
    """Hash of every run of n filled bins (`per` bins to a 15-min slot) with at least 8 different values -> (hash, person)."""
    g = np.round(np.nan_to_num(F, nan=0)).astype(np.uint64); full = np.lib.stride_tricks.sliding_window_view(~np.isnan(F), n); ok = np.flatnonzero(full.all(1)); mul = np.random.default_rng(9).integers(1, 2 ** 63, n, dtype=np.uint64) | np.uint64(1); h = np.zeros(len(ok), np.uint64); q = np.zeros(len(ok), bool)
    with np.errstate(over='ignore'):
        for k in range(n): h += (g[ok + k] * g[ok + k] + g[ok + k]) * mul[k]
    for a in np.array_split(np.arange(len(ok)), len(ok) // 500000 + 1): v = np.sort(g[ok[a][:, None] + np.arange(n)], 1); q[a] = (np.diff(v, axis=1) != 0).sum(1) >= 7
    p = P[ok // per]; q &= p >= 0; return h[q], p[q]


def pairs(h, p):
    """People sharing at least 3 different runs."""
    o = np.lexsort((p, h)); h, p = h[o], p[o]; k = np.flatnonzero((h[1:] == h[:-1]) & (p[1:] != p[:-1])); u, n = np.unique(np.c_[p[k], p[k + 1]], axis=0, return_counts=True) if len(k) else (np.zeros((0, 2), int), np.zeros(0, int)); return u[n >= 3], n[n >= 3]


def copies(work, conf, st3, out):
    """24 readings 5 min apart, and 16 slots of 15 min for sensors that store fewer. Of two people sharing data, the one with fewer readings is listed as the repeat (by position, no identifier)."""
    H, who, size = {5: [], 15: []}, [], []; C1 = T.load(work)
    def add(k, c, F):
        at = len(who)
        for w, (h, p) in ((5, prints(F, c['P'])), (15, prints(c['G'], c['P'], 16, 1))): H[w].append((h, p.astype(np.int64) + at))
        who.extend((k, j) for j in range(c['nP'])); size.extend(np.bincount(c['P'][~np.isnan(c['G'])], minlength=c['nP']).tolist())
    for k, c in C1.items():
        if k != 'ShanghaiT2D': add(k, c, np.load(os.path.join(work, 'five', f'{k}.npz'))['F'])
    for k, (c, F) in cohorts(conf, st3): add(k, c, F)
    U = {tuple(map(int, x)) for L in H.values() for x in pairs(*(np.concatenate([q[z] for q in L]) for z in (0, 1)))[0]}; J = dict(people=len(who), runs={f'{w} min': int(sum(len(h) for h, _ in L)) for w, L in H.items()}, acrossCohorts=0, within={}, repeats={})
    for a, b in sorted(U):
        k, x = who[a]; q, y = who[b]
        if k != q: J['acrossCohorts'] += 1; continue
        J['within'][k] = J['within'].get(k, 0) + 1; J['repeats'][k] = sorted({*J['repeats'].get(k, []), x if size[a] < size[b] else y})
    json.dump(dict(repeats=J.pop('repeats')), open(os.path.join(HERE, 'data', 'benchmark-repeats.json'), 'w')); json.dump(J, open(out, 'w'), indent=1); print(json.dumps(J))  # who repeats stays in data/, which is not committed


# ---------- new opponents ----------
def f5(G, F, i):
    x = R.seq(G, F, i); g, m = x[..., 0] * 50 + 140, x[..., 1]; d = [g[:, -1] - g[:, -1 - k] for k in (1, 2, 3, 6, 12, 24)]
    return np.c_[g[:, ::-1][:, :25], g[:, ::-1][:, 27::3], np.stack(d, 1), g[:, -13:].std(1), g[:, -25:].std(1), g.min(1), g[:, -13:].min(1), m.mean(1)].astype(np.float32)


def boost(X, y):
    from sklearn.ensemble import HistGradientBoostingClassifier
    return HistGradientBoostingClassifier(max_iter=400, max_leaf_nodes=63, learning_rate=.06, min_samples_leaf=500, l2_regularization=1, early_stopping=False, random_state=1).fit(X, y)


def attention():
    import torch, torch.nn as nn
    class M(nn.Module):
        def __init__(s): super().__init__(); s.i = nn.Linear(2, 96); s.p = nn.Parameter(torch.zeros(1, R.BACK + 1, 96)); s.t = nn.TransformerEncoder(nn.TransformerEncoderLayer(96, 4, 192, 0., batch_first=True, norm_first=True), 3); s.n = nn.LayerNorm(96); s.o = nn.Linear(96, 1)
        def forward(s, x): return s.o(s.n(s.t(s.i(x) + s.p)[:, -1]))[:, 0]
    return M()


def fitnet(D, seed):
    import torch, torch.nn as nn
    torch.manual_seed(seed); X, y, g = (np.concatenate([d[z] for d in D.values()]) for z in range(3)); u = np.unique(g); val = np.isin(g, np.random.default_rng(seed).choice(u, len(u) // 10, replace=False)); A, b, Av, bv = (torch.tensor(v, device='cuda') for v in (X[~val], y[~val], X[val], y[val]))
    m = attention().cuda(); N, bs = 12, 2048; opt = torch.optim.AdamW(m.parameters(), 5e-4, weight_decay=1e-2); sch = torch.optim.lr_scheduler.OneCycleLR(opt, 5e-4, total_steps=N * (len(A) // bs + 1), pct_start=.1); L = nn.BCEWithLogitsLoss(); best, keep, bad = 9, None, 0
    for e in range(N):
        for ix in torch.randperm(len(A), device='cuda').split(bs): opt.zero_grad(); L(m(A[ix]), b[ix]).backward(); nn.utils.clip_grad_norm_(m.parameters(), 1.); opt.step(); sch.step()
        m.eval()
        with torch.no_grad(): v = L(torch.cat([m(x) for x in Av.split(8192)]), bv).item()
        m.train(); print('  seed', seed, 'epoch', e + 1, 'validation loss', round(v, 5), flush=True)
        if v < best - 1e-5: best, bad, keep = v, 0, {a: t.clone() for a, t in m.state_dict().items()}
        else: bad += 1
        if bad == 3: break
    m.load_state_dict(keep); return m.eval(), best


# ---------- fit and predict ----------
def fit(work, conf, st3, cache):
    os.makedirs(cache, exist_ok=True); C1, F1, D = R.data(work); rng = np.random.default_rng(1); info = {}
    for k, c in C1.items(): c['_x'] = T.two(T.features(c['G'], c['i']).astype(float)); c['_s'] = T.sample(c, rng)
    names = list(C1); pick = lambda f, ks: np.concatenate([f(k) for k in ks]); ys = lambda ks: pick(lambda k: C1[k]['y'][C1[k]['_s']], ks)
    # look-ahead of the tuned line: lows caught at the false alerts of the 80 mg/dL alarm, per cohort
    A = {}
    for k in R.POOL:
        c = C1[k]; N, E = len(c['i']), len(c['ev']); a = np.zeros(len(c['G']), bool); a[c['i']] = c['G'][c['i']] < 80; tgt = T.judge(a, c['ev'], c['low'], c['P'], c['nP'])[1].sum() / N * T.DAY; A[k] = []
        for h in HZ: s = -line(c['G'], c['i'], h); K, f = T.curve(c, s, grid(s)); A[k].append(float(T.at_burden(K.sum(0), f.sum(0), E, N, tgt)))
        print(k, dict(zip(HZ, np.round(A[k], 3))), flush=True)
    best = lambda ks: HZ[int(np.argmax(np.mean([A[q] for q in ks], 0)))]; info['lineByCohort'] = {k: dict(zip(map(str, HZ), np.round(v, 4).tolist())) for k, v in A.items()}
    H5 = {}; r5 = np.random.default_rng(1)  # the sampled points of R.data again, for boosting on 5-min readings
    for k, c in C1.items(): j = T.sample(c, r5, 2000); assert np.array_equal(D[k][1], c['y'][j].astype(np.float32)); H5[k] = (f5(c['G'], F1[k], c['i'][j]), c['y'][j])
    def save(k, c, V, own=None): np.savez_compressed(os.path.join(cache, k + '.npz'), **{q: c[q] for q in ('G', 'P', 'i', 'low', 'ev', 'y')}, use=own[1], **{'s_' + a: np.asarray(v, np.float32) for a, v in dict(V, own=own[0]).items()})
    def simple(c, h, q): v = line(c['G'], c['i'], h); return dict(now=-c['G'][c['i']], line20=-line(c['G'], c['i'], 20), lineTuned=-v, lineTunedRisk=W.at(q, lx(v)))
    def lq(h, ks): return lrfit(np.concatenate([lx(line(C1[k]['G'], C1[k]['i'][C1[k]['_s']], h)) for k in ks]), ys(ks))
    def ownr(c, m): _, o, M = W.apply(c, m); return o, W.ready(c, M)[0]
    for k in R.POOL:
        tr = [q for q in names if q != k]; c = C1[k]; h = best([q for q in R.POOL if q != k]); m = W.train(C1, tr); p = np.load(os.path.join(work, f'pred_{k}.npz')); hb = boost(np.concatenate([H5[q][0] for q in tr]), np.concatenate([H5[q][1] for q in tr])); info.setdefault('lookAhead', {})[k] = h
        V = dict(simple(c, h, lq(h, tr)), two=W.at(m['base'], c['_x']), **{a: p[a] for a in ('logistic', 'boosting', 'gru')}, big=np.load(os.path.join(work, 'five', f'pred_{k}.npz'))['big'], boost5=np.concatenate([hb.predict_proba(f5(c['G'], F1[k], q))[:, 1] for q in np.array_split(c['i'], len(c['i']) // 300000 + 1)])); save(k, c, V, ownr(c, m)); print(k, 'saved, look-ahead', h, flush=True)
    h = best(R.POOL); info['lookAhead']['Stages 2 and 3'] = h; q = lq(h, names); hb = boost(np.concatenate([H5[q][0] for q in names]), np.concatenate([H5[q][1] for q in names])); X = np.concatenate([T.features(C1[k]['G'], C1[k]['i'][C1[k]['_s']]) for k in names])
    from sklearn.ensemble import HistGradientBoostingClassifier
    planned = HistGradientBoostingClassifier(max_iter=200, max_leaf_nodes=31, learning_rate=.1, min_samples_leaf=200, l2_regularization=1, early_stopping=False, random_state=1); shuffled = np.random.default_rng(5).permutation(ys(names)); null = lrfit(T.two(X.astype(float)), shuffled); planned.fit(X, ys(names)); nullB = HistGradientBoostingClassifier(max_iter=100, random_state=1).fit(X, shuffled)
    nets = []
    for s in (1, 2, 3): m, v = fitnet(D, s); nets.append(m); info.setdefault('transformerValLoss', []).append(v)
    froz, own = C.models(), S.model(S.MODEL); info['shuffled'] = {}
    from sklearn.metrics import roc_auc_score
    for k, (c, F) in cohorts(conf, st3):
        c['_x'] = T.two(T.features(c['G'], c['i']).astype(float)); Xt = T.features(c['G'], c['i']); V = dict(simple(c, h, q), **froz(c, F), boosting=planned.predict_proba(Xt)[:, 1], boost5=np.concatenate([hb.predict_proba(f5(c['G'], F, z))[:, 1] for z in np.array_split(c['i'], len(c['i']) // 300000 + 1)]), transformer=np.mean([R.predict(m, c['G'], F, c['i']) for m in nets], 0)); save(k, c, V, ownr(c, own))
        info['shuffled'][k] = [round(float(roc_auc_score(c['y'], v)), 3) for v in (W.at(null, c['_x']), nullB.predict_proba(Xt)[:, 1])]; print(k, 'saved', info['shuffled'][k], flush=True)
    json.dump(info, open(os.path.join(cache, 'info.json'), 'w'), indent=1)


def shuffle(work, conf, out, n=200):
    """Two-number model fitted to shuffled Stage 1 outcomes n times, tested in AZT1D; and the real one against shuffled test outcomes."""
    from sklearn.metrics import roc_auc_score
    C1 = T.load(work); r = np.random.default_rng(1); c = S.cohort(C.read('AZT1D', os.path.join(conf, C.SOURCE['AZT1D'][0]))[0]); L = []
    for k, d in C1.items():
        if k != 'ShanghaiT2D': j = T.sample(d, r); L.append((T.two(T.features(d['G'], d['i'][j]).astype(float)), d['y'][j]))
    X, y = (np.concatenate([x[q] for x in L]) for q in (0, 1)); m, sd = X.mean(0), X.std(0); X, Z, q = (X - m) / sd, (c['_x'] - m) / sd, np.random.default_rng(7); A = [roc_auc_score(c['y'], W.at(lrfit(X, q.permutation(y)), Z)) for _ in range(n)]; p = W.at(lrfit(X, y), Z); V = [roc_auc_score(q.permutation(c['y']), p) for _ in range(n)]
    J = dict(real=float(roc_auc_score(c['y'], p)), trainedOnShuffled=dict(mean=float(np.mean(A)), middle95=np.percentile(A, [2.5, 97.5]).tolist()), testedOnShuffled=dict(mean=float(np.mean(V)), middle95=np.percentile(V, [2.5, 97.5]).tolist())); json.dump(J, open(out, 'w'), indent=1); print(json.dumps(J))


# ---------- score ----------
def grid(s): return np.unique(np.quantile(s, 1 - np.geomspace(.0005, .5, 90)))[::-1]


def rank(p, y, s, Wt, nP):
    """AUROC and average precision per draw, from counts per person in 1,000 score bins (finer at the top)."""
    q = np.unique(np.quantile(s, np.r_[np.linspace(0, .9, 300), np.linspace(.9, 1, 700)][1:-1])); h = np.searchsorted(q, s, 'right'); n = len(q) + 1; one = lambda v: (Wt @ np.bincount(p * n + h, v, nP * n).reshape(nP, n)); pos, neg = one(y), one(1 - y); au = ((np.cumsum(neg, 1) - neg / 2) * pos).sum(1) / (pos.sum(1) * neg.sum(1))
    tp, fp = np.cumsum(pos[:, ::-1], 1), np.cumsum(neg[:, ::-1], 1); return au, ((tp - pos[:, ::-1] / 2) / np.maximum(tp + fp - (pos + neg)[:, ::-1] / 2, 1e-9) * pos[:, ::-1]).sum(1) / pos.sum(1)


def measure(z, arms, use):
    G, P, low, nP = z['G'], z['P'], z['low'], int(z['P'].max()) + 1; i = z['i'][use]; y = z['y'][use].astype(float); ev = z['ev'][np.isin(z['ev'] - 1, i)]; p = P[i].astype(np.int64); by = lambda v: np.bincount(p, v, nP)
    keep = by(np.ones(len(i))) > 0; Wt = np.zeros((B + 1, nP)); Wt[0, keep] = 1; Wt[1:, keep] = T.boot(int(keep.sum()), B); N, E, Y = Wt @ by(np.ones(len(i))), Wt @ np.bincount(P[ev], minlength=nP), Wt @ by(y); d = dict(G=G, i=i, ev=ev, low=low, P=P, nP=nP)
    a = np.zeros(len(G), bool); a[i] = G[i] < 80; k, f, _ = T.judge(a, ev, low, P, nP); tgt = Wt @ f / N * T.DAY; out = dict(people=int(keep.sum()), points=len(i), lows=len(ev)); raw = {'alarm80': dict(caught80=Wt @ k / E)}; out['false80'] = float(tgt[0]); prev = Y / N
    for m in arms:
        s = z['s_' + m][use].astype(float); K, F = T.curve(d, s, grid(s)); Kb, Fb = Wt @ K, Wt @ F; r = raw[m] = {'caught80': np.array([T.at_burden(Kb[b], Fb[b], E[b], N[b], tgt[b]) for b in range(B + 1)])}
        for t in BURDEN: r[f'caughtAt{t:.0f}'] = np.array([T.at_burden(Kb[b], Fb[b], E[b], N[b], t) for b in range(B + 1)])
        r['auroc'], r['ap'] = rank(p, y, s, Wt, nP); v = z['s_lineTunedRisk'][use].astype(float) if m == 'lineTuned' else s
        if m not in ('now', 'line20'): r['brier'] = 1 - Wt @ by((v - y) ** 2) / N / (prev * (1 - prev)); r['logoe'] = np.log(Y / (Wt @ by(v))); out.setdefault('slope', {})[m] = round(float(T.recal(T.lgt(v), y)[1]), 3); e = by(v); big = by(z['s_two'][use].astype(float)) >= 5; q = (by(y)[big] + .5) / (e[big] + .5); out.setdefault('people5', {})[m] = [int(big.sum()), int(((q >= .8) & (q <= 1.25)).sum()), int(((q >= .5) & (q <= 2)).sum())]
    return out, raw


def nofit(z, a): s = z['s_' + a].astype(float); O, E, _ = W.past(z, s); return np.clip(s * (O + 10) / (E + 10), 1e-6, .999)


def score(cache, out, drop=None):
    drop = json.load(open(drop))['repeats'] if drop else {}
    info = json.load(open(os.path.join(cache, 'info.json'))); base = ['now', 'line20', 'lineTuned', 'two', 'logistic', 'boosting', 'gru', 'boost5', 'big', 'transformer']; J = dict(status='exploratory, written after the registered results were known', plan=hashlib.sha256(open(os.path.join(HERE, 'docs', 'BENCHMARK_PLAN.md'), 'rb').read()).hexdigest(), info=info, cohorts={}, pooled={}); RAW = {}
    for k in STAGE:
        z = dict(np.load(os.path.join(cache, k + '.npz'))); once = ~np.isin(z['P'][z['i']], drop.get(k, [])); arms = [a for a in base if 's_' + a in z]; z.update({'s_' + n: nofit(z, a) for n, a in (('ownBig', 'big'), ('ownBoost5', 'boost5'))}); J['cohorts'][k] = dict(stage=STAGE[k])
        for w, use, ar in (('all', once, arms), ('day8', z['use'] & once, arms + ['own', 'ownBig', 'ownBoost5'])):
            if use.sum() < 1000 or np.isin(z['ev'] - 1, z['i'][use]).sum() < 20: continue
            o, r = measure(z, ar, use); RAW[k, w] = (o['lows'], r); J['cohorts'][k][w] = dict(o, arms={m: {q: R.one(np.exp(v) if q == 'logoe' else v) for q, v in d.items()} for m, d in r.items()})
        print(k, {m: round(float(d['caught80'][0]), 3) for m, d in RAW[k, 'all'][1].items()}, flush=True)
    sets = dict(all19=list(STAGE), stage1=R.POOL, stage2=C.COHORTS, stage3=list(S.COHORTS), new8=[*C.COHORTS, *S.COHORTS])
    for n, ks in sets.items():
        for w in ('all', 'day8'):
            L = [RAW[k, w] for k in ks if (k, w) in RAW]; arms = [m for m in ['alarm80', *base, 'own', 'ownBig', 'ownBoost5'] if all(m in r for _, r in L)]; e = J['pooled'][f'{n}|{w}'] = dict(cohorts=len(L), lows=sum(x for x, _ in L), level={}, minus={}); wt = [x for x, _ in L]
            for m in arms: e['level'][m] = {q: C.both([r[m][q] for _, r in L], wt) for q in L[0][1][m]}
            for a, b in [(m, 'lineTuned') for m in arms if m not in ('lineTuned',)] + [(m, 'two') for m in arms if m in ('boost5', 'big', 'transformer', 'own', 'logistic')] + [(m, 'line20') for m in arms if m in ('two', 'lineTuned')] + [('ownBig', b) for b in ('big', 'own') if 'ownBig' in arms] + [('ownBoost5', 'boost5')] * ('ownBoost5' in arms):
                e['minus'][f'{a}|{b}'] = {q: C.both([r[a][q] - r[b][q] for _, r in L], wt) for q in L[0][1][a] if q in L[0][1][b] and q != 'logoe'}
            e['oe'] = {m: {x: (np.exp(v[x]).tolist()) for x in ('est', 'ci', 'pi')} for m in arms if 'logoe' in e['level'][m] for v in [e['level'][m].pop('logoe')['meta']]}
    g = J['pooled']['all19|all']['minus']; v = lambda r: 'useful' if all(x['est'] >= .05 and x['ci'][0] > 0 for x in r.values()) else 'no useful advantage' if all(x['ci'][1] < .05 for x in r.values()) else 'unclear'
    J['verdicts'] = {k: v(r['caught80']) for k, r in g.items() if k.endswith('|lineTuned') and k.split('|')[0] in ('two', 'logistic', 'boosting', 'gru', 'boost5', 'big')}; J['verdicts']['transformer|lineTuned (8 new cohorts)'] = v(J['pooled']['new8|all']['minus']['transformer|lineTuned']['caught80']); json.dump(J, open(out, 'w'), indent=1); print(json.dumps(J['verdicts'], indent=1))


def selftest():
    from sklearn.metrics import roc_auc_score, average_precision_score
    r = np.random.default_rng(1); n = 60000; p = r.integers(0, 20, n); s = r.normal(size=n); y = (r.random(n) < T.sig(-4 + 1.5 * s)).astype(float); au, ap = rank(p, y, s, np.ones((1, 20)), 20); assert abs(au[0] - roc_auc_score(y, s)) < .002 and abs(ap[0] - average_precision_score(y, s)) < .005, (ap, average_precision_score(y, s))
    G = np.round(np.clip(120 + np.cumsum(r.normal(0, 4, 3000)), 45, 300)); F = np.r_[G, np.full(30, np.nan), G[1000:1100], np.round(r.normal(130, 20, 500))]; F = np.r_[F, np.full(-len(F) % 3, np.nan)].astype(np.float32); P = np.where(np.arange(len(F) // 3) * 3 < 3015, 0, 1); u, m = pairs(*prints(F, P)); assert u.tolist() == [[0, 1]] and 60 < m[0] <= 77, (u, m)
    F[3030:3130] += 1; assert len(pairs(*prints(F, P))[0]) == 0; assert line(np.array([100., 90.]), np.array([1]), 30)[0] == 70
    x = np.full(400, 100, np.float32); x[150:154] = 90; i = np.array([51]); a = f5(x[::3][:130], x, i); x[154:] = 300; g2 = x[::3][:130].copy(); assert np.array_equal(a, f5(g2, x, i)), 'a later reading changed the input'
    print('selftest passed')


if __name__ == '__main__': {'selftest': selftest, 'copies': copies, 'fit': fit, 'shuffle': shuffle, 'score': score}[sys.argv[1]](*sys.argv[2:])
