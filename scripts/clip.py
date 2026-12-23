#!/usr/bin/env python3
"""Does dropping readings outside 39-401 mg/dL (the analysis plan's rule) change the main result?
  python3 -I scripts/clip.py <MDB_5min_sampling_raw.zip> results/frozen-models.json results/clip.json
Only RT-CGM has a meaningful number of readings below 39 (1.9% of its readings below 70). It is scored twice with the same final two-number model:
readings dropped, as planned, or set to the nearest limit, as the app does. Exploratory; reads downloaded data, so run it with -I."""
import sys, os, json, zipfile, numpy as np, pandas as pd
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import transport as T
out = {}
z=zipfile.ZipFile(sys.argv[1]); m=json.load(open(sys.argv[2]))['twoNumber']; parts={}
for d in pd.read_csv(z.open('MDB_5min_sampling_raw.csv'),usecols=['ts','PtID','GlucoseCGM','Database'],chunksize=4_000_000):
    d=d[d.Database=='RT-CGM']
    if not len(d): continue
    d['GlucoseCGM']=pd.to_numeric(d.GlucoseCGM,errors='coerce'); d=d.dropna(subset=['GlucoseCGM','ts']); t=pd.to_datetime(d.ts,format='mixed').to_numpy('datetime64[s]').astype(np.int64)
    for p,ix in d.groupby('PtID').indices.items(): parts.setdefault(str(p),[]).append((np.round(t[ix]/300).astype(np.int64),d.GlucoseCGM.to_numpy(np.float32)[ix]))
P0={p:(np.concatenate([x[0] for x in L]),np.concatenate([x[1] for x in L])) for p,L in sorted(parts.items())}
for name,f in (('dropped',lambda g:g),('clipped',lambda g:np.clip(g,39,401))):
    A=[]
    for p,(t,g) in P0.items():
        r=T.slots(t,f(g))
        if r is not None and len(T.decision_points(r[0]))>=288: A.append(r[0])
    G,P,_=T.join(A); i=T.decision_points(G); isdp=np.zeros(len(G),bool); isdp[i]=True; ev=T.events(G,isdp); low=np.nan_to_num(G,nan=999)<70; n=len(A)
    now,pr=G[i],G[i-1]; s=T.sig(m['intercept']+m['coef'][0]*now/100+m['coef'][1]*np.log(now)+m['coef'][2]*(now-pr)/10+m['coef'][3]*now*(now-pr)/1000)
    def J(k): a=np.zeros(len(G),bool); a[i[k]]=True; c,fa,_=T.judge(a,ev,low,P,n); return c.sum()/len(ev),fa.sum()/(len(i)/96)
    c80,f80=J(now<80); lo,hi=0,1
    for _ in range(30):
        q=(lo+hi)/2; (lo,hi)=(q,hi) if J(s>=q)[1]>f80 else (lo,q)
    c2,f2=J(s>=hi); y=low[i+1]|low[i+2]
    out[name]=dict(people=n,lows=len(ev),alarm80=round(c80,4),false24=round(f80,4),two=round(c2,4),gain=round(c2-c80,4),oe=round(float(y.sum()/s.sum()),3))
print(json.dumps(out,indent=1)); json.dump(out,open(sys.argv[3],'w'),indent=1)
