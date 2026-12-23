#!/usr/bin/env python3
"""ShanghaiT1DM / ShanghaiT2DM (Zhao et al., Sci Data 2023, doi:10.1038/s41597-023-01940-7; figshare
doi:10.6084/m9.figshare.20444397, CC BY 4.0) -> one time,glucose CSV per record + cohort.json (aggregate covariates).

Only CGM is exported. Insulin, meals, CBG and ketones are left out on purpose: they are recorded around events and
can leak the outcome (provenance audit). Needs pandas, openpyxl, xlrd. Usage:
  python3 -I scripts/shanghai-to-csv.py <unzipped dataset dir> <out dir>
"""
import glob, json, os, sys
import pandas as pd

src, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
cohort = {}
num = lambda v: float(v) if pd.notna(pd.to_numeric(v, errors='coerce')) else None  # '/' = missing
for summ in glob.glob(os.path.join(src, '**', 'Shanghai_T*DM_Summary.xlsx'), recursive=True):
    s = pd.read_excel(summ)
    col = lambda k: next(c for c in s.columns if c.lower().startswith(k))
    for _, r in s.iterrows():
        cohort[str(r[col('patient number')]).strip()] = {
            'type': str(r[col('type of diabetes')]).strip(), 'sex': 'F' if r[col('gender')] == 1 else 'M',
            'age': num(r[col('age')]), 'duration': num(r[col('duration')]), 'hba1c': num(r[col('hba1c')])}

n = 0
for f in sorted(glob.glob(os.path.join(src, '**', 'Shanghai_T*DM', '*.xls*'), recursive=True)):
    rec = os.path.basename(f).rsplit('.', 1)[0]
    if rec.startswith('~$'):
        continue  # Excel lock file
    d = pd.read_excel(f)
    cgm = next(c for c in d.columns if str(c).upper().startswith('CGM'))
    d = d[['Date', cgm]].dropna()
    d = d[pd.to_numeric(d[cgm], errors='coerce') > 0]
    d['Date'] = pd.to_datetime(d['Date']).dt.strftime('%Y-%m-%dT%H:%M:%S')
    d.columns = ['time', 'glucose']
    d.to_csv(os.path.join(out, rec + '.csv'), index=False)
    cohort.setdefault(rec, {})['patient'] = rec.split('_')[0]
    n += 1
json.dump(cohort, open(os.path.join(out, 'cohort.json'), 'w'), indent=1)
print(f'{n} records -> {out}')
