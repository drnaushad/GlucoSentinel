#!/usr/bin/env python3
"""Stage 2: the registered confirmation in four unopened cohorts (docs/CONFIRMATION_PLAN.md, osf.io/96wap; details in docs/CONFIRMATION_UPDATE.md).

  python3 -P scripts/confirm.py selftest                               pass/fail limits and date reading, invented numbers
  python3 -P scripts/confirm.py rehearse <MDB_5min_sampling_raw.zip> <Stage 1 work dir> <empty dir>   Stage 1 data in the four layouts
  python3 -P scripts/confirm.py power    <Stage 1 work dir> <out.json>   how often a true effect would pass
  python3 -I scripts/confirm.py fetch    <dir>                          download the four datasets, check their checksums, open nothing
  python3 -I scripts/confirm.py check    <dir>                          structure only: people, readings, spacing, units; no lows, no results
  python3 -I scripts/confirm.py run      <dir> results/confirmation.json   once; refuses if the file exists

All definitions, models and statistics come from transport.py and robust.py, which are registered and not edited."""
import sys, os, re, json, glob, hashlib, zipfile, subprocess, urllib.request, site
if site.getusersitepackages() not in sys.path: sys.path.insert(next((n for n, p in enumerate(sys.path) if p.endswith('site-packages')), len(sys.path)), site.getusersitepackages())  # -I hides this user's packages; same order as without it
import numpy as np
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, os.path.join(HERE, 'scripts'))
import transport as T, robust as R
COHORTS = ['AZT1D', 'T1D-UOM', 'BrisT1D', 'MealTime']; MMOL = 18.0156; ALARMS = (75, 80, 85, 90, 100); ARMS = ('two', 'gru', 'big', 'logistic')
SOURCE = {  # file name, address, published checksum (data.bris publishes none: the one we got is stored with the results)
    'AZT1D': ('azt1d.zip', 'https://data.mendeley.com/public-files/datasets/gk9m674wcx/files/b02a20be-27c4-4dd0-8bb5-9171c66262fb/file_downloaded', 'sha256:2c6b4183fdc729c708c1b3230ab1988d2c9006dd35729537f2de07f649f0d113'),
    'T1D-UOM': ('uom.zip', 'https://zenodo.org/api/records/17361905/files/sharpic/ManchesterCSCoordinatedDiabetesStudy-V1.0.4.zip/content', 'md5:32bc15d68b37286bf669ddadd1cd3f95'),
    'BrisT1D': ('bris.zip', 'https://data.bris.ac.uk/datasets/33z5jc8fa6tob21ptrugzqog08/33z5jc8fa6tob21ptrugzqog08.zip', None),
    'MealTime': ('mealtime.parquet', 'https://zenodo.org/api/records/23327312/files/meal_time_observational_study_data_deidentified.parquet/content', 'md5:59194a32be7f90c73f3901d26faa05ca')}
sha = lambda f, h='sha256': hashlib.new(h, open(f, 'rb').read()).hexdigest()


# ---------- reading: cohort -> {person: (5-min bin number, mg/dL)}, all values kept, nothing filled ----------
def clock(s):
    """Text times -> seconds. Year first, else month first or day first: the one that reads every row; if both do, the one with fewer jumps of over a day."""
    import pandas as pd
    s = s.astype(str).str.strip()
    if s.str.match(r'\d{4}-').all(): return pd.to_datetime(s, format='ISO8601').to_numpy('datetime64[s]').astype(np.int64)
    best = None
    for day in (False, True):
        t = pd.to_datetime(s, dayfirst=day, format='mixed', errors='coerce') if not (s.str.extract(r'^(\d+)[/-](\d+)').astype(float)[0 if not day else 1] > 12).any() else pd.Series([pd.NaT])
        if t.notna().all(): v = t.to_numpy('datetime64[s]').astype(np.int64); j = int((np.abs(np.diff(v)) > 86400).sum()); best = (j, v) if best is None or j < best[0] else best
    assert best is not None, 'dates that fit neither order'; return best[1]


def table(d, time, value, factor=1):
    import pandas as pd
    g = pd.to_numeric(d[value], errors='coerce'); lost = int((g.isna() & d[value].notna() & (d[value].astype(str).str.strip() != '')).sum()); d = d[g.notna() & d[time].notna()]; g = g[d.index].to_numpy(float) * factor
    t = clock(d[time]) if not pd.api.types.is_numeric_dtype(d[time]) else np.round(d[time].to_numpy(float) / 1000).astype(np.int64)
    o = np.argsort(t, kind='stable'); return t[o], g[o], lost


def read(cohort, path):
    import pandas as pd
    out, lost = {}, 0
    if cohort == 'MealTime':
        d = pd.read_parquet(path, columns=['id', 'elapsed_ms_from_enrollment_midnight', 'cgm']); L = [(str(p), q, 'elapsed_ms_from_enrollment_midnight', 'cgm', 1) for p, q in d.groupby('id')]
    else:
        z = zipfile.ZipFile(path); L = []
        for n in sorted(z.namelist()):
            if not n.lower().endswith('.csv') or '__MACOSX' in n: continue
            b = os.path.basename(n)[:-4]
            if cohort == 'T1D-UOM' and re.fullmatch(r'UoMGlucose(\d+)', b): L.append((b[10:], pd.read_csv(z.open(n), dtype=str), 'bg_ts', 'value', MMOL))
            if cohort == 'BrisT1D' and re.fullmatch(r'P\d+', b) and 'processed_state' in n: L.append((b, pd.read_csv(z.open(n), dtype=str, usecols=['timestamp', 'bg']), 'timestamp', 'bg', MMOL))
            if cohort == 'AZT1D' and '/CGM Records/' in n:
                h = pd.read_csv(z.open(n), dtype=str, nrows=0).columns; v = [c for c in h if c.strip() == 'CGM'] or [c for c in h if 'CGM' in c]; who = re.findall(r'\d+', b) or re.findall(r'\d+', os.path.dirname(n))
                if 'EventDateTime' in h and len(v) == 1: L.append((who[-1], pd.read_csv(z.open(n), dtype=str, usecols=['EventDateTime', v[0]]), 'EventDateTime', v[0], 1))
    for p, d, a, b, f in L: t, g, m = table(d, a, b, f); lost += m; out.setdefault(p, []).append((t, g))
    out = {p: tuple(np.concatenate([x[k] for x in v]) for k in (0, 1)) for p, v in out.items()}; out = {p: v for p, v in out.items() if len(v[0])}
    assert out, 'no glucose table found: ' + cohort; m = float(np.median(np.concatenate([v[1] for v in out.values()]))); assert 80 < m < 300, f'{cohort}: unit is wrong, median {m}'
    return {p: (np.round(t / 300).astype(np.int64), g.astype(np.float32)) for p, (t, g) in out.items()}, lost


def build(parts, clip=False):
    """Same slots, exclusions and 5-min axis as transport.prep and robust.prep."""
    L = []
    for p, (t, g) in sorted(parts.items()):
        if clip: g = np.clip(g, 39, 401)
        r = T.slots(t, g)
        if r is None or len(T.decision_points(r[0])) < 288: continue
        ok = (g >= 39) & (g <= 401); t, g = t[ok], g[ok]; L.append((r, t - 3 * ((t + 1) // 3).min(), g))
    if not L: return None, None, dict(people=len(parts), kept=0)
    G, P, st = T.join([x[0][0] for x in L]); D = np.full(len(G), -1, np.int16); F = np.full(3 * len(G), np.nan, np.float32)
    for ((a, d), t, g), s in zip(L, st): D[s:s + len(d)] = d; u, f = np.unique(t, return_index=True); k = u < 3 * len(a) - 1; F[u[k] + 3 * s] = g[f][k]
    i = T.decision_points(G); low = np.nan_to_num(G, nan=999) < T.LOW; isdp = np.zeros(len(G), bool); isdp[i] = True
    c = dict(G=G, P=P, D=D, i=i, low=low, ev=T.events(G, isdp), y=low[i + 1] | low[i + 2], nP=len(L))
    return c, F, dict(people=len(parts), kept=len(L), fiveMinuteBinsFilled=round(float((~np.isnan(F)).sum() / (~np.isnan(G)).sum() / 3), 3))


# ---------- the frozen models ----------
def models():
    import torch, torch.nn as nn
    f = lambda n: os.path.join(HERE, 'results', n); J = json.load(open(f('frozen-models.json'))); plan = open(os.path.join(HERE, 'docs', 'CONFIRMATION_PLAN.md')).read()
    assert sha(f('frozen-models-gru.npz')) == J['gruSha256'] and sha(f('frozen-larger-gru.npz')) in plan; dev = 'cuda' if torch.cuda.is_available() else 'cpu'

    class M(nn.Module):
        def __init__(s): super().__init__(); s.r = nn.GRU(1, 64, batch_first=True); s.o = nn.Linear(64, 1)
        def forward(s, x): return s.o(s.r(x)[0][:, -1])[:, 0]
    fill = lambda m, n: (m.load_state_dict({k: torch.tensor(v) for k, v in np.load(f(n)).items()}), m.to(dev).eval())[1]; small, big = fill(M(), 'frozen-models-gru.npz'), fill(R.net(), 'frozen-larger-gru.npz')
    lin = lambda q, X: T.sig(q['intercept'] + X @ np.array(q['coef']))

    def predict(c, F):
        X = T.features(c['G'], c['i']).astype(float); q = torch.tensor(((X[:, T.H::-1] - 140) / 50).copy(), dtype=torch.float32)[..., None]
        with torch.no_grad(): g = np.concatenate([torch.sigmoid(small(x.to(dev))).cpu().numpy() for x in q.split(200000)])
        return dict(two=lin(J['twoNumber'], T.two(X)), logistic=lin(J['logistic'], X), gru=g, big=R.predict(big, c['G'], F, c['i']))
    return predict


# ---------- scoring: counts per person, then bootstrap, then pooling two ways ----------
def counts(c, V):
    X = T.features(c['G'], c['i']); P, nP = c['P'], c['nP']; p = P[c['i']]; al = np.zeros(len(c['G']), bool); by = lambda v: np.bincount(p, v, nP)
    def fixed(m): al[:] = False; al[c['i']] = m; return T.judge(al, c['ev'], c['low'], P, nP)[:2]
    V = dict(V, ruleMatched=X[:, 1] - 2 * X[:, 0]); cur = {a: T.curve(c, s, np.unique(np.quantile(s, 1 - np.geomspace(.0005, .5, 90)))[::-1]) for a, s in V.items()}
    z = dict(N=np.bincount(p, minlength=nP), E=np.bincount(P[c['ev']], minlength=nP), Y=by(c['y']), S={a: by(V[a]) for a in ARMS if a in V}, cur=cur, fixed={**{f'alarm{q}': fixed(X[:, 0] < q) for q in ALARMS}, 'rule': fixed(2 * X[:, 0] - X[:, 1] < 70)}, part={})
    # parts of the lows (<54, night, 30 min notice): cut-off = the smallest whose false alerts do not exceed those of the 80 mg/dL alarm, as in transport.explore
    G, ev, low = c['G'], c['ev'], c['low']; mn = T.midnight(c); deep = np.array([np.nanmin(G[e:e + 1 + np.argmax(~low[e:e + 97])]) < 54 for e in ev], bool); night = (((ev - mn[P[ev]]) % T.DAY) / 4 < 6) & (mn[P[ev]] >= 0); target = z['fixed']['alarm80'][1].sum()
    for a, s in {**{a: V[a] for a in V if a != 'logistic'}, 'alarm80': -X[:, 0], 'rule': -(2 * X[:, 0] - X[:, 1])}.items():
        cut = {'alarm80': -80 + 1e-3, 'rule': -70 + 1e-3}.get(a)
        if cut is None: cut = next((t for t in np.sort(np.quantile(s, 1 - np.geomspace(.002, .4, 120))) if fixed(s >= t)[1].sum() <= target), np.inf)
        fixed(s >= cut); h30 = al[ev - 2] | al[ev - 3] | al[ev - 4]; h15 = h30 | al[ev - 1]; one = np.ones(len(ev), bool)
        for n, hit, sel in (('notice30', h30, one), ('below54', h15, deep), ('night', h15, night)): z['part'].setdefault(n, {})[a] = (np.bincount(P[ev][sel & hit], minlength=nP), np.bincount(P[ev][sel], minlength=nP))
    return z


def draws(z, seed, who=None, B=500, alarms=ALARMS):
    """Row 0 is the estimate, the others are samples of whole people."""
    k = slice(None) if who is None else who; N, E = z['N'][k], z['E'][k]; W = np.vstack([np.ones(len(N)), T.boot(len(N), B, seed)]); Nb, Eb = W @ N, W @ E; sh = lambda v: (W @ v[0][k] / Eb, W @ v[1][k] / Nb * T.DAY)
    d = dict(lows=int(E.sum()), points=int(N.sum()), people=len(N), fixed={a: sh(v) for a, v in z['fixed'].items()}, match={}, oe={a: W @ z['Y'][k] / (W @ s[k]) for a, s in z['S'].items()}, part={})
    cur = {a: (W @ K[k], W @ F[k]) for a, (K, F) in z['cur'].items()}
    for q in alarms: d['match'][q] = {a: np.array([T.at_burden(K[b], F[b], Eb[b], Nb[b], d['fixed'][f'alarm{q}'][1][b]) for b in range(B + 1)]) for a, (K, F) in cur.items()}
    for n, L in z['part'].items(): d['part'][n] = dict(lows=int(L['alarm80'][1][k].sum()), **{a: W @ h[k] / np.maximum(W @ e[k], 1) for a, (h, e) in L.items()})
    return d


def both(L, w):
    """Two poolings: REML with Hartung-Knapp, and people resampled within each cohort with cohorts weighted by w."""
    w = np.array(w, float); r = R.pool(L) if len(L) > 2 else None; return dict(meta=r, bootstrap=R.one(sum(a * b for a, b in zip(w, L)) / w.sum()))


def tests(D):
    """D: draws of the cohorts that enter the pooled analysis. Verdicts exactly as registered; both poolings must agree."""
    lows, time = [d['lows'] for d in D], [d['points'] for d in D]; m = lambda a, b=None, q=80: both([d['match'][q][a] - (d['fixed'][f'alarm{q}'][0] if b is None else d['match'][q][b]) for d in D], lows)
    ok = lambda r, f: r['meta'] is not None and all(bool(f(x['est'], *x['ci'])) for x in (r['meta'], r['bootstrap'])); say = lambda v: 'confirmed' if v else 'not confirmed'
    c = both([d['fixed']['rule'][0] - d['fixed']['alarm80'][0] for d in D], lows); f = both([d['fixed']['rule'][1] - d['fixed']['alarm80'][1] for d in D], time); two = m('two'); small, big = m('gru', 'two'), m('big', 'two'); near = lambda r: ok(r, lambda e, lo, hi: hi < .05)
    return dict(rule=dict(caughtGain=c, falseChange=f, verdict=say(ok(c, lambda e, lo, hi: lo > 0) and ok(f, lambda e, lo, hi: e <= 0 and hi <= .25))),
                two=dict(gain=two, verdict=say(ok(two, lambda e, lo, hi: e >= .05 and lo > 0))),
                deep=dict(plannedMinusTwo=small, largerMinusTwo=big, planned=say(near(small)), larger=say(near(big)), claim='no useful advantage of deep learning' if near(small) and near(big) else 'no useful advantage of the planned network only' if near(small) else 'not confirmed'))


def report(D):
    inc = [k for k, d in D.items() if d['people'] >= 10 and d['lows'] >= 50]; L = [D[k] for k in inc]; lows = [d['lows'] for d in L]; g = lambda f, w=lows: both([f(d) for d in L], w); J = dict(pooledCohorts=inc, tests=tests(L))
    J['risks'] = {a: {k: dict(R.one(d['oe'][a]), within=bool(.8 <= d['oe'][a][0] <= 1.25)) for k, d in D.items()} for a in ARMS if a in L[0]['oe']}
    J['alarms'] = {str(q): dict(caught=g(lambda d: d['fixed'][f'alarm{q}'][0]), false24=g(lambda d: d['fixed'][f'alarm{q}'][1], [d['points'] for d in L]), **{a: g(lambda d: d['match'][q][a] - d['fixed'][f'alarm{q}'][0]) for a in L[0]['match'][q]}) for q in ALARMS}
    J['ruleFixed'] = dict(caught=g(lambda d: d['fixed']['rule'][0]), false24=g(lambda d: d['fixed']['rule'][1], [d['points'] for d in L]))
    J['parts'] = {n: dict(lows={k: d['part'][n]['lows'] for k, d in D.items()}, alarm80=both([d['part'][n]['alarm80'] for d in L], [d['part'][n]['lows'] for d in L]), **{a: both([d['part'][n][a] - d['part'][n]['alarm80'] for d in L], [d['part'][n]['lows'] for d in L]) for a in L[0]['part'][n] if a not in ('lows', 'alarm80')}) for n in L[0]['part']}
    J['leaveOneOut'] = {k: {t: {a: (v if isinstance(v, str) else v['bootstrap']) for a, v in r.items()} for t, r in tests([D[q] for q in inc if q != k]).items()} for k in inc} if len(inc) > 3 else None
    J['cohorts'] = {k: dict(people=d['people'], lows=d['lows'], days=round(d['points'] / T.DAY), **{f'{a}{n}': R.one(d['fixed'][a][j]) for a in ('alarm80', 'rule') for j, n in enumerate(('Caught', 'False24'))}, **{f'{a}Gain': R.one(d['match'][80][a] - d['fixed']['alarm80'][0]) for a in d['match'][80]}, **{f'{a}MinusTwo': R.one(d['match'][80][a] - d['match'][80]['two']) for a in ('gru', 'big')}) for k, d in D.items()}
    return J


def analyse(data, clip=False):
    from sklearn.metrics import roc_auc_score
    predict = models(); D, flow = {}, {}
    for n, (k, parts) in enumerate(data.items()):
        c, F, flow[k] = build(parts, clip)
        if c is None or not len(c['ev']): continue
        V = predict(c, F); D[k] = draws(counts(c, V), n + 1); flow[k]['auroc'] = {a: round(float(roc_auc_score(c['y'], V[a])), 4) for a in V}; print(k, flow[k], flush=True)
    return dict(report(D), flow=flow, leakageFlags=[f'{k}:{a}' for k, f in flow.items() for a, v in f.get('auroc', {}).items() if v > .99])


# ---------- steps ----------
def fetch(where):
    os.makedirs(where, exist_ok=True); got = {}
    for k, (n, u, want) in SOURCE.items():
        f = os.path.join(where, n)
        if not os.path.exists(f):
            with urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'Mozilla/5.0 research-client'}), timeout=300) as r, open(f + '.part', 'wb') as o:
                while b := r.read(1 << 20): o.write(b)
            os.replace(f + '.part', f)
        if want: h, v = want.split(':'); assert sha(f, h) == v, k + ': checksum differs from the published one'
        got[k] = dict(bytes=os.path.getsize(f), sha256=sha(f), matchesPublished=bool(want)); print(k, got[k], flush=True)
    json.dump(got, open(os.path.join(where, 'checksums.json'), 'w'), indent=1)


def check(where):
    """Structure only. Nothing here says how low or high anyone's glucose was."""
    for k, (n, _, _) in SOURCE.items():
        d, lost = read(k, os.path.join(where, n)); step = np.concatenate([np.diff(np.unique(t)) for t, _ in d.values()]) * 5; g = np.concatenate([v[1] for v in d.values()]); unit = g / MMOL * 10 if k in ('T1D-UOM', 'BrisT1D') else g
        print(k, json.dumps(dict(people=len(d), readings=len(g), daysPerPersonMedian=float(np.median([len(np.unique(t // 288)) for t, _ in d.values()])), steps={str(m): round(float((step == m).mean()), 3) for m in (5, 10, 15)}, unreadableCells=lost, offSensorGrid=round(float((np.abs(unit - np.round(unit)) > .02).mean()), 4), sameBin=round(1 - len(step) / max(1, len(g) - len(d)), 4))), flush=True)


def run(where, out):
    assert not os.path.exists(out), out + ' exists: the confirmation is run once'
    git = lambda *a: subprocess.run(['git', '-C', HERE, *a], capture_output=True, text=True).stdout.strip(); assert not git('status', '--porcelain', '--', 'scripts', 'docs', 'results'), 'commit the code first'
    data = {k: read(k, os.path.join(where, SOURCE[k][0]))[0] for k in COHORTS}
    J = dict(registration='https://osf.io/96wap', plan=sha(os.path.join(HERE, 'docs', 'CONFIRMATION_PLAN.md')), update=sha(os.path.join(HERE, 'docs', 'CONFIRMATION_UPDATE.md')), commit=git('rev-parse', 'HEAD'), sources=json.load(open(os.path.join(where, 'checksums.json'))), **analyse(data))
    J['outOfRangeKept'] = {k: v for k, v in analyse(data, True).items() if k in ('tests', 'risks')}; json.dump(J, open(out, 'w'), indent=1); print(json.dumps(J['tests'], indent=1)); print('saved', out)


def stage1(work):
    """Stage 1 cohorts with their leave-one-cohort-out predictions (made by models that never saw the cohort)."""
    C = T.load(work); out = {}
    for k in R.POOL: p = np.load(os.path.join(work, f'pred_{k}.npz')); out[k] = counts(C[k], dict(gru=p['gru'], logistic=p['logistic'], big=np.load(os.path.join(work, 'five', f'pred_{k}.npz'))['big'], two=two_loco(C, k))); print(k, flush=True)
    return out


def two_loco(C, k, memo={}):
    from sklearn.linear_model import LogisticRegression
    if not memo: rng = np.random.default_rng(1); memo.update({q: (T.features(c['G'], c['i'][j]), c['y'][j]) for q, c in C.items() if q != 'ShanghaiT2D' for j in [T.sample(c, rng)]})
    tr = [q for q in memo if q != k]; return LogisticRegression(C=1e3, max_iter=5000).fit(T.two(np.concatenate([memo[q][0] for q in tr])), np.concatenate([memo[q][1] for q in tr])).predict_proba(T.two(T.features(C[k]['G'], C[k]['i'])))[:, 1]


def selftest():
    import pandas as pd
    e = np.random.default_rng(1).normal(0, 1, 501); e = (e - e.mean()) / e.std(); e[0] = 0
    def D(rule=.09, false=-.15, two=.16, gru=0., big=.02, se=.004):
        v = lambda x: x + se * e; return [dict(lows=100, points=9600, people=20, fixed={'alarm80': (v(.7) * 0 + .7, np.full(501, .9)), 'rule': (v(.7 + rule + .001 * (-1) ** k), v(.9 + false + .001 * (-1) ** k))}, match={80: dict(two=np.full(501, .7) + v(two + .001 * (-1) ** k), gru=np.full(501, .7) + v(two + .001 * (-1) ** k) + gru + .001 * e * (-1) ** k, big=np.full(501, .7) + v(two + .001 * (-1) ** k) + big + .001 * e * (-1) ** k)}) for k in range(4)]
    r = tests(D()); assert (r['rule']['verdict'], r['two']['verdict'], r['deep']['claim']) == ('confirmed', 'confirmed', 'no useful advantage of deep learning'), r
    assert tests(D(rule=0))['rule']['verdict'] == 'not confirmed' and tests(D(false=.02))['rule']['verdict'] == 'not confirmed' and tests(D(two=.045))['two']['verdict'] == 'not confirmed' and tests(D(two=.055))['two']['verdict'] == 'confirmed'
    assert tests(D(big=.06))['deep']['claim'] == 'no useful advantage of the planned network only' and tests(D(gru=.06))['deep']['claim'] == 'not confirmed'
    d = D(); d[0]['fixed']['rule'] = (d[0]['fixed']['rule'][0] - .3, d[0]['fixed']['rule'][1]); r = tests(d)['rule']; assert r['caughtGain']['meta']['ci'][0] < 0 and r['verdict'] == 'not confirmed'  # one cohort against the others: the wide pooling decides
    a = np.array([100., 300.]); assert np.isclose(both([np.full(501, .1), np.full(501, .3)], a)['bootstrap']['est'], .25)
    want = pd.to_datetime(['2024-02-03 00:05', '2024-02-03 00:10', '2024-02-14 00:00']).to_numpy('datetime64[s]').astype(np.int64)
    for q in (['02/03/2024 00:05:00', '02/03/2024 00:10:00', '02/14/2024 00:00:00'], ['03/02/2024 00:05', '03/02/2024 00:10', '14/02/2024 00:00'], ['2024-02-03 00:05:00', '2024-02-03T00:10:00', '2024-02-14 00:00:00']): assert (clock(pd.Series(q)) == want).all(), q
    q = pd.Series([f'{d:02d}/01/2024 {h:02d}:00' for d in range(1, 13) for h in range(24)]); assert (np.diff(clock(q)) == 3600).all()  # both orders read it; only day first runs without jumps
    print('selftest ok')


def rehearse(raw, work, tmp):
    """The whole path on Stage 1 people written in the four published layouts, and the scoring against the published Stage 1 results."""
    import pandas as pd
    os.makedirs(tmp); like = dict(zip(COHORTS, ('DDATSHR', 'HUPA-UCM', 'ShanghaiT1D', 'SHD'))); z = zipfile.ZipFile(raw); L = []
    for d in pd.read_csv(z.open('MDB_5min_sampling_raw.csv'), usecols=['ts', 'PtID', 'GlucoseCGM', 'Database'], chunksize=4_000_000): L.append(d[d.Database.isin(like.values())])
    d = pd.concat(L); d['GlucoseCGM'] = pd.to_numeric(d.GlucoseCGM, errors='coerce'); d = d.dropna(subset=['ts', 'GlucoseCGM']); d['t'] = pd.to_datetime(d.ts, format='mixed'); who = {k: sorted(d[d.Database == s].PtID.astype(str).unique()) for k, s in like.items()}; path = {k: os.path.join(tmp, SOURCE[k][0]) for k in COHORTS}
    part = lambda k: [(n + 1, q) for n, p in enumerate(who[k]) for q in [d[(d.Database == like[k]) & (d.PtID.astype(str) == p)]]]
    with zipfile.ZipFile(path['AZT1D'], 'w') as o: [o.writestr(f'AZT1D 2025/CGM Records/Subject {n:03d}/Subject {n:03d}.csv', pd.DataFrame(dict(EventDateTime=q.t.dt.strftime('%Y-%m-%d %H:%M:%S'), Basal=0, CGM=q.GlucoseCGM)).to_csv(index=False)) for n, q in part('AZT1D')]
    with zipfile.ZipFile(path['T1D-UOM'], 'w') as o: [o.writestr(f'x/Glucose Data/UoMGlucose{n:04d}.csv', pd.DataFrame(dict(bg_ts=q.t.dt.strftime('%m/%d/%Y %H:%M:%S'), value=(q.GlucoseCGM.where(q.GlucoseCGM != 401, 400) / MMOL).round(1))).to_csv(index=False)) for n, q in part('T1D-UOM')]
    with zipfile.ZipFile(path['BrisT1D'], 'w') as o: [o.writestr(f'd/device_data/processed_state/P{n:02d}.csv', pd.DataFrame(dict(timestamp=q.t.dt.strftime('%Y-%m-%d %H:%M:%S'), bg=(q.GlucoseCGM.where(q.GlucoseCGM != 401, 400) / MMOL).round(1), device='x')).to_csv(index=False)) for n, q in part('BrisT1D')]
    pd.concat([pd.DataFrame(dict(id=f'P{n:03d}', elapsed_ms_from_enrollment_midnight=(q.t - q.t.min().normalize()) // pd.Timedelta('1ms'), cgm=q.GlucoseCGM)) for n, q in part('MealTime')]).to_parquet(path['MealTime'])
    check(tmp); data = {k: read(k, path[k])[0] for k in COHORTS}; S = T.load(work)
    for k in COHORTS:
        c, F, _ = build(data[k]); s = S[like[k]]; G, five = s['G'], np.load(os.path.join(work, 'five', like[k] + '.npz'))['F']
        if k in ('AZT1D', 'MealTime'): assert np.array_equal(c['G'], G, equal_nan=True) and np.array_equal(c['P'], s['P']) and np.array_equal(c['D'], s['D']) and np.array_equal(F, five, equal_nan=True), k; print(k, 'layout: identical to', like[k], 'in Stage 1')
        else: assert len(c['G']) == len(G) and np.nanmax(np.abs(c['G'] - np.minimum(G, 400))) < 1 and np.array_equal(np.isnan(c['G']), np.isnan(G)), k; print(k, 'layout: same as', like[k], 'to the rounding of 0.1 mmol/L; lows', len(c['ev']), 'and', len(s['ev']))
    J = analyse(data); json.dump(J, open(os.path.join(tmp, 'rehearsal.json'), 'w'), indent=1); analyse(data, True)
    D = {k: draws(z, 1) for k, z in stage1(work).items()}; Q = json.load(open(os.path.join(HERE, 'results', 'robustness.json'))); X = json.load(open(os.path.join(HERE, 'results', 'transport-extra.json'))); L = list(D.values()); same = lambda a, b: np.allclose([a['est'], *a['ci']], [b['est'], *b['ci']], atol=1e-9); t = tests(L); n = 0
    for q in ALARMS:
        for a in ('two', 'gru', 'logistic'): assert same(R.pool([d['match'][q][a] - d['fixed'][f'alarm{q}'][0] for d in L]), Q['comparator'][f'alarm{q}'][a]), (q, a); n += 1
        assert same(R.pool([d['match'][q]['ruleMatched'] - d['fixed'][f'alarm{q}'][0] for d in L]), Q['comparator'][f'alarm{q}']['rule']); n += 1
    for a, b in ((t['deep']['largerMinusTwo']['meta'], Q['larger']['minusTwo']), (t['rule']['caughtGain']['meta'], X['fixed']['fall70']['caughtGain']), (t['rule']['falseChange']['meta'], X['fixed']['fall70']['falseChange'])): assert same(a, b), (a, b); n += 1
    for a, b in (('two', 'twoNumber'), ('gru', 'gru'), ('ruleMatched', 'project15')):
        for p in ('notice30', 'below54', 'night'): assert same(R.pool([d['part'][p][a] - d['part'][p]['alarm80'] for d in L]), dict(X['pooled'][b][p], est=X['pooled'][b][p]['gain'])), (a, p); n += 1
    mix = both([D[k]['match'][80]['two'] - D[k]['fixed']['alarm80'][0] for k in R.ABROAD], [D[k]['lows'] for k in R.ABROAD])['bootstrap']; assert same(mix, Q['abroad']['together']['two']); print(n + 1, 'published Stage 1 estimates with their intervals reproduced exactly')


def power(work, out, reps=1000, sizes=(25, 17, 20, 28)):
    """If Stage 2 is like Stage 1: four cohorts drawn at random, with as many people as the four new ones have."""
    Z = stage1(work); rng = np.random.default_rng(1); n = dict(rule=0, two=0, planned=0, larger=0); bs = dict(rule=0, two=0, planned=0, larger=0); done = 0
    for r in range(reps):
        D = [draws(Z[k], q + 1, rng.choice(len(Z[k]['N']), min(s, len(Z[k]['N'])), replace=False), 200, (80,)) for q, (k, s) in enumerate(zip(rng.permutation(R.POOL)[:4], sizes))]
        if min(d['lows'] for d in D) < 50: continue
        t = tests(D); done += 1; n['rule'] += t['rule']['verdict'] == 'confirmed'; n['two'] += t['two']['verdict'] == 'confirmed'; n['planned'] += t['deep']['planned'] == 'confirmed'; n['larger'] += t['deep']['larger'] == 'confirmed'
        b = lambda x: (x['bootstrap']['est'], *x['bootstrap']['ci']); c, f, g = b(t['rule']['caughtGain']), b(t['rule']['falseChange']), b(t['two']['gain']); bs['rule'] += c[1] > 0 and f[0] <= 0 and f[2] <= .25; bs['two'] += g[0] >= .05 and g[1] > 0; bs['planned'] += b(t['deep']['plannedMinusTwo'])[2] < .05; bs['larger'] += b(t['deep']['largerMinusTwo'])[2] < .05
    J = dict(draws=done, people=list(sizes), confirmed={k: round(v / done, 3) for k, v in n.items()}, bootstrapAlone={k: round(v / done, 3) for k, v in bs.items()}); json.dump(J, open(out, 'w'), indent=1); print(json.dumps(J))


if __name__ == '__main__': a = sys.argv[1:]; dict(selftest=selftest, rehearse=rehearse, power=power, fetch=fetch, check=check, run=run)[a[0]](*a[1:])
