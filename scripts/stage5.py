#!/usr/bin/env python3
"""Stage 5: one test of early notice in one unopened data set, OU-DATASET (docs/STAGE5_PLAN.md).
  python3 -I scripts/stage5.py selftest <empty dir>                                          invented readings and invented files
  python3 -I scripts/stage5.py power <benchmark cache> results/stage5-power.json     opened cohorts only; how often a set this small would pass
Question: at the false alerts of an 80 mg/dL alarm, does the frozen larger network with the person's own record flag more lows at least 30 minutes ahead than a trend alert set for early notice?
  python3 -I scripts/stage5.py rehearse <Stage 1 work> <data/confirm> <data/stage3> <data/stage4> <empty dir>   opened people written as the new files; not a result
  python3 -I scripts/stage5.py look  <dir>                                                   after registration: column names, how full they are, words used; no glucose value
  python3 -I scripts/stage5.py check <dir> <layout.json>                                     people, readings, spacing, unit; no lows, no results
  python3 -I scripts/stage5.py run   <dir> <layout.json> <Stage 1 work> <data/confirm> <data/stage3> <data/stage4> <registration URL> results/stage5.json   once; refuses if the file exists
The files' column names are not known before registration. They go into a small layout file, so no code changes after it:
  {"time": column, or [date column, time column], "glucose": column, "unit": "mg/dL" or "mmol/L", "only": [column, word] or null, "timeFormat": pandas format, or null for ISO 8601, "epoch": "s", "ms" or null, "note": null, or why the number of readings is not the paper's}
Definitions and scores come from transport.py, benchmark.py and stage4.py, not edited. Nothing is fitted."""
import sys, os, re, io, json, glob, subprocess, site
if site.getusersitepackages() not in sys.path: sys.path.insert(next((n for n, p in enumerate(sys.path) if p.endswith('site-packages')), len(sys.path)), site.getusersitepackages())
import numpy as np, pandas as pd
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, os.path.join(HERE, 'scripts'))
import transport as T, benchmark as M, stage4 as F
MODEL, TREND, ARMS, AHEAD = 'ownBig', 'trendEarly', ('ownBig', 'big', 'two', 'trendEarly'), 15  # 15 minutes: chosen in docs/DEPTH_CHECKS.md on Stage 1 cohorts
GAIN, PEOPLE, LOWS, DRAWS = .05, 15, 100, 2000
PLAN, WHOLE, READINGS = os.path.join(HERE, 'docs', 'STAGE5_PLAN.md'), 'OU-DATASET.csv', 269182  # the file of everyone together is not read; number of readings given by the paper
KEYS = {'time', 'glucose', 'unit', 'only', 'timeFormat', 'epoch', 'note'}


# ---------- reading: {person: (5-minute slot, mg/dL)} ----------
def files(where): F = sorted(f for f in glob.glob(os.path.join(where, '*.csv')) if os.path.basename(f) != WHOLE); assert F, 'no files of single people'; return F
def sep(f): h = open(f, encoding='utf-8-sig').readline(); return max(',;\t', key=h.count)
def shape(s): return re.sub('[A-Za-z]', 'a', re.sub('[0-9]', '9', s))


def look(where):
    """What is needed to fill the layout file, and nothing about anyone's glucose: digits are shown as 9, numbers never."""
    seen = {}
    for f in files(where):
        d = pd.read_csv(f, dtype=str, sep=sep(f), encoding='utf-8-sig')
        for c in d:
            v = d[c].dropna().str.strip(); v = v[v != '']; num = pd.to_numeric(v, errors='coerce'); o = seen.setdefault(c, dict(files=0, rows=0, filled=0, numbers=0, words=set(), shapes=set(), above30=0)); o['files'] += 1; o['rows'] += len(d); o['filled'] += len(v); o['numbers'] += int(num.notna().sum()); o['above30'] += int((num > 30).sum())
            w = v[num.isna()].unique(); o['words'] |= set(w[:50]) if not any(re.search('[0-9]', x) for x in w[:50]) else set(); o['shapes'] |= set(map(shape, v[:200:20]))
    for c, o in seen.items(): print(json.dumps(dict(column=c, files=o['files'], rows=o['rows'], filled=o['filled'], numbers=o['numbers'], mostlyAbove30=bool(o['above30'] > .5 * max(o['numbers'], 1)), words=sorted(o['words'])[:20], shapes=sorted(o['shapes'])[:6]), ensure_ascii=False))


def read(where, layout):
    """Only the time, glucose and record-type columns are read. Low and High are kept as 39 and 401; so are numbers just outside that range. mmol/L becomes whole mg/dL, so that a 70 does not come back as 69.99 and count as low."""
    assert set(layout) == KEYS and layout['unit'] in ('mg/dL', 'mmol/L') and layout['epoch'] in ('s', 'ms', None), 'layout file: ' + ', '.join(sorted(KEYS)); out, info = {}, dict(files={}, rows=0, noGlucose=0, badTime=0, outOfRange=0, filesWithoutGlucose=0); only = layout['only']; when = layout['time'] if isinstance(layout['time'], list) else [layout['time']]; need = {*when, layout['glucose'], *(only[:1] if only else [])}
    for f in files(where):
        raw = open(f, 'rb').read(); has = set(pd.read_csv(io.BytesIO(raw), dtype=str, sep=sep(f), encoding='utf-8-sig', nrows=0)); info['filesWithoutGlucose'] += layout['glucose'] not in has; name = os.path.basename(f)[:-4]; info['files'][name] = F.C.hashlib.sha256(raw).hexdigest(); 
        if layout['glucose'] not in has: continue
        d = pd.read_csv(io.BytesIO(raw), dtype=str, sep=sep(f), encoding='utf-8-sig', usecols=sorted(need))
        if only: d = d[d[only[0]].str.strip() == only[1]]
        v = d[layout['glucose']].str.strip().str.replace(',', '.'); word = v.str.lower().map({'low': 39., 'high': 401., 'lo': 39., 'hi': 401.}); g = pd.to_numeric(v, errors='coerce'); g = np.round(g * 18.0182) if layout['unit'] == 'mmol/L' else g; g = g.where(word.isna(), word); info['rows'] += len(d); info['noGlucose'] += int(g.isna().sum())
        w = d[when[0]].str.strip() if len(when) == 1 else d[when[0]].str.strip() + ' ' + d[when[1]].str.strip(); t = pd.to_datetime(pd.to_numeric(w, errors='coerce'), unit=layout['epoch'], errors='coerce') if layout['epoch'] else pd.to_datetime(w, format=layout['timeFormat'] or 'ISO8601', errors='coerce', utc=True).dt.tz_localize(None)
        info['badTime'] += int((t.isna() & g.notna()).sum()); real = g.between(18, 630); info['outOfRange'] += int((g.notna() & ~real).sum()); ok = (real & t.notna()).to_numpy(); s = t[ok].to_numpy('datetime64[s]').astype(np.int64); g = np.clip(g[ok].to_numpy(np.float32), 39, 401); o = np.argsort(s, kind='stable'); out[name] = (np.round(s[o] / 300).astype(np.int64), g[o])
    n = sum(len(g) for _, g in out.values()); info.update(people=len(out), readings=n); assert n, 'no reading found'; assert info['badTime'] <= .001 * n, 'times cannot be read'; assert 80 < np.median(np.concatenate([g for _, g in out.values()])) < 300, 'not in ' + layout['unit']; return out, info


def check(where, layout):
    P, info = read(where, json.load(open(layout))); gap = np.concatenate([np.diff(np.unique(t)) for t, _ in P.values()]); info.pop('files'); print(json.dumps(dict(info, asInPaper=abs(info['readings'] / READINGS - 1) <= .05, medianMinutesBetweenReadings=float(np.median(gap)) * 5, peopleWithTwoWeeks=int(sum(len(t) and t.max() - t.min() >= 14 * 288 for t, _ in P.values())), repeatedInOneSlot=int(sum(len(t) - len(np.unique(t)) for t, _ in P.values())))))


def scores(z):
    z = dict(z); z['s_' + TREND] = -M.line(z['G'].astype(float), z['i'], AHEAD); z.setdefault('s_ownBig', M.nofit(z, 'big')); return z
def grids(L): return {m: M.grid(np.concatenate([z['s_' + m][z['use']] for z in L]).astype(float)) for m in ARMS}


def table(z, Q, days=10 ** 6):
    """Counts per person at one set of cut-offs: points N, lows E, false alerts F80 of the 80 mg/dL alarm; per method false alerts F_ and lows flagged 30 to 60 minutes ahead K_. People with less than a day that counts are left out."""
    i0, P = z['i'], z['P']; nP = int(P.max()) + 1; first = np.full(nP, len(P)); j = i0[z['use']]; np.minimum.at(first, P[j], j); use = z['use'] & (i0 < first[P[i0]] + days * T.DAY); i = i0[use]; ev = z['ev'][np.isin(z['ev'] - 1, i)]; a = np.zeros(len(P), bool)
    def one(on): a[:] = False; a[i] = on; f = T.judge(a, ev, z['low'], P, nP)[1]; return np.bincount(P[ev][a[ev - 2] | a[ev - 3] | a[ev - 4]], minlength=nP), f
    o = dict(N=np.bincount(P[i], minlength=nP), E=np.bincount(P[ev], minlength=nP), F80=one(z['G'][i] < 80)[1])
    for m in ARMS: s = z['s_' + m][use].astype(float); L = [one(s >= t) for t in Q[m]]; o['K_' + m], o['F_' + m] = (np.array([x[q] for x in L]).T for q in (0, 1))
    return {k: v[o['N'] >= T.DAY] for k, v in o.items()}


def test(o, B=DRAWS, seed=1):
    n = len(o['N']); Wt = F.weights(np.zeros(n, int), B, np.random.default_rng(seed)); N, E = Wt @ o['N'], np.maximum(Wt @ o['E'], 1); tgt = Wt @ o['F80'] / N * T.DAY
    got = {m: (lambda K, G: np.array([T.at_burden(K[b], G[b], E[b], N[b], tgt[b]) for b in range(B + 1)]))(Wt @ o['K_' + m], Wt @ o['F_' + m]) for m in ARMS}; g = F.ci(got[MODEL] - got[TREND]); lows = int(o['E'].sum()); ok = got[MODEL][0] - got[TREND][0] >= GAIN and np.percentile(got[MODEL][1:] - got[TREND][1:], 2.5) > 0
    return dict(verdict='no verdict: too little data' if n < PEOPLE or lows < LOWS else 'confirmed' if ok else 'not confirmed', passed=bool(ok), people=n, lows=lows, days=round(float(o['N'].sum() / T.DAY)), falseAlerts=round(float(tgt[0]), 3), gain=g, flagged={m: F.ci(x) for m, x in got.items()}, networkAlone=F.ci(got['big'] - got[TREND]), two=F.ci(got['two'] - got[TREND]))


def power(cache, out, n=500):
    """Draws of 21 people (and fewer) from one opened cohort at a time, 35 scored days each: day 8 to day 42."""
    rng = np.random.default_rng(1); J = dict(note='opened cohorts, where the gain was first seen, so optimistic; each draw comes from one cohort, with replacement if it has fewer people', draws=n, gainNeeded=GAIN, designs={}); names = [k for k in M.STAGE if os.path.exists(os.path.join(cache, k + '.npz'))]; tab = {}
    for k in names:
        z = scores(np.load(os.path.join(cache, k + '.npz'))); tab[k] = {d: table(z, grids([z]), d) for d in (35, 20)}; print(k, len(tab[k][35]['N']), 'people', flush=True)
    for name, m, d, pool in (('21 people, 5 weeks', 21, 35, names), ('21 people, 5 weeks, later cohorts only', 21, 35, [k for k in names if M.STAGE[k] > 1]), ('15 people, 5 weeks', 15, 35, names), ('21 people, 20 days', 21, 20, names)):
        L = []
        for q in range(n): t = tab[pool[q % len(pool)]][d]; c = len(t['N']); j = rng.choice(c, m, replace=c < m); r = test({a: v[j] for a, v in t.items()}, 400, q); L.append((r['verdict'] == 'confirmed', r['gain'][0], r['gain'][1] > 0, r['lows'], r['verdict'][:2] == 'no' and 'little' in r['verdict'], (r['two'][0] >= GAIN) and r['two'][1] > 0))
        A = np.array(L, float); J['designs'][name] = dict(passes=round(A[:, 0].mean(), 3), aboveZero=round(A[:, 2].mean(), 3), gainMiddle95=np.round(np.percentile(A[:, 1], [2.5, 50, 97.5]), 3).tolist(), lowsMiddle95=np.percentile(A[:, 3], [2.5, 50, 97.5]).round().tolist(), noVerdict=round(A[:, 4].mean(), 3), twoReadingsPass=round(A[:, 5].mean(), 3)); print(name, J['designs'][name], flush=True)
    json.dump(J, open(out, 'w'), indent=1)


def opened(work, conf, st3, st4):
    yield from F.opened(work, conf, st3)
    for k in F.SETS: yield F.runs(*F.build(F.read(k, st4)[0]))


def run(where, layout, work, conf, st3, st4, url, out):
    assert re.fullmatch(r'https://osf\.io/[a-z0-9]{5}/?', url), 'give the public registration first'; assert not os.path.exists(out), out + ' exists: this test is run once'
    git = lambda *a: subprocess.run(['git', '-C', HERE, *a], capture_output=True, text=True).stdout.strip(); assert not git('status', '--porcelain', '--', 'scripts', 'docs', 'results'), 'commit the code and the layout first'; assert git('ls-files', '--', os.path.abspath(layout)), 'commit the layout first'; plan = open(PLAN).read(); sha = F.C.sha
    for f in ('stage5', 'stage4', 'benchmark', 'stage3', 'own', 'confirm', 'robust', 'transport'): assert sha(os.path.join(HERE, 'scripts', f + '.py')) in plan, f + '.py is not the version in the plan'
    for f in ('frozen-larger-gru.npz', 'frozen-models.json', 'frozen-own-record.json'): assert sha(os.path.join(HERE, 'results', f)) in plan, f
    L = json.load(open(layout)); P, info = read(where, L); assert L['note'] or abs(info['readings'] / READINGS - 1) <= .05, f"{info['readings']} readings, the paper gives {READINGS}: explain this in public first"; D = F.build(P); drop = F.copies({'OU': D}, opened(work, conf, st3, st4))['OU']
    z = scores(F.predict(*D, F.C.models(), F.S.model(F.S.MODEL))); z['use'] &= ~np.isin(z['P'][z['i']], drop); J = dict(registration=url, plan=sha(PLAN), layout=L, commit=git('rev-parse', 'HEAD'), data=dict(info, kept=D[0]['nP'], leftOutAsCopies=len(drop))); J.update(finish(z)); json.dump(J, open(out, 'w'), indent=1); print(J['verdict'], J['gain']); print('saved', out)


def finish(z):
    J = test(table(z, grids([z]))); d = F.score({'OU': z}); m = d['main']; m.pop('verdicts'); J['describedOnly'] = dict(m, perMethod=d['more']); return J


def rehearse(work, conf, st3, st4, where):
    """Opened people written as the new files: same numbers as without the files, and every one found as a copy, those of Stage 4 too. Not a result."""
    assert not os.listdir(where), 'use an empty directory'; A = {'a' + p: v for p, v in F.C.read('AZT1D', os.path.join(conf, F.C.SOURCE['AZT1D'][0]))[0].items()}; A.update({'s' + p: v for p, v in F.read('SIESTA', st4)[0].items()}); A = {p: (np.asarray(t), np.round(np.asarray(g))) for p, (t, g) in A.items()}
    for p, (t, g) in A.items(): pd.DataFrame(dict(time=pd.Series(pd.to_datetime(t * 300, unit='s')).dt.strftime('%Y-%m-%dT%H:%M:%SZ'), glucose=np.round(g / 18.0182, 2))).to_csv(os.path.join(where, re.sub('[^A-Za-z0-9]', '', p) + '.csv'), index=False)
    P, info = read(where, dict(time='time', glucose='glucose', unit='mmol/L', only=None, timeFormat=None, epoch=None, note=None)); D = F.build(P); zz = [scores(F.predict(*d, F.C.models(), F.S.model(F.S.MODEL))) for d in (D, F.build(A))]; a, b = map(finish, zz); json.dumps(a); print(info['people'], 'people', D[0]['nP'], 'kept;', a['gain'], b['gain'], a['lows'], b['lows']); assert a == b
    n = len(F.copies({'OU': D}, opened(work, conf, st3, st4))['OU']); print('found as copies:', n); assert n == D[0]['nP']; print('rehearsal passed')


def selftest(where):
    assert not os.listdir(where), 'use an empty directory'
    rng = np.random.default_rng(3); D = F.build(F.invent(20, 25, rng)); z = scores(F.predict(*D, F.C.models(), F.S.model(F.S.MODEL))); Q = grids([z]); r = test(table(z, Q), 400); assert r['people'] == 20 and r['lows'] >= LOWS, r
    same = dict(z, s_ownBig=z['s_trendEarly']); s = test(table(same, grids([same])), 400); assert s['gain'] == [0, 0, 0] and s['verdict'] == 'not confirmed'
    i, low = z['i'], z['low']; soon = np.any([low[np.minimum(i + k, len(low) - 1)] for k in (2, 3, 4)], 0); know = dict(z, s_ownBig=np.where(soon, 1, 0) + 1e-3 * z['s_big']); assert test(table(know, grids([know])), 400)['verdict'] == 'confirmed'
    late = dict(z, s_ownBig=np.where(low[np.minimum(i + 1, len(low) - 1)], 1., 0.) + 1e-6 * rng.random(len(i))); assert not test(table(late, grids([late])), 400)['passed'], 'a score that only knows the next 15 minutes gives no early notice'
    few = {k: v[:10] for k, v in table(z, Q).items()}; assert test(few, 200)['verdict'].startswith('no verdict')
    # a separate count, person by person, of lows flagged 30 to 60 minutes ahead and of false alerts at one cut-off
    j = 40; t = Q['trendEarly'][j]; on = np.zeros(len(z['G']), bool); u = z['use']; on[i[u]] = z['s_trendEarly'][u] >= t; k = sum(any(on[e - q] for q in (2, 3, 4)) for e in z['ev'] if e - 1 in set(i[u].tolist())); assert k == table(z, Q)['K_trendEarly'][:, j].sum()
    # files: two invented layouts, with date and time in one column or two, a file without glucose, heart-rate rows between, an empty cell, words, both units and the file of everyone together, which must be ignored
    A = F.invent(16, 30, rng); A['00'][1][3:6] = 401; A['01'][1][9:12] = 39
    for q, lay in enumerate((dict(time=['day', 'clock'], glucose='value', unit='mg/dL', only=['kind', 'cgm'], timeFormat=None, epoch=None, note=None), dict(time='ts', glucose='glu', unit='mmol/L', only=None, timeFormat=None, epoch='ms', note=None))):
        w = os.path.join(where, str(q)); os.mkdir(w); open(os.path.join(w, WHOLE), 'w').write('not,read\n')
        for p, (t, g) in A.items():
            s = np.asarray(t) * 300; v = pd.Series(np.round(g / 18.0182, 4) if q else g.astype(int)).astype(str); v[g < 40] = 'LOW'; v[g > 400] = 'High'
            d = pd.DataFrame({'ts': s * 1000, 'glu': v}) if q else pd.DataFrame(dict(when=pd.Series(pd.to_datetime(s, unit='s')).dt.strftime('%Y-%m-%d %H:%M:%S'), kind='cgm', value=v)); e = d.copy(); e.iloc[:, 0] = d.iloc[:, 0].sample(frac=1, random_state=1).to_numpy()
            if q: e['glu'] = np.nan
            else: e['kind'] = 'heart'; e['value'] = '71'
            d = pd.concat([d, e])
            if not q: d[['day', 'clock']] = d.pop('when').str.split(' ', expand=True).to_numpy()
            d.sample(frac=1, random_state=2).to_csv(os.path.join(w, p + '.csv'), index=False, sep=';' if q else ',')
        if q: pd.DataFrame(dict(ts=[1], steps=[5])).to_csv(os.path.join(w, 'zz.csv'), index=False, sep=';')
        look(w); P, info = read(w, lay); assert info['people'] == 16 and info['filesWithoutGlucose'] == q
        for (t, g), (u, h) in zip(A.values(), P.values()): assert np.array_equal(t, u) and np.array_equal(g, h), 'files are not read back exactly'
        for bad in (dict(lay, unit='mg/dL' if q else 'mmol/L'), {k: v for k, v in lay.items() if k != 'only'}):
            try: read(w, bad)
            except AssertionError: pass
            else: raise SystemExit('a wrong layout was accepted')
        z = scores(F.predict(*F.build(P), F.C.models(), F.S.model(F.S.MODEL))); J = finish(z); json.dumps(J); B = scores(F.predict(*F.build(A), F.C.models(), F.S.model(F.S.MODEL))); assert J['people'] == 16 and np.allclose(J['gain'], finish(B)['gain'], atol=0), (J['gain'], finish(B)['gain'])
    print('selftest passed', r['gain'], r['lows'])


if __name__ == '__main__': {'selftest': selftest, 'power': power, 'look': look, 'check': check, 'run': run, 'rehearse': rehearse}[sys.argv[1]](*sys.argv[2:])
