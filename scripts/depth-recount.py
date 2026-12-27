#!/usr/bin/env python3
"""Independent recount of early notice with plain loops: lows flagged at least 30 min ahead at the false alerts of the 80 mg/dL alarm,
larger network with own record minus the 15-minute trend alert. Shares no code with depth.py, review.py or transport.py. Slow: smaller cohorts only.
  python3 -I scripts/depth-recount.py <benchmark cache>"""
import sys, os, json
import numpy as np
D = sys.argv[1]; J = json.load(open(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'results', 'depth-early.json')))
def count(on,G,P,evs,idx):
    n=len(G); early=0; anyc=0
    for e in evs:
        f=[on[e-k] for k in (1,2,3,4)]; anyc+=any(f); early+=any(f[1:])
    false=0; k=0; al=[t for t in idx if on[t]]
    while k<len(al):
        s=al[k]; last=s; k+=1
        while k<len(al) and al[k]-last<=2: last=al[k]; k+=1
        if not any(G[t]<70 for t in range(s+1,min(last+5,n)) if G[t]==G[t]): false+=1
    return early,anyc,false
for c in ('AZT1D','BrisT1D','ShanghaiT1D','T1D-UOM','MealTime','HUPA-UCM','DDATSHR'):
    z=np.load(os.path.join(D, c + '.npz')); G=z['G'].tolist(); P=z['P'].tolist(); u=z['use']; idx=z['i'][u].tolist(); y=z['y'].tolist(); I=z['i'].tolist(); big=z['s_big'].astype(float).tolist(); own=[]; O=E=0.; q=0; prev=None; buf=[]
    for j,t in enumerate(I):   # own-record factor, running count per person of finished outcomes
        if P[t]!=prev: prev=P[t]; O=E=0.; buf=[]
        while buf and buf[0][0]+2<=t: _,a,b=buf.pop(0); O+=a; E+=b
        own.append(min(max(big[j]*(O+10)/(E+10),1e-6),.999)); buf.append((t,y[j],big[j]))
    own=[o for o,k in zip(own,u) if k]; s=set(idx); low=lambda t: G[t]==G[t] and G[t]<70
    D0=set(I); evs=[t for t in range(5,len(G)-1) if low(t) and low(t+1) and not low(t-1) and (t-1) in D0 and (t-2) in D0 and (t-1) in s]
    line=[-(G[t]+15/15*(G[t]-G[t-1])) for t in idx]; r={}
    a=[False]*len(G)
    for t in idx: a[t]=G[t]<80
    f80=count(a,G,P,evs,idx)[2]
    for name,v in (('ownBig',own),('line15',line)):
        pts=[]
        for th in np.unique(np.quantile(v,1-np.geomspace(.0005,.5,90)))[::-1].tolist():
            a=[False]*len(G)
            for t,x in zip(idx,v): a[t]=x>=th
            e,_,f=count(a,G,P,evs,idx); pts.append((f,e))
        pts.sort(key=lambda q:q[0]); r[name]=float(np.interp(f80,[p[0] for p in pts],[p[1] for p in pts]))/len(evs)
    print(c,len(evs),'lows, false',f80,{k:round(100*v,1) for k,v in r.items()},'gain',round(100*(r['ownBig']-r['line15']),3),'| study code',round(100*J['byCohort'][c]['ownBig']['est'],3)); assert abs(100*(r['ownBig']-r['line15']) - 100*J['byCohort'][c]['ownBig']['est']) < 1e-6, c
print('all equal')
