#!/usr/bin/env python3
"""Exploratory: does a person's own past make the two-number risk right in a new clinic? Rules in docs/OWN_RECORD_PLAN.md, written before the run.
  python3 -I scripts/own.py selftest
  python3 -I scripts/own.py run <Stage 1 work dir> <data/confirm> results/own-record.json
Uses the data readers and scoring of transport.py and confirm.py unchanged; runs none of confirm.py's tests and refits no frozen model."""
import sys, os, json, hashlib, site
if site.getusersitepackages() not in sys.path: sys.path.insert(next((n for n, p in enumerate(sys.path) if p.endswith('site-packages')), len(sys.path)), site.getusersitepackages())
import numpy as np
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, os.path.join(HERE, 'scripts'))
import transport as T, confirm as C, robust as R
K, WAIT, NEED, LO, HI = (1, 3, 10, 30), 7 * T.DAY, 288, .8, 1.25


def past(c, r):
    """For each decision point: lows seen (O), lows expected (E) and points (M) among this person's earlier points whose 30 min were over."""
    i, p, y = c['i'], c['P'][c['i']], c['y'].astype(float); cum = [np.r_[0, np.cumsum(v)] for v in (y, r.astype(float), np.ones(len(i)))]
    end = np.searchsorted(i, i - 2, 'right'); st = np.searchsorted(p, p, 'left'); end = np.maximum(end, st); return [q[end] - q[st] for q in cum]  # outcome of point j is known at slot j + 2


def history(O, E, k): return np.log((O + k) / (E + k))
def ready(c, M): s = np.full(c['nP'], len(c['G'])); ok = c['P'] >= 0; np.minimum.at(s, c['P'][ok], np.flatnonzero(ok)); return (c['i'] >= s[c['P'][c['i']]] + WAIT) & (M >= NEED), s


def lr(X, y):
    from sklearn.linear_model import LogisticRegression
    m = LogisticRegression(C=1e3, max_iter=5000).fit(X, y); return np.r_[m.intercept_, m.coef_[0]]
at = lambda q, X: T.sig(q[0] + X @ q[1:])


def train(C1, names, base=None):
    """Both steps from the named cohorts only: two numbers, then a, b, c and k."""
    from sklearn.metrics import log_loss
    J = {k: C1[k]['_s'] for k in names}; X2 = {k: C1[k]['_x'] for k in names}; ys = np.concatenate([C1[k]['y'][J[k]] for k in names]); q = lr(np.concatenate([X2[k][J[k]] for k in names]), ys) if base is None else base; best = None; H = {k: (at(q, X2[k]), None) for k in names}; H = {k: (r, past(C1[k], r)) for k, (r, _) in H.items()}
    for k0 in K:
        Z = np.concatenate([np.c_[T.lgt(H[k][0][J[k]]), history(H[k][1][0], H[k][1][1], k0)[J[k]]] for k in names]); w = lr(Z, ys); l = log_loss(ys, at(w, Z))
        if best is None or l < best[0]: best = (l, k0, w)
    return dict(base=q, k=best[1], w=best[2])


def apply(c, m): r = at(m['base'], c['_x']); O, E, M = past(c, r); return r, at(m['w'], np.c_[T.lgt(r), history(O, E, m['k'])]), M


def judge(c, m, B=500, seed=1):
    two, own, M = apply(c, m); use, st = ready(c, M); i, P, nP = c['i'][use], c['P'], c['nP']; p, y = P[i], c['y'][use].astype(float); ev = c['ev'][np.isin(c['ev'] - 1, i)]; d = dict(c, i=i, ev=ev, y=y); S = dict(two=two[use], own=own[use]); by = lambda v: np.bincount(p, v, nP)
    N, Y, E = by(np.ones(len(i))), by(y), np.bincount(P[ev], minlength=nP); keep = N > 0; W = np.vstack([np.ones(keep.sum()), T.boot(int(keep.sum()), B, seed)]); w = lambda v: W @ v[keep]; a = np.zeros(len(c['G']), bool); a[i] = c['G'][i] < 80; k80, f80, _ = T.judge(a, ev, c['low'], P, nP); tgt = w(f80) / w(N) * T.DAY
    out = dict(people=int(keep.sum()), days=round(len(i) / T.DAY), lows=int(len(ev)), raw={})
    for n, s in S.items():
        oe = w(Y) / w(by(s)); q = np.unique(np.quantile(s, 1 - np.geomspace(.0005, .5, 90)))[::-1]; Kc, F = T.curve(d, s, q); Kb, Fb = W @ Kc[keep], W @ F[keep]; got = np.array([T.at_burden(Kb[b], Fb[b], w(E)[b], w(N)[b], tgt[b]) for b in range(B + 1)]); e = by(s); big = keep & (e >= 5); own_oe = (Y[big] + .5) / (e[big] + .5)
        out['raw'][n] = (oe, got); out[n] = dict(oe=R.one(oe), within=bool(LO <= oe[0] <= HI), slope=round(float(T.recal(T.lgt(s), y)[1]), 3), brier=round(float(((s - y) ** 2).mean()), 5), caught=R.one(got), people=dict(n=int(big.sum()), spread=round(float(np.std(np.log(own_oe))), 3), within2=round(float(((own_oe >= .5) & (own_oe <= 2)).mean()), 3)))
    out['gain'] = R.one(out['raw']['own'][1] - out['raw']['two'][1]); el = (i - st[p]) // (7 * T.DAY); out['weeks'] = {str(int(x + 1)): dict(n=int((el == x).sum()), **{n: round(float(y[el == x].sum() / s[el == x].sum()), 3) for n, s in S.items()}) for x in np.unique(el) if (el == x).sum() > 2000}
    return out


def pool(D):
    L = list(D.values()); m = {}
    for n in ('two', 'own'):
        v = [np.log(d['raw'][n][0]) for d in L]; r = T.reml([x[0] for x in v], [np.var(x[1:]) for x in v]); m[n] = {q: np.exp(r[q]).tolist() for q in ('est', 'ci', 'pi')}
    g = [d['raw']['own'][1] - d['raw']['two'][1] for d in L]; m['gain'] = C.both(g, [d['lows'] for d in L]); return m


def run(work, conf, out):
    C1 = T.load(work); rng = np.random.default_rng(1)
    for k, c in C1.items(): c['_x'] = T.two(T.features(c['G'], c['i']).astype(float)); c['_s'] = T.sample(c, rng)
    t1 = [k for k in C1 if k != 'ShanghaiT2D']; big = [k for k in t1 if C1[k]['nP'] >= 10 and len(C1[k]['ev']) >= 50]; A, coef = {}, {}
    for k in big: m = train(C1, [q for q in t1 if q != k]); A[k] = judge(C1[k], m); coef[k] = dict(k=m['k'], w=np.round(m['w'], 3).tolist()); print(k, coef[k], {n: (round(A[k][n]['oe']['est'], 2), A[k][n]['people']['spread']) for n in ('two', 'own')}, 'gain', round(A[k]['gain']['est'], 3), flush=True)
    t2 = judge(C1['ShanghaiT2D'], train(C1, [q for q in t1 if q != 'ShanghaiT1D'])); q = json.load(open(os.path.join(HERE, 'results', 'frozen-models.json')))['twoNumber']; m = train(C1, t1, np.r_[q['intercept'], q['coef']]); B = {}
    for k in C.COHORTS: c = C.build(C.read(k, os.path.join(conf, C.SOURCE[k][0]))[0])[0]; c['_x'] = T.two(T.features(c['G'], c['i']).astype(float)); B[k] = judge(c, m); print(k, {n: (round(B[k][n]['oe']['est'], 2), B[k][n]['people']['spread']) for n in ('two', 'own')}, 'gain', round(B[k]['gain']['est'], 3), flush=True)
    a, b = pool(A), pool(B); f = lambda v: abs(np.log(v)); far = [k for k, d in B.items() if f(d['own']['oe']['est']) > f(d['two']['oe']['est'])]; low = lambda g: min(g['meta']['ci'][0], g['bootstrap']['ci'][0])
    v = {'1': bool(a['own']['pi'][0] >= LO and a['own']['pi'][1] <= HI), '2': sum(d['own']['within'] for d in B.values()) >= 3 and not far, '3': bool(low(a['gain']) > -.01 and low(b['gain']) > -.01)}
    for d in [*A.values(), *B.values(), t2]: d.pop('raw')
    J = dict(status='exploratory, planned after the registered result was known; all cohorts opened before', plan=hashlib.sha256(open(os.path.join(HERE, 'docs', 'OWN_RECORD_PLAN.md'), 'rb').read()).hexdigest(), model=dict(k=m['k'], a=m['w'][0], b=m['w'][1], c=m['w'][2]), leaveOut=coef, set1=dict(cohorts=A, pooled=a), set2=dict(cohorts=B, pooled=b), type2=t2, rule=v, better=all(v.values()))
    json.dump(J, open(out, 'w'), indent=1); print(json.dumps(dict(set1=a, set2=b, type2={n: t2[n]['oe'] for n in ('two', 'own')}, model=J['model'], rule=v), indent=1))


def selftest():
    rng = np.random.default_rng(2); G, P, _ = T.join([np.clip(120 + np.cumsum(rng.normal(0, 6, 2000)) % 120 - 50, 45, 300).astype(np.float32) for _ in range(3)]); i = T.decision_points(G); low = np.nan_to_num(G, nan=999) < 70; c = dict(G=G, P=P, i=i, low=low, y=low[i + 1] | low[i + 2], nP=3); r = rng.random(len(i)); O, E, M = past(c, r); p = P[i]
    for j in rng.integers(0, len(i), 300): s = (p == p[j]) & (i + 2 <= i[j]); assert abs(O[j] - c['y'][s].sum()) < 1e-6 and abs(E[j] - r[s].sum()) < 1e-6 and M[j] == s.sum()
    y2 = c['y'].copy(); j = len(i) // 2; y2[j:] = ~y2[j:]; O2 = past(dict(c, y=y2), r)[0]; assert (O2[:j + 1] == O[:j + 1]).all(); print('selftest passed: the past holds only finished outcomes of the same person')


if __name__ == '__main__': selftest() if sys.argv[1] == 'selftest' else run(*sys.argv[2:5])
