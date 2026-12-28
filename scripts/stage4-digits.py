"""The Stage 4 results without rounding. results/stage4.json keeps 4 decimals, and rounding 0.0335 again gave 3.4 points where the value is 3.346, so 3.3.
Not a new test: same predictions, same scoring, same draws. It stops if any value differs from the registered file by more than its rounding.
  python3 -I scripts/stage4-digits.py data/stage4 results/stage4-digits.json"""
import sys, os, json
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, os.path.join(HERE, 'scripts'))
import stage4 as Q, numpy as np

Q.ci = lambda v: [float(x) for x in (v[0], *np.nanpercentile(v[1:], [2.5, 97.5]))]
froz, own = Q.C.models(), Q.S.model(Q.S.MODEL)
J = Q.score({k: Q.predict(*Q.build(Q.read(k, sys.argv[1])[0]), froz, own) for k in Q.SETS}, full=False)['main']


def same(a, b, at=''):
    if isinstance(a, dict): assert a.keys() == b.keys(), at; [same(a[k], b[k], f'{at}/{k}') for k in a]
    elif isinstance(a, list): assert len(a) == len(b), at; [same(x, y, at) for x, y in zip(a, b)]
    elif isinstance(a, float): assert abs(a - b) <= 5.1e-5, (at, a, b)
    else: assert a == b, (at, a, b)


same(J, json.load(open(os.path.join(HERE, 'results', 'stage4.json')))['main'])
json.dump(dict(what='results/stage4.json main, unrounded; not a new test', main=J), open(sys.argv[2], 'w'), indent=1); print('same as the registered file; gain', J['gainOverLine'])
