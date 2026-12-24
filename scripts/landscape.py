#!/usr/bin/env python3
"""What do published AI studies in diabetes check, and what do they leave out?  Exploratory, one reader.
  python3 -I scripts/landscape.py harvest  <dir>   search Europe PMC (~70 leading journals), keep title/abstract
  python3 -I scripts/landscape.py fulltext <dir>   open full texts from the PMC open-data bucket
  python3 -I scripts/landscape.py code     <dir>   screen, code, apply hand checks -> results/landscape.json + app/landscape.js
In the full-text group every "yes" for external, calibration, benefit, subgroup, uncertainty and drift was read by eye;
the corrections are listed below by PubMed ID. Code sharing, guideline and abstract-only codes come from the word rules."""
import json, sys, re, os, time, collections, urllib.request, urllib.parse, concurrent.futures as cf, xml.etree.ElementTree as ET
F = re.I; ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
JOURNALS = """Nature|Nature Medicine|Nature Biomedical Engineering|Nature Communications|Nature Metabolism|Nature Machine Intelligence|Nature Reviews Endocrinology|Science|Science Translational Medicine|Science Advances|Cell|Cell Metabolism|Cell Reports Medicine|The Lancet|The Lancet Digital Health|The Lancet Diabetes & Endocrinology|EClinicalMedicine|EBioMedicine|JAMA|JAMA Network Open|JAMA Ophthalmology|JAMA Internal Medicine|JAMA Cardiology|BMJ|The New England Journal of Medicine|NEJM AI|NPJ Digital Medicine|Diabetes Care|Diabetologia|Diabetes|Cardiovascular Diabetology|Diabetes, Obesity & Metabolism|Diabetes Research and Clinical Practice|Diabetes Technology & Therapeutics|Ophthalmology|Ophthalmology Science|Ophthalmology Retina|American Journal of Ophthalmology|British Journal of Ophthalmology|PLoS Medicine|BMC Medicine|Journal of the American Medical Informatics Association|Journal of Medical Internet Research|European Heart Journal|European Heart Journal Digital Health|Circulation|Journal of the American College of Cardiology|Kidney International|Journal of the American Society of Nephrology|Medical Image Analysis|IEEE Transactions on Medical Imaging|IEEE Journal of Biomedical and Health Informatics|IEEE Transactions on Biomedical Engineering|Artificial Intelligence in Medicine|Metabolism: Clinical and Experimental|Advanced Science|Scientific Data|Annals of Internal Medicine|Progress in Retinal and Eye Research""".split('|')
ISSN = '2589-7500 2213-8587 2213-8595 0018-9294 0007-1161 1468-2079 1046-6673 2168-6106 0195-668X 2634-3916 0028-4793 0140-6736 1759-5029 2468-6530 2522-5839'.split()  # found by number only
AI = '("artificial intelligence" OR "machine learning" OR "deep learning" OR "neural network" OR "neural networks" OR "large language model" OR "large language models" OR "foundation model" OR "reinforcement learning" OR "random forest" OR "gradient boosting" OR XGBoost OR ChatGPT OR "GPT-4" OR "federated learning")'
DM = '(TITLE:diabetes OR TITLE:diabetic OR TITLE:glucose OR TITLE:glycaemic OR TITLE:glycemic OR TITLE:hypoglycemia OR TITLE:hypoglycaemia OR TITLE:insulin OR TITLE:prediabetes OR TITLE:"artificial pancreas" OR TITLE:"closed-loop" OR (ABSTRACT:diabetes AND (TITLE:retinal OR TITLE:fundus OR TITLE:retinopathy)) OR ABSTRACT:"type 2 diabetes" OR ABSTRACT:"type 1 diabetes" OR ABSTRACT:"diabetic retinopathy")'

# hand checks, by PubMed ID
OFF_TOPIC = set("""10518050 12828827 21852680 28711469 30269984 31050099 31873211 31977057 32855165 33651704 33768284 35704573 36736895 36804876 37076933 37608469 37940931 38079576 38263540 38297986 38682031 38902652 39311919 39695608 39695656 39806389 39881352 40090423 40241176 40346649 40360070 40399916 40555691 40782840 41005472 41063371 41126270 41185007 41217525 41490818 41654296 41816091 41820961 42071205 42303245 42380905 42567706 42579533 42785639 42810591 42854204 42982570 43000358 43003419 43040516 43123309 43161659 43165619""".split())       # title read: AI or diabetes is not the subject
NOT_REVIEW = set('30998484 31552296 33797560 37779358 38177850 38316534 38329765 38374450 38621172 38677282 39747639 40520476 41860454 42141103 43034723 43119995 43212083'.split())
TASK = {'complication': '35477454 37542255 39299391 41803825 42449473', 'onset': '30762572 37184602 37301326 39115921 39686752 39715896 41534597 43172521', 'control': '35802168 36376286 36821833 37943581 39933171 40023291 41144242 41349037 42118150 42156180 42581435 42982853', 'glucose': '21696930 30489258 35760819 41662556 42349253 42804391'}
NO = {'external': '38677282 42144637 42437110', 'calibration': '35788230 39904976 40375260 40425725', 'benefit': '38353727', 'uncertainty': '39303203 43034723', 'drift': '42251179', 'guideline': '42141103'}
YES = {'subgroup': '41741810 41044571 39702673 42668860 37217293', 'external': '28597074 29796748 31913272 33712626 36246944 36720585 38049470 42222586 43229191', 'calibration': '42358229', 'falsealarm': '42277312'}
AI_TRIAL = set('32908282 36531575 36821833 36914699 38039007 38212308 38277161 39378080 40332936 41144242 43001198'.split())   # people randomised to the AI tool or not, results reported
CGM = set('11469620 20082589 21284480 21992270 22374344 23848178 23883406 30946685 30998484 31369390 32091990 32324062 34262114 34314367 35077372 35776825 37018303 37022383 37527301 37639417 38157465 38682442 39012743 39514345 40031270 40811294 40977343 41247894 41269845 41662556 42349253 42685163 42804391 42956568'.split())   # forecast glucose or lows from CGM

FLAG={
'external':r'external(ly)?[ -]+(test|validat|cohort|data ?set|evaluat)|independent (external |validation |replication )+(cohort|data ?set|population|sample)|independent (cohort|hospital|population|cent(er|re))s?\b|(geographic\w*|temporal) (external )?(validation|test)|(validated|tested|evaluated|replicated) (\w+ ){0,4}(in|on|with|across) (\w+ ){0,3}(independent (cohort|population|hospital)|external|other countries)|out-of-distribution (test|validat|data)|leave-one-(site|cohort|dataset|center|centre)-out|cross-dataset (test|valid|eval|general)',
'calibration':r'calibration (plot|curve|slope|intercept|belt|error|analys|in the large|performance|of the (model|risk|predict)|(was|were) (assess|evaluat|good|examin|measur|excellent|determin|test|visual))|well[- ]calibrated|Brier|Hosmer[^.]{0,20}(test|goodness|statistic|chi)|observed[- ]to[- ](expected|predicted)|(discrimination(,| and|, and)|and) calibration\b(?! (process|of the (camera|device|sensor)))|calibration and discrimination',
'uncertainty':r'conformal (predict|infer)|prediction intervals?|predictive uncertainty|uncertainty (estimat|quantif|aware)|epistemic|aleatoric|evidential (deep|learning|regression|neural)|Bayesian (neural|deep)|Monte[- ]Carlo dropout',
'subgroup':r'(?=[^.]{0,300}\b(AUC|AUROC|AUROCs|AUCs|sensitivity|specificity|performance|accuracy|discrimination|error|fairness)\b)((subgroups?|stratified|disaggregated|fairness|equity|equali[sz]ed odds)[^.]{0,120}\b(ethnic\w*|race|racial|sex|gender|age)\b|\b(ethnic\w*|race|racial|sex|gender)\b[^.]{0,120}\b(subgroups?|fairness|equity|equali[sz]ed))',
'benefit':r'decision[- ]curve|net (clinical )?benefit|cost[- ]effectiveness (analys|ratio|model|of|was|were|plane|threshold)|incremental cost|cost[- ]utility|\bQALYs?\b|quality-adjusted life',
'guideline':r'(?-i:\b(TRIPOD|STARD|PROBAST|DECIDE-AI|SPIRIT-AI|CLAIM|MI-CLAIM|MINIMAR)\b)|(?-i:\bCONSORT(-AI)?\b)[^.]{0,60}(guideline|statement|checklist|reporting|extension|recommend)|(follow|adher|accord|report)[^.]{0,60}(?-i:\bCONSORT\b)',
'drift':r'(model|data|dataset|performance|concept|distribution\w*|temporal|calibration) (drift|shift)s?|post[- ]?(deployment|market)\w* (surveillance|monitor)',
'code':r'(github\.com|gitlab\.com|codeocean|code (is|are|was|will be|used)[^.]{0,80}available)',
'federated':r'federated learning|swarm learning|decentrali[sz]ed (learning|training)',
}
GL={'falsealarm':r'(false|unnecessary)[- ](alarm|alert|positive|warning)s?[^.]{0,80}(per |/ ?|every |an? |each )(day|week|patient|person|night|24|month|hour)|(alarm|alert)s?[- ](burden|fatigue|frequency)|(alarms?|alerts?)( \w+){0,3} (per|/|every|each) ?(day|week|patient|person|24|night|month)','simple':r'persistence (model|baseline|forecast|predict|method)|na[i\u00ef]ve (model|forecast|baseline|predictor|prediction|method)|zero[- ]order hold|last[- ](observed |known |observation )?(value|observation|carried|glucose)|previous blood glucose measure|(linear|simple) extrapolat\w+[^.]{0,40}(predict|forecast|baseline|method|algorithm)|\bZOH\b'}

SAI = r'artificial intelligence|machine[- ]learning|deep[- ]learning|neural network|language model|foundation model|reinforcement learning|random forest|gradient boost|XGBoost|LightGBM|ChatGPT|GPT-?[345]|federated|\bAI\b|transformer|support vector|autonomous|LASSO|chatbot'
SDM = r'diabet|glucose|glyc[ae]*mi|retinopath|insulin|\bCGM\b|artificial pancreas|gestational|HbA1c|prediabet|macular edema|macular oedema'
REVIEW = r'\breview\b|meta-analysis|position statement|perspective|roadmap|survey\b|opportunities|challenges|considerations|bibliometric|advances in|advancements|current and future|progress|target product|trends|care of the future|in diabetes care\.$|artificial intelligence in (retina|diabet)|lessons learned|datasets?\b'

def harvest(D):
    os.makedirs(D, exist_ok=True); out = {}
    ta = lambda s: ' OR '.join(f'TITLE:{x} OR ABSTRACT:{x}' for x in re.findall(r'"[^"]+"|[\w-]+(?=[ )])', s) if x != 'OR')
    parts = [' OR '.join(f'JOURNAL:"{j}"' for j in JOURNALS[k:k + 12]) for k in range(0, len(JOURNALS), 12)] + [' OR '.join('ISSN:' + j for j in ISSN)]
    for p in parts:
        cur = '*'
        while True:
            body = urllib.parse.urlencode(dict(query=f'({ta(AI)}) AND {DM} AND ({p}) AND SRC:MED', format='json', resultType='core', pageSize=500, cursorMark=cur)).encode()
            d = json.load(urllib.request.urlopen('https://www.ebi.ac.uk/europepmc/webservices/rest/searchPOST', data=body, timeout=120)); r = d['resultList']['result']
            for x in r: out[x['id']] = {a: x.get(a) for a in ('id', 'pmcid', 'doi', 'title', 'authorString', 'pubYear', 'abstractText', 'citedByCount')} | {'journal': x.get('journalInfo', {}).get('journal', {}).get('title'), 'types': x.get('pubTypeList', {}).get('pubType')}
            if not r or d.get('nextCursorMark') in (None, cur): break
            cur = d['nextCursorMark']; time.sleep(.5)
    json.dump(list(out.values()), open(D + '/raw.json', 'w')); print(len(out), 'papers')

def fetch_fulltext(D):
    B = 'https://pmc-oa-opendata.s3.amazonaws.com/'; os.makedirs(D + '/ft', exist_ok=True)
    def g(p):
        f = f'{D}/ft/{p}.xml'
        if os.path.exists(f): return 'have'
        try:
            k = [x for x in re.findall(r'<Key>([^<]+)</Key>', urllib.request.urlopen(f'{B}?list-type=2&prefix={p}.', timeout=40).read().decode()) if re.search(r'/PMC\d+\.\d+\.xml$', x)]
            if not k: return 'none'
            open(f, 'wb').write(urllib.request.urlopen(B + max(k, key=lambda x: int(re.search(r'\.(\d+)\.xml$', x)[1])), timeout=60).read()); return 'got'
        except Exception as e: return 'error ' + type(e).__name__
    with cf.ThreadPoolExecutor(8) as x: print(collections.Counter(x.map(g, [x['pmcid'] for x in json.load(open(D + '/raw.json')) if x.get('pmcid') and re.fullmatch(r'PMC\d+', x['pmcid'])])))

def fulltext(p):
    try: r=ET.parse(p).getroot()
    except Exception: return None
    b=r.find('.//body')
    if b is None: return None
    out=[]
    def txt(e):
        if e.tag in('xref','table-wrap','fig','disp-formula','inline-formula'): 
            return ''
        s=e.text or ''
        for c in e: s+=txt(c)+(c.tail or '')
        return s
    def full(e): return ' '.join(''.join(e.itertext()).split())
    for s in list(b):
        t=(s.findtext('title') or '')+' '+(s.get('sec-type') or '')
        if re.search(r'intro|background|discuss|conclusion|related work|limitation',t,F) : continue
        if s.tag=='p': continue
        for q in s.iter('p'): out.append(' '.join(txt(q).split()))
        for q in s.iter('caption'): out.append(full(q))
    back=r.find('.//back'); 
    av=[]
    for q in r.iter():
        if q.tag in('sec','notes','fn') and re.search('availab',(q.findtext('title') or '')+(q.get('sec-type') or ''),F): av.append(full(q))
    return '\n'.join(out),'\n'.join(av)
def sent(t,m):
    a=max(t.rfind('. ',0,m.start()),t.rfind('\n',0,m.start()))+1; e=[x for x in(t.find('. ',m.end()),t.find('\n',m.end())) if x>0]
    return ' '.join(t[a:(min(e)+1 if e else len(t))].split())[:400]
NEG=r'\b(no|not|without|lack(ed|ing|s)?( of)?|absence of|future|need(ed)? for|did not|was not|were not|could not)\b[^.]{0,40}$'
def hit(rx,t):
    for m in re.finditer(rx,t,F):
        s=t[max(0,m.start()-60):m.start()]
        if re.search(NEG,s,F): continue
        return sent(t,m)
def task(t,a):
    T=t.lower(); s=T+' '+a.lower()
    if re.search(r'retinopath|macular|fundus|retina|ophthal|\beye\b|optical coherence|\boct\b|fluorescein|microaneurysm|visual acuity',T) and not re.search('kidney|nephropath|cardiovascular|type 2 diabetes from|incident type 2',T): return 'eye'
    if re.search(r'language model|chatgpt|gpt|chatbot|\bllm|conversational|retrieval-augmented|claude at',T): return 'llm'
    if re.search(r'hypogly|low glucose',T): return 'hypo'
    if re.search(r'insulin (dos|titrat|deliver|bolus|treatment|manage|estimat|regime|prescri|calcul|pump|adjust)|bolus|basal|artificial pancreas|closed loop|reinforcement|glucose control|glycemic control|glycaemic control|decision support|advisor',T): return 'control'
    if re.search(r'(glucose|glyc[a]?emi\w*)[^.]{0,60}(predict|forecast|monitor|level|sens|dynamic|time series|model)|(predict|forecast)\w*[^.]{0,60}(glucose|glyc[a]?emi)|\bcgm\b|glulm|glunet|diabllm|glyrag',T): return 'glucose'
    if re.search(r'kidney|nephropath|renal|gfr|cardio|heart|coronary|stroke|myocard|mortality|foot|ulcer|neuropath|complication|vascular|ketoacid|dementia|cognitive|macro|adipos|cancer|death|glomerul|depress|atrial|neurodegen|hospital',T): return 'complication'
    if re.search(r'gestational|prediabet|risk|predict|detect|diagnos|screen|incident|onset|subtype|subphenotype|classif|identif|biomarker|insulin resistance',T): return 'onset'
    return 'other'

def screen(L):
    keep = []; why = collections.Counter()
    for x in L:
        t = re.sub('<[^>]+>', '', x['title']); a = re.sub('<[^>]+>', '', x['abstractText'] or ''); ty = ' '.join(x['types'] or []); nd = len(re.findall(SDM, a, F))
        if re.search('Erratum|Editorial|Comment|Letter|News|Retract|Correction', ty) and len(a) < 400 or re.match(r'(Correction|Erratum|Retraction|Author Correction)', t): why['notice, editorial or letter'] += 1
        elif len(a) < 200: why['no abstract'] += 1
        elif not (re.search(SDM, t, F) or (re.search(r'retina|fundus|ophthalm|\beye', t, F) and nd >= 2) or nd >= 5): why['not about diabetes'] += 1
        elif len(re.findall(SAI, t + ' ' + a, F)) < 2 and not re.search(SAI, t, F): why['AI mentioned once only'] += 1
        elif x['id'] in OFF_TOPIC: why['off topic on reading the title'] += 1
        else: x['t'] = ' '.join(re.sub(r'&lt;.*?&gt;', '', t).split()); keep.append(x)
    return keep, dict(why)

def code(D):
    raw = json.load(open(D + '/raw.json')); L, why = screen(raw); R = []; fixed = {i: k for k, v in TASK.items() for i in v.split()}
    for x in L:
        t, i = x['t'], x['id']; a = re.sub('<[^>]+>', ' ', x['abstractText']); ty = ' '.join(x['types']); p = f"{D}/ft/{x['pmcid']}.xml"
        ft = fulltext(p) if x['pmcid'] and os.path.exists(p) else None
        if ft and len(ft[0]) < 4000: ft = None
        body = a + ('\n' + ft[0] if ft else ''); k = fixed.get(i) or task(t, a); k = 'glucose' if k == 'hypo' else k; f = {}
        for n, rx in {**FLAG, **(GL if i in CGM or k == 'glucose' else {})}.items():
            s = hit(rx, body + '\n' + ft[1] if n == 'code' and ft else body)
            if s: f[n] = s[:240]
        if f.get('code') and re.search('request', f['code'], F) and not re.search('github|gitlab', f['code'], F): del f['code']
        for n in list(f):
            if i in NO.get(n, '').split(): del f[n]
        for n in YES:
            if i in YES[n].split(): f.setdefault(n, 'added on reading the paper')
        rev = i not in NOT_REVIEW and bool(re.search('Review|Meta-Analysis|Guideline|Consensus', ty) or re.search(REVIEW, t, F))
        R.append(dict(pmid=i, doi=x['doi'], title=t, first=(x['authorString'] or '').split(',')[0], journal=x['journal'], year=int(x['pubYear']), task=k, review=rev, trial=i in AI_TRIAL, cgm=i in CGM, fulltext=bool(ft), flags={} if rev else f))
    st = [r for r in R if not r['review']]; full = [r for r in st if r['fulltext']]; n = lambda G, k: sum(k in r['flags'] for r in G)
    keys = [k for k in FLAG]; risk = [r for r in full if r['task'] in ('onset', 'complication')]; cg = [r for r in st if r['cgm']]
    S = dict(date=time.strftime('%Y-%m-%d', time.gmtime(os.path.getmtime(D + '/raw.json'))), found=len(raw), dropped=why, papers=len(R), reviews=len(R) - len(st), studies=len(st), fulltext=len(full), trials=sum(r['trial'] for r in st), years=[min(r['year'] for r in R), max(r['year'] for r in R)],
        full={k: n(full, k) for k in keys}, risk=dict(n=len(risk), calibration=n(risk, 'calibration'), external=n(risk, 'external'), benefit=n(risk, 'benefit'), all3=sum(all(k in r['flags'] for k in ('external', 'calibration', 'benefit')) for r in risk)),
        cgm=dict(n=len(cg), fulltext=sum(r['fulltext'] for r in cg), falsealarm=n(cg, 'falsealarm'), external=n(cg, 'external'), uncertainty=n(cg, 'uncertainty'), calibration=n(cg, 'calibration')),
        task={k: dict(papers=sum(r['task'] == k for r in R), studies=len(A), trials=sum(r['trial'] for r in A), fulltext=len(B), **{q: n(B, q) for q in ('external', 'calibration', 'benefit', 'subgroup')}) for k in ('eye', 'complication', 'onset', 'glucose', 'control', 'llm', 'other') for A in [[r for r in st if r['task'] == k]] for B in [[r for r in A if r['fulltext']]]})
    json.dump(dict(note='Exploratory. One reader (an AI model) with word rules; every full-text yes for external, calibration, benefit, subgroup, uncertainty and drift was read by eye. Abstract-only papers can hide checks they did make.', summary=S, papers=R), open(ROOT + '/results/landscape.json', 'w'), ensure_ascii=False, separators=(',', ':'))
    SH = dict(external='e', calibration='c', benefit='b', subgroup='s', guideline='g', code='o', uncertainty='u', falsealarm='f')
    lib = [[r['pmid'], r['doi'], r['title'], r['first'], r['journal'], r['year'], r['task'], ('R' if r['review'] else '') + ('T' if r['trial'] else '') + ('F' if r['fulltext'] else '') + ''.join(v for k, v in SH.items() if k in r['flags'])] for r in sorted(R, key=lambda r: (-r['year'], r['title']))]
    open(ROOT + '/app/landscape.js', 'w').write("/* Generated by scripts/landscape.py. Citations and yes/no codes only. */\n(typeof self!=='undefined'?self:globalThis).LANDSCAPE=" + json.dumps(dict(s=S, p=lib), ensure_ascii=False, separators=(',', ':')).replace('</', '<\\/') + ';\n')
    print(json.dumps(S, indent=1))

if __name__ == '__main__': {'harvest': harvest, 'fulltext': fetch_fulltext, 'code': code}[sys.argv[1]](sys.argv[2])
