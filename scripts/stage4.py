#!/usr/bin/env python3
"""Stage 4: one test of the larger network with the person's own record in four unopened sets (docs/STAGE4_PLAN.md).
  python3 -I scripts/stage4.py selftest <empty dir>                                         invented files and invented readings
  python3 -I scripts/stage4.py rehearse <data/stage3> <data/confirm> <Stage 1 work> <empty dir> [<benchmark cache>]   opened data in the new layouts; not a result
  python3 -I scripts/stage4.py check    <dir>                                               structure only: people, readings, spacing; no lows, no results
  python3 -I scripts/stage4.py run      <dir> <Stage 1 work> <data/confirm> <data/stage3> <registration URL> results/stage4.json   once; refuses if the file exists
<dir> holds CTR3, OhioT1DM and SIESTA (parquet, metabo-net.org) and the ten c?s??_raw.zip of PhysioCGM. A set whose file is absent is left out and named.
Definitions and statistics come from transport.py, robust.py, confirm.py, own.py, stage3.py and benchmark.py, not edited. Nothing is fitted."""
import sys, os, re, io, json, glob, zipfile, subprocess, site
if site.getusersitepackages() not in sys.path: sys.path.insert(next((n for n, p in enumerate(sys.path) if p.endswith('site-packages')), len(sys.path)), site.getusersitepackages())
import numpy as np, pandas as pd
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, os.path.join(HERE, 'scripts'))
import transport as T, robust as R, confirm as C, own as W, stage3 as S, benchmark as M
PLAN = os.path.join(HERE, 'docs', 'STAGE4_PLAN.md'); STAGE3 = list(S.COHORTS); META = dict(CTR3='ctr3', OhioT1DM='ohio', SIESTA='siesta'); S.COHORTS.update(META); SETS = [*META, 'PhysioCGM']
ARMS, AHEAD, DRAWS, GAIN, NEED = ['lineTuned', 'two', 'own', 'big', 'ownBig'], 10, 2000, .05, 40
EVENT, TIME, VALUE = 'Event Type', 'Timestamp (YYYY-MM-DDThh:mm:ss)', 'Glucose Value (mg/dL)'


# ---------- reading: {person: (5-minute slot, mg/dL)} ----------
def physio(where):
    """Dexcom export inside each person's zip. Only the event, time and glucose columns are read; Low and High are kept as 39 and 401."""
    F = sorted(glob.glob(os.path.join(where, 'c[12]s0[1-5]_raw.zip'))); assert len(F) == 10, f'PhysioCGM: need ten zips, found {len(F)}'; out, info = {}, dict(files={}, rows=0, noGlucose=0, badTime=0)
    for f in F:
        z = zipfile.ZipFile(f); n = [x for x in z.namelist() if re.search(r'(^|/)cgm[^/]*\.csv$', x, re.I) and '__MACOSX' not in x]; assert len(n) == 1, f'{os.path.basename(f)}: {len(n)} glucose files'
        raw = z.read(n[0]); info['files'][os.path.basename(f)] = C.hashlib.sha256(raw).hexdigest(); d = pd.read_csv(io.BytesIO(raw), dtype=str, encoding='utf-8-sig', usecols=[EVENT, TIME, VALUE]); d = d[d[EVENT] == 'EGV']; info['rows'] += len(d)
        g = pd.to_numeric(d[VALUE].str.strip().replace({'Low': '39', 'High': '401'}), errors='coerce'); t = pd.to_datetime(d[TIME].str.strip(), format='ISO8601', errors='coerce'); info['noGlucose'] += int(g.isna().sum()); info['badTime'] += int((t.isna() & g.notna()).sum()); ok = (g.notna() & t.notna()).to_numpy()
        s = t[ok].to_numpy('datetime64[s]').astype(np.int64); o = np.argsort(s, kind='stable'); out[os.path.basename(f)[:5]] = (np.round(s[o] / 300).astype(np.int64), g[ok].to_numpy(np.float32)[o])
    assert info['badTime'] <= .001 * info['rows'], 'PhysioCGM: times cannot be read'; assert 80 < np.median(np.concatenate([g for _, g in out.values()])) < 300, 'PhysioCGM: not mg/dL'; return out, info


def there(k, where): return bool(glob.glob(os.path.join(where, 'c[12]s0[1-5]_raw.zip'))) if k == 'PhysioCGM' else any(META[k] in os.path.basename(f).lower() for f in glob.glob(os.path.join(where, '*.parquet')))
def read(k, where): return physio(where) if k == 'PhysioCGM' else S.read(k, where)


# ---------- the frozen model and what it is compared with ----------
def predict(c, F, froz, own):
    """Scores at every decision point; `use` marks those that count (from day 8, at least 288 earlier points)."""
    c['_x'] = T.two(T.features(c['G'], c['i']).astype(float)); _, o, n = W.apply(c, own); p = froz(c, F); z = {q: c[q] for q in ('G', 'P', 'i', 'low', 'ev', 'y')}
    z.update(use=W.ready(c, n)[0], s_two=p['two'], s_big=p['big'], s_own=o, s_lineTuned=-M.line(c['G'], c['i'], AHEAD)); z['s_ownBig'] = M.nofit(z, 'big'); return z


# ---------- copies ----------
def runs(c, F): return M.prints(F, c['P']), M.prints(c['G'], c['P'], 16, 1)
def opened(work, conf, st3):
    for k, c in T.load(work).items():
        if k != 'ShanghaiT2D': yield runs(c, np.load(os.path.join(work, 'five', f'{k}.npz'))['F'])  # type 2, never used for a model here
    for k in C.COHORTS: yield runs(*build(C.read(k, os.path.join(conf, C.SOURCE[k][0]))[0]))
    for k in STAGE3: yield runs(*build(S.read(k, st3)[0]))


def copies(new, old):
    """new: {set: (c, F)}. -> {set: positions to leave out}: sharing readings with an opened cohort, or the shorter of two new records that share."""
    H, who, size = ([], []), [], []
    for k, (c, F) in new.items():
        for L, (h, p) in zip(H, runs(c, F)): L.append((h, p.astype(np.int64) + len(who)))
        who += [(k, j) for j in range(c['nP'])]; size += np.bincount(c['P'][~np.isnan(c['G'])], minlength=c['nP']).tolist()
    n = len(who); H = [tuple(np.concatenate([x[z] for x in L]) for z in (0, 1)) for L in H]; seen = [np.unique(h) for h, _ in H]; at, bad = n, set()
    for q in old:
        for w, (h, p) in enumerate(q):
            k = np.isin(h, seen[w]); u, _ = M.pairs(np.r_[H[w][0], h[k]], np.r_[H[w][1], p[k].astype(np.int64) + at])
            for a, b in u: a, b = sorted((int(a), int(b))); bad |= {a} if b >= n else set()
    for h, p in H:
        for a, b in M.pairs(h, p)[0]: bad.add(int(a if size[a] < size[b] else b))
    out = {k: [] for k in new}; [out[who[j][0]].append(who[j][1]) for j in sorted(bad)]; return out


# ---------- the three tests ----------
def table(z, Q, days=10 ** 6):
    """Counts per person at one set of thresholds. People with less than a day that counts are left out."""
    i0, P = z['i'], z['P']; nP = int(P.max()) + 1; first = np.full(nP, len(P)); j = i0[z['use']]; np.minimum.at(first, P[j], j); use = z['use'] & (i0 < first[P[i0]] + days * T.DAY); i = i0[use]; p = P[i].astype(np.int64); y = z['y'][use].astype(float); ev = z['ev'][np.isin(z['ev'] - 1, i)]; by = lambda v: np.bincount(p, v, nP)
    d = dict(G=z['G'], i=i, ev=ev, low=z['low'], P=P, nP=nP); a = np.zeros(len(P), bool); a[i] = z['G'][i] < 80; o = dict(N=by(np.ones(len(i))), E=np.bincount(P[ev], minlength=nP), Y=by(y), F80=T.judge(a, ev, z['low'], P, nP)[1])
    for m in ARMS:
        s = z['s_' + m][use].astype(float); o['K_' + m], o['F_' + m] = T.curve(d, s, Q[m])
        if m != 'lineTuned': o['e_' + m] = by(s); o['b_' + m] = by((s - y) ** 2)
    return {k: v[o['N'] >= T.DAY] for k, v in o.items()}


def weights(src, B, rng):
    Wt = np.ones((B + 1, len(src)))
    for k in np.unique(src): j = np.flatnonzero(src == k); Wt[1:, j] = rng.multinomial(len(j), np.full(len(j), 1 / len(j)), B)
    return Wt
ci = lambda v: [round(float(x), 4) for x in (v[0], *np.nanpercentile(v[1:], [2.5, 97.5]))]


def tests(o, src, B=DRAWS, seed=1):
    """All people together, one threshold for everyone, at the false alerts of the 80 mg/dL alarm; people resampled within each set."""
    Wt = weights(src, B, np.random.default_rng(seed)); N, E, Y = (Wt @ o[q] for q in 'NEY'); tgt = Wt @ o['F80'] / N * T.DAY; got, at = {}, {}
    for m in ARMS:
        Kb, Fb = Wt @ o['K_' + m], Wt @ o['F_' + m]; f = lambda t: np.array([T.at_burden(Kb[b], Fb[b], E[b], N[b], t[b]) for b in range(B + 1)]); got[m] = f(tgt)
        if B == DRAWS: at[m] = {str(t): ci(f(np.full(B + 1, float(t)))) for t in (1, 2, 3)}
    risk = ARMS[1:]; k = o['e_two'] >= 5; w = Wt[:, k]; n = np.maximum(w.sum(1), 1); oe = {m: Y / (Wt @ o['e_' + m]) for m in risk}; own = {m: (o['Y'][k] + .5) / (o['e_' + m][k] + .5) for m in risk}
    def sd(m): L = np.log(own[m]); return np.sqrt(np.maximum(w @ L ** 2 / n - (w @ L / n) ** 2, 0))
    s = {m: sd(m) for m in risk}; g, a, sp = ci(got['ownBig'] - got['lineTuned']), ci(oe['ownBig']), ci(s['ownBig'] - s['two']); prev = Y / N
    v = dict(warnings=g[0] >= GAIN and g[1] > 0, average=a[1] >= W.LO and a[2] <= W.HI, people=sp[2] < 0)
    return dict(people=len(src), lows=int(o['E'].sum()), days=round(float(o['N'].sum() / T.DAY)), falseAlerts=round(float(tgt[0]), 3), verdicts=v, gainOverLine=g, observedExpected=a, spreadMinusTwo=sp, caught={m: ci(x) for m, x in got.items()}, caughtAtFalseAlertsPerDay=at,
                minus={b: ci(got['ownBig'] - got[b]) for b in ARMS[:-1]}, twoMinusLine=ci(got['two'] - got['lineTuned']), oe={m: ci(x) for m, x in oe.items()}, spread=dict(people=int(k.sum()), **{m: ci(x) for m, x in s.items()}), spreadMinusNetwork=ci(s['ownBig'] - s['big']),
                shareOfPeople={m: dict(within080to125=round(float(((x >= W.LO) & (x <= W.HI)).mean()), 3), halfToDouble=round(float(((x >= .5) & (x <= 2)).mean()), 3)) for m, x in own.items()} if k.any() else None, brierSkill={m: ci(1 - Wt @ o['b_' + m] / N / (prev * (1 - prev))) for m in risk})


def describe(Z, src, tgt):
    """Per method: AUROC, average precision, slope, net benefit against no alert, and warning time at the threshold nearest the 80 mg/dL alarm's false alerts."""
    p, y, S1, at = [], [], {m: [] for m in ARMS}, 0
    for z in Z:
        i = z['i'][z['use']]; q = z['P'][i].astype(np.int64); n = np.bincount(q, minlength=int(z['P'].max()) + 1); ok = n >= T.DAY; pos = np.cumsum(ok) - 1; k = ok[q]; p.append(pos[q[k]] + at); y.append(z['y'][z['use']][k].astype(float)); at += int(ok.sum()); [S1[m].append(z['s_' + m][z['use']][k].astype(float)) for m in ARMS]
    p, y = np.concatenate(p), np.concatenate(y); assert at == len(src); Wt = weights(src, 500, np.random.default_rng(1)); out = {}
    for m in ARMS:
        s = np.concatenate(S1[m]); au, ap = M.rank(p, y, s, Wt, at); r = out[m] = dict(auroc=ci(au), averagePrecision=ci(ap)); best = None
        for t in M.grid(s):
            f, days, lead = 0, 0, []
            for z in Z: a = np.zeros(len(z['G']), bool); u = z['i'][z['use']]; a[u] = z['s_' + m][z['use']] >= t; ev = z['ev'][np.isin(z['ev'] - 1, u)]; _, fa, l = T.judge(a, ev, z['low'], z['P'], int(z['P'].max()) + 1); f += fa.sum(); days += len(u) / T.DAY; lead.append(l)
            if best is None or abs(f / days - tgt) < best[0]: best = (abs(f / days - tgt), float(np.median(np.concatenate(lead))) if sum(map(len, lead)) else None)
        r['medianWarningMinutes'] = best[1]
        if m != 'lineTuned': r['slope'] = round(float(T.recal(T.lgt(s), y)[1]), 3); r['netBenefitPer1000'] = {str(q): ci(1000 * (Wt @ np.bincount(p, (s >= q) * (y - (1 - y) * q / (1 - q)), at)) / (Wt @ np.bincount(p, minlength=at))) for q in (.05, .1, .2, .3)}
    return out


def score(Z, full=True):
    """Z: {set: predictions}. The verdicts, then the same with sets left out."""
    Q = {m: M.grid(np.concatenate([z['s_' + m][z['use']] for z in Z.values()]).astype(float)) for m in ARMS}; tab = {k: table(z, Q) for k, z in Z.items()}; tab = {k: t for k, t in tab.items() if len(t['N'])}
    def on(ks): return tests({q: np.concatenate([tab[k][q] for k in ks]) for q in tab[ks[0]]}, np.repeat(np.arange(len(ks)), [len(tab[k]['N']) for k in ks]))
    ks = list(tab); J = dict(main=on(ks)); n = J['main']['people']; v = J['main']['verdicts']; J['verdict'] = 'no verdict: too few people' if 'CTR3' not in ks or n < NEED else 'confirmed' if all(v.values()) else 'not confirmed'
    if full: J['alone'] = {k: on([k]) for k in ks if tab[k]['E'].sum() >= 20}; J['without'] = {k: on([q for q in ks if q != k]) for k in ks if len(ks) > 1}; J['more'] = describe([Z[k] for k in ks], np.repeat(np.arange(len(ks)), [len(tab[k]['N']) for k in ks]), J['main']['falseAlerts'])
    return J


# ---------- steps ----------
def writePhysio(where, P):
    """Dexcom export in the published folder layout, with an information row on top, a calibration row, both time styles, and Low and High as words."""
    for n, (p, (t, g)) in enumerate(P.items()):
        w = pd.Series(np.round(g).astype(int).astype(str)); w[g < 40] = 'Low'; w[g > 400] = 'High'; ts = pd.Series(pd.to_datetime(np.asarray(t) * 300, unit='s')).dt.strftime('%Y-%m-%dT%H:%M:%S' if n % 2 else '%Y-%m-%d %H:%M:%S')
        d = pd.concat([pd.DataFrame({EVENT: ['Device', 'Calibration'], TIME: ['', ts[0]], VALUE: ['', '55']}), pd.DataFrame({EVENT: 'EGV', TIME: ts, VALUE: w})], ignore_index=True); d.insert(0, 'Index', np.arange(1, len(d) + 1)); name = f'c{n // 5 + 1}s0{n % 5 + 1}'
        with zipfile.ZipFile(os.path.join(where, name + '_raw.zip'), 'w') as z: z.writestr(f'{name}/CGM/cgm.csv', d.to_csv(index=False)); z.writestr(f'__MACOSX/{name}/CGM/._cgm.csv', 'x'); z.writestr(f'{name}/zephyr/a_ECG.csv', 'Time,EcgWaveform\n')


def invent(n, days, rng, lows=1.):
    out = {}
    for k in range(n):
        m = days * 288; x = np.zeros(m); e = rng.normal(0, 1, m)
        for j in range(1, m): x[j] = .985 * x[j - 1] + e[j]
        out[f'{k:02d}'] = (np.arange(m) + 5_300_000, np.clip(np.round(135 - 12 * lows + 9 * x + 18 * np.sin(np.arange(m) / 288 * 2 * np.pi)), 39, 401).astype(np.float32))
    return out


def build(P): c, F, _ = C.build(P); return c, F


def selftest(where):
    assert not os.listdir(where), 'use an empty directory'; rng = np.random.default_rng(4); A = dict(CTR3=invent(30, 20, rng), OhioT1DM=invent(12, 20, rng), SIESTA=invent(5, 28, rng), PhysioCGM=invent(10, 17, rng))
    A['PhysioCGM']['00'][1][3:6] = 401; A['PhysioCGM']['01'][1][9:12] = 39
    for k in META: S.write(where, k, {p: (t * 300, g) for p, (t, g) in A[k].items()})
    writePhysio(where, A['PhysioCGM']); D = {}
    for k in SETS:
        assert there(k, where); P, info = read(k, where); assert len(P) == len(A[k]); D[k] = build(P)
        for (t, g), (u, h) in zip(A[k].values(), P.values()): assert np.array_equal(t, u) and np.array_equal(g, h), k
    os.remove(os.path.join(where, 'c2s05_raw.zip'))
    try: physio(where)
    except AssertionError: pass
    else: raise SystemExit('nine PhysioCGM files were accepted')
    froz, own = C.models(), S.model(S.MODEL); Z = {k: predict(*D[k], froz, own) for k in SETS}
    c, F = D['CTR3']; z = Z['CTR3']; at = int(np.flatnonzero(c['P'] == 0)[1200]); G2, F2 = c['G'].copy(), F.copy(); f = (np.arange(len(G2)) > at) & (c['P'] == 0) & ~np.isnan(G2); G2[f] = np.where(G2[f] > 100, 60, 180); f5 = np.repeat(f, 3) & ~np.isnan(F2); f5[:3 * at + 1] = False; F2[f5] = 90  # everything after one check is changed
    lo = np.nan_to_num(G2, nan=999) < T.LOW; c2 = dict(c, G=G2, low=lo, y=lo[c['i'] + 1] | lo[c['i'] + 2]); z2 = predict(c2, F2, froz, own); k = c['i'] <= at
    for m in ARMS: assert np.allclose(z['s_' + m][k], z2['s_' + m][k], atol=1e-6), m + ' used a later reading'
    assert not np.allclose(z['s_ownBig'][~k], z2['s_ownBig'][~k], atol=1e-3)
    q = z['i'] <= at; s = z['s_big'].astype(float); j = int(np.flatnonzero(q)[-1]); e = np.flatnonzero((z['P'][z['i']] == 0) & (z['i'] <= z['i'][j] - 2)); assert abs(z['s_ownBig'][j] - np.clip(s[j] * (z['y'][e].sum() + 10) / (s[e].sum() + 10), 1e-6, .999)) < 1e-6, 'formula'
    # limits: no difference, a risk twice too high, a real gain
    r = np.random.default_rng(2); same = {k: dict(z, s_ownBig=z['s_big'], s_lineTuned=z['s_big'], s_two=z['s_big']) for k, z in Z.items()}; J = score(same, False); assert J['main']['gainOverLine'] == [0, 0, 0] and J['verdict'] == 'not confirmed'
    high = {k: dict(z, s_ownBig=np.minimum(2.2 * z['s_ownBig'], .99)) for k, z in Z.items()}; h = score(high, False)['main']; assert h['observedExpected'][0] < .8 and not h['verdicts']['average'], h['observedExpected']
    know = {k: dict(z, s_ownBig=np.clip(z['s_ownBig'] * np.where(z['y'], 3, .8), 1e-6, .99)) for k, z in Z.items()}; assert score(know, False)['main']['verdicts']['warnings'], 'a model that knows the outcome must pass test 1'
    assert score({k: Z[k] for k in SETS if k != 'CTR3'}, False)['verdict'].startswith('no verdict')
    twin = {'CTR3': D['CTR3'], 'OhioT1DM': build(dict(list(A['OhioT1DM'].items())[:3] + [('zz', tuple(x[:3000] for x in A['CTR3']['07']))]))}; old = invent(3, 15, rng); old['02'] = tuple(x[500:2500] for x in A['CTR3']['11']); assert copies(twin, [runs(*build(old))]) == {'CTR3': [11], 'OhioT1DM': [3]}
    print('selftest passed: files read back exactly, no later reading used, formula, limits, copies')


def rehearse(st3, conf, work, where, cache=None):
    """IOBP2, FLAIR, AZT1D and BrisT1D people written as the four new sets: the same numbers must come out as without the files, and every person must be found as a copy."""
    assert not os.listdir(where), 'use an empty directory'; froz, own, rng, D, direct = C.models(), S.model(S.MODEL), np.random.default_rng(1), {}, {}
    for k, frm, n, days in (('CTR3', 'IOBP2', 30, 60), ('OhioT1DM', 'FLAIR', 12, 56), ('SIESTA', 'AZT1D', 5, 28), ('PhysioCGM', 'BrisT1D', 10, 17)):
        P = S.read(frm, st3)[0] if frm in ('IOBP2', 'FLAIR') else C.read(frm, os.path.join(conf, C.SOURCE[frm][0]))[0]; full = build(P)
        if cache:  # the benchmark's own stored scores, for the whole cohort
            z, b = predict(*full, froz, own), np.load(os.path.join(cache, frm + '.npz')); assert np.array_equal(z['use'], b['use']); [np.testing.assert_allclose(z['s_' + m], b['s_' + m], atol=2e-5, rtol=1e-4) for m in ('two', 'big', 'own', 'lineTuned')]; print(frm, 'same scores as the benchmark')
        ids = [p for p in sorted(P) if len(P[p][0]) and P[p][0].max() - P[p][0].min() > min(days, 40) * 288 * (.8 if frm == 'AZT1D' else 1)]; ids = [ids[j] for j in sorted(rng.choice(len(ids), n, replace=False))]; Q = {}
        for p in ids: t, g = P[p]; j = t < t.min() + days * 288; t, g = t[j], np.round(g[j]); u, f = np.unique(t, return_index=True); Q[p] = (u, g[f])
        direct[k] = build(Q); writePhysio(where, Q) if k == 'PhysioCGM' else S.write(where, k, {p: (t * 300, g) for p, (t, g) in Q.items()}); D[k] = build(read(k, where)[0]); print(k, 'from', frm, len(Q), 'people', D[k][0]['nP'], 'kept', flush=True)
    a, b = (score({k: predict(*v, froz, own) for k, v in X.items()}, X is D) for X in (D, direct)); short = lambda J: {q: J['main'][q] for q in ('people', 'lows', 'gainOverLine', 'observedExpected', 'spreadMinusTwo')}; print('through the files', short(a)); print('directly         ', short(b)); assert short(a) == short(b)
    json.dumps(a); print({m: {q: v[q] for q in ('auroc', 'medianWarningMinutes')} for m, v in a['more'].items()}); print(a['verdict'], a['main']['verdicts'], '(rehearsal on opened data, not a result)')
    x = copies(D, opened(work, conf, st3)); n = {k: (len(x[k]), D[k][0]['nP']) for k in D}; print('found as copies of opened cohorts:', n); assert all(p == q for p, q in n.values()); print('rehearsal passed')


def check(where):
    for k in SETS:
        if not there(k, where): print(k, 'absent'); continue
        P, info = read(k, where); gap = np.concatenate([np.diff(np.unique(t)) for t, _ in P.values()]); print(k, dict(info, people=len(P), readings=int(sum(len(t) for t, _ in P.values())), medianMinutesBetweenReadings=float(np.median(gap)) * 5, peopleWithAWeek=int(sum(len(t) and t.max() - t.min() >= 7 * 288 for t, _ in P.values()))), flush=True)


def run(where, work, conf, st3, url, out):
    assert re.fullmatch(r'https://osf\.io/[a-z0-9]{5}/?', url), 'give the public registration first'; assert not os.path.exists(out), out + ' exists: this test is run once'
    git = lambda *a: subprocess.run(['git', '-C', HERE, *a], capture_output=True, text=True).stdout.strip(); assert not git('status', '--porcelain', '--', 'scripts', 'docs', 'results'), 'commit the code first'; plan = open(PLAN).read()
    for f in ('stage4', 'benchmark', 'stage3', 'own', 'confirm', 'robust', 'transport'): assert C.sha(os.path.join(HERE, 'scripts', f + '.py')) in plan, f + '.py is not the version in the plan'
    for f in ('frozen-larger-gru.npz', 'frozen-models.json', 'frozen-own-record.json'): assert C.sha(os.path.join(HERE, 'results', f)) in plan, f
    J = dict(registration=url, plan=C.sha(PLAN), commit=git('rev-parse', 'HEAD'), files={}, absent=[k for k in SETS if not there(k, where)]); D = {}
    for k in SETS:
        if k in J['absent']: continue
        P, J['files'][k] = read(k, where); D[k] = build(P); J['files'][k].update(people=len(P), kept=D[k][0]['nP'])
    drop = copies(D, opened(work, conf, st3)); J['leftOutAsCopies'] = {k: len(v) for k, v in drop.items()}; froz, own, Z = C.models(), S.model(S.MODEL), {}
    for k, (c, F) in D.items(): z = predict(c, F, froz, own); z['use'] &= ~np.isin(z['P'][z['i']], drop[k]); Z[k] = z
    Z = {k: z for k, z in Z.items() if z['use'].any()}; J.update(score(Z)); json.dump(J, open(out, 'w'), indent=1); print(J['verdict'], json.dumps(J['main']['verdicts'])); print('saved', out)


if __name__ == '__main__': {'selftest': selftest, 'rehearse': rehearse, 'check': check, 'run': run}[sys.argv[1]](*sys.argv[2:])
