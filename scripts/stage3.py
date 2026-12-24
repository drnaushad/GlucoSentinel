#!/usr/bin/env python3
"""Stage 3: registered test of the own-record risk in four unopened studies (docs/OWN_RECORD_CONFIRMATION.md).
  python3 -I scripts/stage3.py selftest <empty dir>                       invented files in the MetaboNet layout
  python3 -I scripts/stage3.py freeze   <Stage 1 work dir>                second set of constants, from people outside the Jaeb Center (done once)
  python3 -I scripts/stage3.py rehearse <Stage 1 work dir> <empty dir>    Stage 1 data written in that layout must give the known answers
  python3 -I scripts/stage3.py power    <Stage 1 work dir> <data/confirm> results/stage3-power.json
  python3 -I scripts/stage3.py check    <dir with the parquet files>        structure only: people, readings, spacing, units; no lows, no results
  python3 -I scripts/stage3.py run      <dir> <registration URL> results/stage3.json    once; refuses if the file exists
The data are MetaboNet version 1.3 (metabo-net.org), one parquet file per study, downloaded by hand after registration. Definitions and statistics come from transport.py, confirm.py and own.py, not edited."""
import sys, os, re, json, glob, itertools, subprocess, site
if site.getusersitepackages() not in sys.path: sys.path.insert(next((n for n, p in enumerate(sys.path) if p.endswith('site-packages')), len(sys.path)), site.getusersitepackages())
import numpy as np, pandas as pd, pyarrow.parquet as pq
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, os.path.join(HERE, 'scripts'))
import transport as T, confirm as C, robust as R, own as W
PLAN, MODEL, SECOND = (os.path.join(HERE, *p) for p in (('docs', 'OWN_RECORD_CONFIRMATION.md'), ('results', 'frozen-own-record.json'), ('results', 'frozen-own-record-outside.json')))
OUTSIDE = ['D1NAMO', 'DDATSHR', 'HUPA-UCM', 'ShanghaiT1D', 'T1GDUJA']  # Stage 1 type 1 cohorts not run by the Jaeb Center
COHORTS = dict(Loop='loop', IOBP2='iobp2', FLAIR='flair', DCLP5='dclp5')  # found in the file name; the source_file column must say the same


def read(name, where):
    """One study -> {person: (5-minute slot, mg/dL)}. Only the person, time and glucose columns are read."""
    F = [f for f in sorted(glob.glob(os.path.join(where, '*.parquet'))) if COHORTS[name] in os.path.basename(f).lower()]; parts = [f for f in F if re.search(r'part_?\d', f, re.I)]; assert F and (len(F) == 1 or (len(parts) == len(F) == 8)), f'{name}: need one file (or all eight parts), found {len(F)}'
    info, L, who = dict(files={os.path.basename(f): C.sha(f) for f in F}, rows=0, noGlucose=0, badTime=0), [], {}
    for f in F:
        for b in pq.ParquetFile(f).iter_batches(4_000_000, columns=['id', 'date', 'CGM', 'source_file']):
            d = b.to_pandas(); info['rows'] += len(d); src = {str(x).lower() for x in d['source_file'].dropna().unique()}; assert all(COHORTS[name] in x for x in src), f'{name}: file holds {src}'
            g = pd.to_numeric(d['CGM'], errors='coerce'); info['noGlucose'] += int(g.isna().sum()); d, g = d[g.notna()], g[g.notna()]; t = pd.to_datetime(d['date'], utc=True, errors='coerce', **({} if pd.api.types.is_datetime64_any_dtype(d['date']) else dict(format='ISO8601')))
            ok = (t.notna() & d['id'].notna()).to_numpy(); info['badTime'] += int((~ok).sum()); c, u = pd.factorize(d['id'][ok]); m = np.array([who.setdefault(str(x), len(who)) for x in u], np.int64); L.append((m[c], t[ok].dt.tz_localize(None).to_numpy('datetime64[s]').astype(np.int64), g[ok].to_numpy(np.float64)))
    p, t, g = (np.concatenate([x[k] for x in L]) for k in range(3)); assert info['badTime'] <= .001 * len(t), f"{name}: {info['badTime']} times cannot be read"; assert 80 < np.median(g) < 300, name + ': not mg/dL'
    whole = g == np.round(g); info['wholeNumbers'] = round(float(whole.mean()), 5); info['neverSeenFrom100To199'] = int(100 - len(np.unique(np.round(g[(g >= 99.5) & (g < 199.5)]))))
    if name == 'Loop': g = np.round(g)  # stored in mmol/L by the study; sensors report whole mg/dL, and a 70 that comes back as 69.9996 would count as low
    g = np.where((g >= 38) & (g < 39), 39, np.where((g > 401) & (g <= 402), 401, g)); info['outOfRangeDropped'] = int(((g < 39) | (g > 401)).sum())
    names = list(who); o = np.lexsort((t, p)); p, t, g = p[o], t[o], g[o]; st = np.r_[np.flatnonzero(np.r_[True, p[1:] != p[:-1]]), len(p)]
    return {names[p[a]]: (np.round(t[a:b] / 300).astype(np.int64), g[a:b].astype(np.float32)) for a, b in zip(st[:-1], st[1:])}, info


def plus1(P): return {k: (t, np.where((g >= 40) & (g < 400), g + 1, g).astype(np.float32)) for k, (t, g) in P.items()}


# ---------- the three tests ----------
def model(f): J = json.load(open(f)); q = J['twoNumber']; return dict(base=np.r_[q['intercept'], q['coef']], k=J['k'], w=np.array([J['a'], J['b'], J['c']]))
def cohort(parts): c = C.build(parts)[0]; c['_x'] = T.two(T.features(c['G'], c['i']).astype(float)); return c


def people(c, m, B=500, seed=1):
    """Spread of each person's own observed/expected; the same people for both models (at least 5 lows expected by the two-number risk)."""
    two, own, M = W.apply(c, m); use, _ = W.ready(c, M); p, y, nP = c['P'][c['i']][use], c['y'][use].astype(float), c['nP']; Y, E = np.bincount(p, y, nP), [np.bincount(p, s[use], nP) for s in (two, own)]; k = E[0] >= 5
    L = [np.log((Y[k] + .5) / (e[k] + .5)) for e in E]; wt = np.vstack([np.ones(k.sum()), T.boot(int(k.sum()), B, seed)]); n = wt.sum(1); sd = [np.sqrt(np.maximum(wt @ v ** 2 / n - (wt @ v / n) ** 2, 0)) for v in L]; return int(k.sum()), sd


def score(c, m): d = W.judge(c, m); d['n5'], d['sd'] = people(c, m); return d


def verdict(D):
    inside = lambda d, n: C_LO <= d[n]['oe']['est'] <= C_HI; L = list(D.values()); x = [np.log(d['raw']['own'][0]) for d in L]; r = T.reml([v[0] for v in x], [np.var(v[1:]) for v in x]); boot = R.one(np.exp(sum(d['lows'] * v for d, v in zip(L, x)) / sum(d['lows'] for d in L)))
    avg = dict(reml=dict(est=float(np.exp(r['est'])), ci=np.exp(r['ci']).tolist(), pi=np.exp(r['pi']).tolist()), bootstrap=boot); spoilt = [k for k, d in D.items() if inside(d, 'two') and not inside(d, 'own')]; n = sum(inside(d, 'own') for d in L); within = all(a['ci'][0] >= C_LO and a['ci'][1] <= C_HI for a in avg.values())
    sp = C.both([d['sd'][1] - d['sd'][0] for d in L], [d['n5'] for d in L]); gain = C.both([d['raw']['own'][1] - d['raw']['two'][1] for d in L], [d['lows'] for d in L]); both = lambda q, f: all(bool(f(a['ci'])) for a in (q['meta'], q['bootstrap'])); say = lambda v: 'confirmed' if v else 'not confirmed'
    v = dict(average=say(n >= 3 and not spoilt and within), people=say(both(sp, lambda c: c[1] < 0)), lows=say(both(gain, lambda c: c[0] > -MARGIN))); return dict(verdicts=v, appMayUseIt=set(v.values()) == {'confirmed'}, cohortsWithin=n, spoilt=spoilt, average=avg, spreadChange=sp, lowsCaughtChange=gain)
C_LO, C_HI, MARGIN = W.LO, W.HI, .03  # 3 points keep 80% of the two-number gain of about 15 over an 80 mg/dL alarm


def clean(D): return {k: {a: ([round(float(x[0]), 4) for x in b] if a == 'sd' else b) for a, b in d.items() if a != 'raw'} for k, d in D.items()}


# ---------- steps ----------
def write(where, name, parts, cut=False):
    """People -> parquet in the MetaboNet layout, with the quirks seen or possible there. parts: {id: (seconds, mg/dL)}"""
    L = []
    for p, (t, g) in parts.items():
        t, g = np.asarray(t, np.int64), np.asarray(g, float); u = np.arange(t.min(), t.max() + 1, 300); v = np.full(len(u), np.nan); v[(t - t.min()) // 300] = g; L.append(pd.DataFrame(dict(id=p, date=pd.to_datetime(u, unit='s'), CGM=v)))  # full grid, empty rows for gaps
    d = pd.concat(L, ignore_index=True); d['insulin'] = .1; d['source_file'] = dict(FLAIR='Flair').get(name, name)
    if name == 'Loop': d['CGM'] = np.floor(np.round(d['CGM'] / 18.0182, 4) * 18.018) if cut else np.round(d['CGM'] / C.MMOL, 4) * 18.018
    if name == 'IOBP2': d['date'] = d['date'].dt.strftime('%Y-%m-%d %H:%M:%S')
    if name == 'FLAIR': d['date'] = d['date'].dt.tz_localize('UTC'); d['id'] = d['id'].astype(int)
    if name == 'DCLP5': d['CGM'] = d['CGM'].replace({39: 40, 401: 400})
    if name != 'Loop': return d.to_parquet(os.path.join(where, name + '.parquet'), index=False)
    for j, k in enumerate(np.array_split(np.arange(len(d)), 8)): d.iloc[k].to_parquet(os.path.join(where, f'Loop_Part{j + 1}_of_8.parquet'), index=False)  # cuts through people


def selftest(where):
    assert not os.listdir(where), 'use an empty directory'; rng = np.random.default_rng(1)
    for name in COHORTS:
        P = {str(k): (1_600_000_000 // 86400 * 86400 + 300 * np.arange(900), np.clip(np.round(110 + 80 * np.sin(np.arange(900) / 40 + k) + rng.normal(0, 4, 900)), 39, 401)) for k in range(4)}; P['3'][1][5:9] = 401; P['2'] = tuple(np.delete(x, slice(50, 90)) for x in P['2']); write(where, name, P); Q, info = read(name, where); assert set(P) == set(Q)
        for k in P: t, g = Q[k]; assert (t == P[k][0] // 300).all() and np.abs(g - P[k][1]).max() < (1.01 if name == 'DCLP5' else .01), name; assert ((g < 70) == (P[k][1] < 70)).all()
        print(name, {a: b for a, b in info.items() if a != 'files'})
    d = pd.read_parquet(os.path.join(where, 'DCLP5.parquet')); d['source_file'] = 'DCLP3'; d.to_parquet(os.path.join(where, 'DCLP5.parquet'))
    try: read('DCLP5', where)
    except AssertionError as e: print('wrong study refused:', e)
    else: raise SystemExit('a file from another study was accepted')
    print('selftest passed: every reading, gap, low and time read back')


def stage1(work): C1 = T.load(work); [c.update(_x=T.two(T.features(c['G'], c['i']).astype(float))) for c in C1.values()]; return C1


def freeze(work):
    assert not os.path.exists(SECOND), 'already frozen'; C1 = stage1(work); rng = np.random.default_rng(1)
    for c in C1.values(): c['_s'] = T.sample(c, rng)
    m = W.train(C1, OUTSIDE); json.dump(dict(status='frozen before registration; second model for people who may have joined several Jaeb trials', trainedOn=OUTSIDE, people=int(sum(C1[k]['nP'] for k in OUTSIDE)), twoNumber=dict(intercept=m['base'][0], coef=m['base'][1:].tolist()), k=m['k'], a=m['w'][0], b=m['w'][1], c=m['w'][2]), open(SECOND, 'w'), indent=1); print(open(SECOND).read(), C.sha(SECOND))


def rehearse(work, where):
    """Through the files as directly; then the worst case for Loop: every value cut to a whole number after 18.018, and the +1 answer to it."""
    assert not os.listdir(where), 'use an empty directory'; C1, m, D = stage1(work), model(MODEL), {}
    for name, k in zip(COHORTS, ('PEDAP', 'SENCE', 'DDATSHR', 'CITY')):
        c = C1[k]; P = {}
        for p in range(min(c['nP'], 40)):
            j = np.flatnonzero((c['P'] == p) & ~np.isnan(c['G']))
            if len(j): P[str(p)] = ((3 * (j - np.flatnonzero(c['P'] == p)[0]) + 96 * 3 * 18000) * 300, c['G'][j])
        F = score(cohort({a: (b[0] // 300, b[1].astype(np.float32)) for a, b in P.items()}), m); write(where, name, P); D[name] = score(cohort(read(name, where)[0]), m)
        assert abs(D[name]['own']['oe']['est'] - F['own']['oe']['est']) < .002 and D[name]['lows'] == F['lows'], (name, D[name]['own']['oe'], F['own']['oe']); print(name, 'from', k, D[name]['people'], 'people', D[name]['lows'], 'lows: same through the files as directly')
        if name == 'Loop':
            [os.remove(f) for f in glob.glob(os.path.join(where, 'Loop*'))]; write(where, name, P, cut=True); Q, info = read(name, where)
            for w, q in (('as sent', P), ('cut to whole numbers', Q), ('cut, plus 1', plus1(Q))): e = F if q is P else score(cohort(q), m); print('  ', w, dict(lows=e['lows'], two=round(e['two']['oe']['est'], 3), own=round(e['own']['oe']['est'], 3), change=round(float(e['raw']['own'][1][0] - e['raw']['two'][1][0]), 4)), '' if q is P else f"never seen from 100 to 199: {info['neverSeenFrom100To199']}")
    print(json.dumps(verdict(D)['verdicts']), '(rehearsal on Stage 1 data, not a result)')


def power(work, conf, out):
    C1, m, D = stage1(work), model(MODEL), {}; J = json.load(open(os.path.join(HERE, 'results', 'own-record.json')))
    for k in J['set1']['cohorts']: D[k] = score(C1[k], m)
    for k in C.COHORTS: D[k] = score(cohort(C.read(k, os.path.join(conf, C.SOURCE[k][0]))[0]), m)
    big = [k for k in D if D[k]['people'] >= 100]; f = lambda names: (lambda S: dict(sets=len(S), **{t: round(float(np.mean([s['verdicts'][t] == 'confirmed' for s in S])), 3) for t in ('average', 'people', 'lows')}, lowsAtTwoPoints=round(float(np.mean([min(a['ci'][0] for a in (s['lowsCaughtChange']['meta'], s['lowsCaughtChange']['bootstrap'])) > -.02 for s in S])), 3), all=round(float(np.mean([s['appMayUseIt'] for s in S])), 3)))([verdict({k: D[k] for k in q}) for q in itertools.combinations(names, 4)])
    r = dict(note='share of all sets of 4 opened cohorts that would pass; most of these cohorts trained the model, so this is optimistic', all15=f(list(D)), atLeast100People=dict(cohorts=big, **f(big))); json.dump(r, open(out, 'w'), indent=1); print(json.dumps(r, indent=1))


def check(where):
    for k in COHORTS:
        P, info = read(k, where); n = np.array([len(t) for t, _ in P.values()]); gap = np.concatenate([np.diff(np.unique(t)) for t, _ in P.values()]); print(k, dict(info, people=len(P), readings=int(n.sum()), medianMinutesBetweenReadings=float(np.median(gap)) * 5, peopleWithAWeek=int(sum(t.max() - t.min() >= 7 * 288 for t, _ in P.values()))), flush=True)


def run(where, url, out):
    assert re.fullmatch(r'https://osf\.io/[a-z0-9]{5}/?', url), 'give the public registration first'; assert not os.path.exists(out), out + ' exists: this test is run once'
    git = lambda *a: subprocess.run(['git', '-C', HERE, *a], capture_output=True, text=True).stdout.strip(); assert not git('status', '--porcelain', '--', 'scripts', 'docs', 'results'), 'commit the code first'; plan = open(PLAN).read(); assert C.sha(MODEL) in plan and C.sha(SECOND) in plan and C.sha(os.path.abspath(__file__)) in open(os.path.join(HERE, 'docs', 'STAGE3_HASHES.md')).read()
    J = dict(registration=url, plan=C.sha(PLAN), commit=git('rev-parse', 'HEAD'), files={}); data = {}; main = model(MODEL)
    for k in COHORTS:
        P, J['files'][k] = read(k, where); data[k] = cohort(P); J['files'][k].update(people=len(P), kept=data[k]['nP'])
        if k == 'Loop': more = cohort(plus1(P))
    for n, f in (('main', MODEL), ('outsideJaeb', SECOND)): D = {k: score(c, model(f)) for k, c in data.items()}; J[n] = dict(verdict(D), cohorts=clean(D)); M = D if n == 'main' else M
    D = dict(M, Loop=score(more, main)); J['loopPlusOne'] = dict(verdict(D), cohorts=clean({'Loop': D['Loop']})); J['withoutLoop'] = verdict({k: d for k, d in M.items() if k != 'Loop'})
    J['loopWasCut'] = J['files']['Loop']['wholeNumbers'] == 1; J['appMayUseIt'] = J['main']['appMayUseIt'] and (J['loopPlusOne']['appMayUseIt'] or not J['loopWasCut'])
    json.dump(J, open(out, 'w'), indent=1); print(json.dumps({**{n: J[n]['verdicts'] for n in ('main', 'outsideJaeb', 'loopPlusOne', 'withoutLoop')}, 'appMayUseIt': J['appMayUseIt']}, indent=1)); print('saved', out)


if __name__ == '__main__': {'selftest': selftest, 'freeze': freeze, 'rehearse': rehearse, 'power': power, 'check': check, 'run': run}[sys.argv[1]](*sys.argv[2:])
