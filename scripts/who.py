"""Who was studied: one row of totals per cohort (age, sex, ethnic group, insulin delivery, sensor, glucose in the first 42 days). Descriptive only: no model, no lows caught.
Same people as in the analysis; medians are over people. What the files do not say is null, never guessed.
  python3 -I scripts/who.py selftest
  python3 -I scripts/who.py table results/who.json
  python3 -I scripts/who.py run data/diadata/work data/confirm data/stage3 data/stage4 data/stage5 results/who.json"""
import sys, os, io, glob, json, zipfile, collections
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, os.path.join(HERE, 'scripts'))
import stage4 as Q, stage5 as V, numpy as np, pandas as pd, pyarrow.parquet as pq
T, C, S = Q.T, Q.C, Q.S
STAGE1 = ['CITY', 'DDATSHR', 'DLCP3', 'HUPA-UCM', 'PEDAP', 'RBG', 'RT-CGM', 'SENCE', 'SHD', 'ShanghaiT1D', 'WISDM']
WANT = ['age', 'gender', 'ethnicity', 'cgm_device', 'insulin_delivery_modality']


def white(e):
    e = str(e).strip().lower()
    return None if e in ('', 'nan', 'none', '<na>') or 'unknown' in e else e in ('white', 'white non-hispanic')


def sex(g): g = str(g).strip().lower(); return 'F' if g[:1] == 'f' or g == 'woman' else 'M' if g[:1] == 'm' else 'X' if g.startswith(('non-', 'nonb')) else None


def glucose(G, P, n):
    """Per person: share of readings below 70 and 54, mean, coefficient of variation, days of readings."""
    out = []
    for p in range(n): g = G[P == p]; g = g[~np.isnan(g)].astype(float); out.append((np.mean(g < 70), np.mean(g < 54), g.mean(), g.std() / g.mean(), len(g) / T.DAY))
    return np.array(out)


def row(stage, gl, who=None):
    """who: list of dicts, one per person, with any of WANT."""
    q = lambda v, d: [round(float(x), d) for x in np.percentile(v, [50, 25, 75])]; n = len(gl); who = who or [{}] * n; assert len(who) == n, (len(who), n)
    age = pd.to_numeric(pd.Series([w.get('age') for w in who], dtype=object), errors='coerce').dropna(); s = [x for x in (sex(w.get('gender')) for w in who) if x]; e = [x for x in (white(w.get('ethnicity')) for w in who) if x is not None]
    count = lambda k: dict(collections.Counter(str(w[k]) for w in who if w.get(k) not in (None, '') and w[k] == w[k] and str(w[k]) != '<NA>').most_common())
    return dict(stage=stage, people=n, days=q(gl[:, 4], 0), age=dict(known=len(age), median=q(age, 1), range=[float(age.min()), float(age.max())]) if len(age) else None, female=dict(known=len(s), n=s.count('F')) if s else None, whiteNonHispanic=dict(known=len(e), n=sum(e)) if e else None,
                delivery=count('insulin_delivery_modality') or None, sensor=count('cgm_device') or None, below70=q(100 * gl[:, 0], 2), below54=q(100 * gl[:, 1], 2), mean=q(gl[:, 2], 0), cv=q(100 * gl[:, 3], 1))


def kept(parts): return [p for p, (t, g) in sorted(parts.items()) if (lambda r: r is not None and len(T.decision_points(r[0])) >= 288)(T.slots(t, g))]


def about(f, ids):
    """First known value per person of the descriptive columns."""
    have = [c for c in WANT + ['insulin_delivery_device'] if c in pq.ParquetFile(f).schema_arrow.names]; A = pq.read_table(f, columns=['id', *have]).to_pandas(); A['id'] = A['id'].astype(str); return A.groupby('id').first().reindex(ids).astype(object).to_dict('records')


def run(work, conf, st3, st4, st5, out):
    J = {}; C1 = T.load(work)
    for k in STAGE1:
        c = C1[k]; J[k] = row(1, glucose(c['G'], c['P'], c['nP']), [dict(age=x['age'], gender=x['sex'], ethnicity='hispanic' if x['eth'] == 'Hispanic or Latino' else x['race']) for x in c['info']])
    for k in C.COHORTS:
        f = os.path.join(conf, C.SOURCE[k][0]); parts = C.read(k, f)[0]; c = C.build(parts)[0]; ids = kept(parts); who = None
        if k == 'MealTime': who = about(f, ids)
        if k == 'BrisT1D': z = zipfile.ZipFile(f); d = pd.read_csv(io.BytesIO(z.read([n for n in z.namelist() if n.endswith('demographic_data.csv') and '__MACOSX' not in n][0])), dtype=str, encoding='cp1252'); d.columns = ['p', 'age', 'gender', 'ethnicity', 'years']; d = {str(int(float(str(x['p']).strip('P ')))): dict(age=x['age'], gender=x['gender']) for x in d.to_dict('records')}; who = [d.get(str(int(p.strip('P'))), {}) for p in ids]  # ethnicity is free text there: not grouped
        J[k] = row(2, glucose(c['G'], c['P'], c['nP']), who)
    for k in Q.STAGE3:
        f = [x for x in glob.glob(os.path.join(st3, '*.parquet')) if S.COHORTS[k] in os.path.basename(x).lower()][0]; parts = S.read(k, st3)[0]; c = C.build(parts)[0]; J[k] = row(3, glucose(c['G'], c['P'], c['nP']), about(f, kept(parts)))
    froz, own = C.models(), S.model(S.MODEL)
    for k in Q.SETS:
        parts = Q.read(k, st4)[0]; c, F = Q.build(parts); z = Q.predict(c, F, froz, own); n = int(z['P'].max()) + 1; ok = np.bincount(z['P'][z['i'][z['use']]], minlength=n) >= T.DAY; ids = kept(parts); assert len(ids) == n
        who = None if k == 'PhysioCGM' else about([x for x in glob.glob(os.path.join(st4, '*.parquet')) if Q.META[k] in os.path.basename(x).lower()][0], ids); J[k] = row(4, glucose(c['G'], c['P'], n)[ok], who and [w for w, a in zip(who, ok) if a])
    parts = V.read(st5, json.load(open(os.path.join(HERE, 'results', 'stage5-layout.json'))))[0]; c, F = Q.build(parts); z = Q.predict(c, F, froz, own); J['OU-DATASET'] = row(5, glucose(c['G'], c['P'], c['nP'])[np.bincount(z['P'][z['i'][z['use']]], minlength=c['nP']) >= T.DAY])
    json.dump(dict(status='descriptive', cohorts=J), open(out, 'w'), indent=1); print({s: sum(r['people'] for r in J.values() if r['stage'] == s) for s in (1, 2, 3, 4, 5)}); [print(k, json.dumps(r)) for k, r in J.items()]


TRIAL = dict(CITY='Jan 2018 to Nov 2019, US', DLCP3='Jun 2018 to Apr 2019, US', PEDAP='Apr 2021 to Jul 2022, US', RBG='Mar 2015 to Oct 2016, US', SENCE='Jan 2017 to Jun 2019, US', WISDM='Sep 2017 to Sep 2019, US', Loop='Jan 2019 to Apr 2020, US', IOBP2='Mar 2020 to Jan 2022, US',
             FLAIR='Jun 2019 to Apr 2020, US, Germany, Israel, Slovenia', DCLP5='Jun 2019 to Mar 2020, US', CTR3='Aug 2014 to Nov 2015, US, France, Israel, Italy')  # start and completion, ClinicalTrials.gov, read 28 December 2026
TRIAL['RT-CGM'] = 'Dec 2006 to Feb 2009, US'
NAME = dict(DLCP3='DCLP3', RBG='REPLACE-BG', ShanghaiT1D='Shanghai (type 1)', MealTime='Meal Time Study')


def table(f):
    """The rows as markdown, for the supplement."""
    J = json.load(open(f))['cohorts']; pc = lambda x, n: 'not given' if not x else f"{100 * x['n'] / x['known']:.0f}%" + ('' if x['known'] == n else f" of {x['known']}"); L = ['| Cohort | Study period and countries | People | Age, median (range) | Women | Non-Hispanic White | Insulin delivery | Time below 70 mg/dL | Mean glucose, mg/dL |', '| --- ' * 9 + '|']
    for st in (1, 2, 3, 4, 5):
        L.append(f'| **Stage {st}** |' + '  |' * 8)
        for k, r in J.items():
            if r['stage'] != st: continue
            a, n = r['age'], r['people']; age = 'not given' if not a else '60 or older' if k == 'SHD' else f"{int(a['median'][0] + .5)} ({a['range'][0]:.0f} to {a['range'][1]:.0f})" + ('' if a['known'] == n else f" in {a['known']}"); d = r['delivery']; how = 'not given' if not d else ', '.join(f"{'automated' if x == 'AID' else 'pump and sensor'} {m}" for x, m in d.items())
            L.append(f"| {NAME.get(k, k)} | {TRIAL.get(k, 'see Table S14')} | {n} | {age} | {pc(r['female'], n)} | {pc(r['whiteNonHispanic'], n)} | {'automated ' + str(n) if k == 'AZT1D' else how} | {r['below70'][0]:.1f}% | {r['mean'][0]:.0f} |")
    print('\n'.join(L))


def selftest():
    G, P = np.array([60, 100, 100, 100, np.nan, 50, 50, 200, 200], np.float32), np.array([0, 0, 0, 0, 0, 1, 1, 1, 1]); g = glucose(G, P, 2); assert np.allclose(g[:, 0], [.25, .5]) and np.allclose(g[:, 1], [0, .5]) and np.allclose(g[0, 2], 90)
    r = row(1, g, [dict(age='30', gender='Female', ethnicity='White'), dict(age='', gender='male', ethnicity='White, Hispanic/Latino')]); assert r['age']['known'] == 1 and r['female'] == dict(known=2, n=1) and r['whiteNonHispanic'] == dict(known=2, n=1) and r['delivery'] is None
    assert white(None) is None and white('Unknown/not reported') is None and row(1, g)['age'] is None and sex('Non-binary') == 'X' and sex(None) is None and sex('nan') is None; print('selftest passed')


if __name__ == '__main__': selftest() if sys.argv[1] == 'selftest' else table(sys.argv[2]) if sys.argv[1] == 'table' else run(*sys.argv[2:8])
