#!/usr/bin/env python3
"""Does the two-number risk in the app hold in every group of people? Exploratory, Stage 1 data only.

  python3 -P scripts/equity.py <Stage 1 work dir> results/equity.json

Each cohort is predicted by a two-number model trained on the others. Groups, bootstrap and definitions come from transport.py (registered, not edited).
Observed/expected 1.00 = right; below 1 = risks too high; above 1 = risks too low, the unsafe side."""
import sys, os, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import transport as T, confirm as K
work, out = sys.argv[1:]; C = T.load(work); keep = {k: c for k, c in C.items() if k != 'ShanghaiT2D'}
J = T.subgroups(C, {k: dict(logistic=K.two_loco(C, k)) for k in keep}); known = {g: sum(v['patients'] for k, v in J.items() if k.startswith(g + ':')) for g in ('age', 'sex', 'race')}
json.dump(dict(status='exploratory', model='two-number, leave-one-cohort-out', people=sum(c['nP'] for c in keep.values()), known=known, alertAt=.1, groups=J), open(out, 'w'), indent=1, ensure_ascii=False)
for k, v in J.items(): print(k, v['patients'], 'O/E', [round(x, 2) for x in (v['oe']['est'], *v['oe']['ci'])], 'caught', [round(x, 2) for x in (v['caught']['est'], *v['caught']['ci'])], 'false', [round(x, 2) for x in (v['false24']['est'], *v['false24']['ci'])])
