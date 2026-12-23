/* GlucoSentinel research miner: many abstracts → effect sizes with 95% CIs → arithmetic checks → random-effects summary,
   plus unreported trials (ClinicalTrials.gov), preprints, evidence gaps and rising topics.
   Deterministic, fail-closed, no language model. Builds on evidence.js (window.EV), which stays hash-locked. Browser window.MX, Node require. */
(function (root) {
  'use strict';
  const EV = typeof module === 'object' && module.exports ? require('./evidence.js') : root.EV;
  const RULESET = 'glucosentinel-mining-v1', EPMC = 'https://www.ebi.ac.uk/europepmc/webservices/rest/search?', CTG = 'https://clinicaltrials.gov/api/v2/studies?';

  // ---------- Numbers in a sentence ----------
  const flat = s => String(s).replace(/[\u2010-\u2015\u2212]/g, '-').replace(/(\d)[·∙](\d)/g, '$1.$2').replace(/\s+/g, ' ');
  const N = '([+-]?\\s?\\d+(?:\\.\\d+)?)', U = '(?:\\s?(%|percentage[- ]points?|percent|pp\\b|points?\\b|mmol\\/mol|(?:min(?:utes?)?|h(?:ours?|rs?)?)(?:\\s?(?:\\/|per )\\s?(?:day|d\\b|24 ?h))?(?![a-z])))?';
  const SEP = '\\s*(?:to|through|and|;|,|-)\\s*', PAIR = N + U + SEP + N + U;
  const LABELLED = new RegExp('(?:(\\d\\d(?:\\.\\d)?)\\s?%\\s*)?(?:\\bCIs?\\b|confidence intervals?(?:\\s*[\\[(]CI[\\])])?|\\bCrI\\b)[\\s:,=\\[(]*(?:of |from |was )?' + PAIR, 'gi');
  const BARE = new RegExp('[(\\[]\\s*' + PAIR + '\\s*(?=[)\\];,])', 'g');
  const num = s => +String(s).replace(/\s/g, ''), dp = s => (String(s).split('.')[1] || '').length;
  // What a number is about: the last thing named before it. Anything not asked for is a competitor, so its numbers are never borrowed.
  const TOPIC = [
    ['other', /(?:hospitali[sz]ation|infarction|stroke|events?|failure|dialysis|composite)[^.,;()]{0,40}\b(?:or|and) (?:all-cause )?(?:death|mortality)(?: from any cause)?|(?:death|mortality)(?: from any cause)? (?:or|and) (?:\w+ ){0,3}(?:hospitali[sz]ation|infarction|stroke)/gi], // composite endpoints are not deaths
    ['other', /(?:worr\w+|fear|awareness|unawareness|distress|perception)\b[^.,;()]{0,25}hypoglyc\w+|hypoglyc\w+[- ](?:awareness|unawareness|fear|worry|distress|confidence)/gi],
    ['tight', /time in tight(?:er)? range|\bTITR\b|70-140|3\.9-7\.8/gi], ['tir', /time[- ]in[- ](?:the )?(?:target )?(?:glucose )?(?:range|target)|\bTIR\b|target (?:glucose )?range/gi],
    ['tbr54', /\bTBR\s?(?:2|<\s?(?:54|3\.0))|<\s?(?:54|3\.0|3 mmol|2\.8)\b|below (?:54|3\.0)\b|level 2 hypoglyc\w+/gi], ['tbr', /time[- ]below[- ]range|\bTBR\b|time (?:spent )?(?:in|with) hypoglyc\w+|time (?:spent )?(?:below|<)\s?(?:70|3\.9)|(?:blood |sensor )?(?:glucose )?[<≤]\s?(?:70|3\.9)\b/gi],
    ['severe', /severe hypoglyc\w+|major hypoglyc\w+/gi], ['hypo', /hypoglyc\w+/gi], ['hba1c', /\bHbA\(?1c\)?|h(?:a)?emoglobin A1c|glycated h(?:a)?emoglobin|\bA1c\b/gi],
    ['mortality', /all-cause (?:mortality|death)|total mortality|death from any cause|\bmortality\b/gi],
    ['other', /cardiovascular (?:mortality|death|events?)|time above|\bTAR\b|hyperglyc\w+|>\s?(?:180|250|10|13\.9)\b|(?:mean|average|fasting|sensor|plasma|blood) (?:sensor )?glucose|\bGMI\b|management indicator|\bCV\b|variab\w+|\bMAGE\b|\bSD\b (?:of|glucose)|weight|\bBMI\b|insulin (?:dose|requirement)|distress|worr\w+|\bfear|satisfaction|quality of life|score|retinopathy|nephropathy|awareness|blood pressure|cholesterol|\bLDL\b|triglycerides?|infarction|stroke|heart failure|ketoacidosis|\bDKA\b|hospitali[sz]\w+|amputation|macrosomia|birth|preeclampsia|albumin\w*|eGFR|cost|MACE|primary (?:composite )?outcome/gi]
  ];
  function topics(raw) { const s = raw.replace(/^(?:After |When )?adjust(?:ed|ing|ment) (?:with|for) [^,]{5,90},/i, m => '\u00a4'.repeat(m.length)).replace(/\badjust(?:ed|ing) (?:with|for) [^()\[\]]{5,140}?(?=[()\[\]]|, (?:the|there|CGM|AID)|$)/gi, m => '\u00a4'.repeat(m.length)), out = []; for (const [k, re] of TOPIC) for (const m of s.matchAll(re)) if (!out.some(t => m.index < t.e && m.index + m[0].length > t.i)) out.push({ k, i: m.index, e: m.index + m[0].length }); return out.sort((a, b) => a.i - b.i); }
  const WANT = { hba1c: ['hba1c'], tir: ['tir'], hypo: ['tbr', 'hypo'], severe: ['severe'], mortality: ['mortality'] };
  const RATIO = /\b(?:[Hh]azard ratio|[Rr]elative risk|[Rr]isk ratio|[Oo]dds ratio|[Rr]ate ratio|a?HR|a?RR|a?OR|a?IRR)\b/g; // acronyms in capitals only: "or" is not an odds ratio
  const lastRatio = t => (t.match(RATIO) || []).pop() || '', RTYPE = s => (/hazard|HR/i.test(s) ? 'HR' : /odds|OR/.test(s) ? 'OR' : /rate|IRR/i.test(s) ? 'IRR' : 'RR');

  const HOLD = {
    pointOutsideCI: 'The printed estimate lies outside its own confidence interval',
    asymmetric: 'The estimate is not where its interval says it should be: a digit or sign may be wrong',
    pConflict: 'The P value and the confidence interval disagree',
    implausible: 'Size is outside a plausible range for this outcome',
    level: 'Interval is not stated as 95%', unit: 'Unit is not stated', relative: 'Relative change, not a difference in points',
    withinGroup: 'Change inside one group, not a comparison between groups', notComparison: 'Not clearly a difference between groups',
    sign: 'Which group did better is not clear from the words and sign', threshold: 'Uses another glucose range or threshold',
    multiArm: 'More than one comparison or dose is reported and it is not clear which one answers the question',
    subgroup: 'Subgroup, secondary analysis or partial period', contrast: 'The question’s intervention may not be what was randomised', population: 'Population is not clearly the one asked about', excluded: 'Retracted, protocol, or not a human trial'
  };

  /* Every (estimate, CI) pair in one sentence, with the topic it belongs to. */
  function tuples(raw) {
    const s = flat(raw), T = topics(s), hits = [], labelled = /\bCIs?\b|confidence interval/i.test(s);
    for (const m of s.matchAll(LABELLED)) hits.push({ a: m.index, b: m.index + m[0].length, level: m[1] || '', lo: m[2], ul: m[3], hi: m[4], uh: m[5] });
    if (labelled) for (const m of s.matchAll(BARE)) if (!hits.some(h => m.index < h.b && m.index + m[0].length > h.a)) hits.push({ a: m.index, b: m.index + m[0].length, level: '', lo: m[1], ul: m[2], hi: m[3], uh: m[4], bare: true });
    for (const m of s.matchAll(new RegExp('(?<=difference(?: of| was|:|=|,)?\\s?[+-]?\\d+(?:\\.\\d+)?\\s?%?),\\s*' + PAIR, 'gi'))) if (labelled && !hits.some(h => m.index < h.b && m.index + m[0].length > h.a)) hits.push({ a: m.index, b: m.index + m[0].length, level: '', lo: m[1], ul: m[2], hi: m[3], uh: m[4], bare: true });
    hits.sort((x, y) => x.a - y.a); const out = []; let prev = 0;
    for (let k = 0; k < hits.length; k++) {
      const h = hits[k], next = hits[k + 1] ? hits[k + 1].a : s.length;
      const head = s.slice(prev, h.a).replace(/[\s(\[,;:]*$/, '').replace(/[,;]?\s*[\[(][^()\[\]]*(?:mmol\/mol|hours?|\bh\b|min(?:utes)?|h\/day)[^()\[\]]*[)\]]$/, '').replace(/[\s(\[,;:]*$/, '');
      let fwd = false, pm = new RegExp('(?<![\\d.])' + N + U + '(?: (?:higher|lower|greater|less|more|reduction|increase|decrease|absolute))?$', 'i').exec(head);
      const at = prev; prev = h.b;
      if (!pm) { pm = new RegExp('(?<![\\d.])' + N + U + ' (?:\\w+ )?(?:increase|decrease|reduction|improvement|difference) in (?:the )?(?:mean )?[^\\d]{2,40}$', 'i').exec(head); fwd = !!pm; }
      if (!pm) continue;
      const seg = s.slice(at, at + pm.index), after = s.slice(h.b, next), P = at + pm.index;
      let t = null; const post = /^[\s\d.,;:)\]%=<>pP-]*(?:for|in) (?:the )?(?:mean )?/.exec(after); if (post) t = T.find(x => x.i >= h.b && x.i <= h.b + post[0].length + 1) || null;
      if (!t && fwd) t = T.find(x => x.i > P && x.e <= h.a) || null;
      if (!t) t = T.filter(x => x.i >= at && x.e <= P).pop() || null;
      const p = /^[^a-z(]{0,8}\bP\s*(?:value\s*)?([<=>≤])\s*(0?\.\d+)/i.exec(after);
      out.push({ s, seg, after: after.slice(0, 90), topic: t ? t.k : '', level: h.level, bare: !!h.bare, pt: pm[1], unit: (pm[2] || h.ul || h.uh || (/^[\s)\]]*(percentage points?|%|mmol\/mol)/.exec(after) || [])[1] || '').toLowerCase(), lo: h.lo, hi: h.hi, p: p ? [p[1], +p[2]] : null });
    }
    return out;
  }

  const DIFF = /\bdifferences?\b|\bETD\b|\bEMD\b|\bMD\b|\bWMD\b|treatment effect|intervention effect|between[- ](?:group|arm)|\beffect (?:size )?(?:of|was)/i, MORE = /\b(?:higher|lower|greater|less|fewer|more|reduc\w+|decreas\w+|increas\w+|improv\w+)\b/i, VS = /\b(?:than|versus|vs\.?|compared (?:with|to)|relative to|over)\b/i;
  const WITHIN = /\b(?:from|since|versus|compared (?:with|to)) (?:the )?baseline|\bchanged? (?:from|at|of|by)|\bfrom [\d.]+ ?%?(?: ?\([^)]*\))? ?%? to\b|\b(?:pre|post)-/i;
  const SUB = /\b(?:subgroup|post[- ]hoc|among (?:those|participants|patients|users|adults|children) (?:with|who)|in (?:those|participants|patients|people|adults|women|men|individuals) (?:with(?:out)?(?! (?:type [12]|T[12]DM?|diabetes|insulin-treated))|who|receiving|using|not|aged)\b|per[- ](?:1|hour|unit)|for (?:each|every)|among (?:[\w-]+ ){1,4}users|among (?:patients|participants|adults|children|those) (?:aged )?\d|(?:patients|participants) \d+ years|younger than|older than|cohort [2-9]|overnight|night-?time|nocturnal|daytime|during (?:the )?(?:night|day|exercise)|after (?:exercise|meals?)|post-?prandial\w*)\b/i;
  /* What was randomised? The number is only usable if the question's intervention is one arm and usual practice is the other.
     A trial of two insulins measured by CGM is not a trial of CGM. */
  const COMPARATOR = {
    cgm: /\b(?:SMBG|BGM|SMBGM|MBG|self[- ]monitor\w*|(?:capillary )?blood[- ]glucose (?:meter|monitoring|testing)|finger-?(?:stick|prick)\w*|point[- ]of[- ]care|POC|usual care|standard (?:of )?care|conventional|control(?:s| group| arm| period)?|masked|blinded)\b/i,
    aid: /\b(?:SAP|SAPT|sensor[- ]augmented|insulin pump|pump therapy|CSII|MDI|multiple daily|injections?|open[- ]loop|usual care|standard (?:of )?(?:care|therapy)|conventional|control(?:s| group| arm| period)?|low[- ]glucose suspend|PLGS|manual)\b/i,
    plgs: /\b(?:SAP|SAPT|sensor[- ]augmented|usual care|standard (?:of )?care|conventional|control(?:s| group| arm| period)?|MDI|CSII|insulin pump|pump therapy)\b/i,
    other: /\b(?:MDI|multiple daily|usual|standard|conventional|routine|control(?:s| group| arm)?|placebo|wait(?:ing)?[- ]list|less intensive)\b/i
  };
  // Another active ingredient in the title means a mixed or different comparison.
  const RIVAL = /\b(?:insulin (?:degludec|glargine|detemir|aspart|lispro|icodec|analog\w*)|degludec|glargine|detemir|aspart|lispro|lyumjev|icodec|gla-?300|NPH|GLP-1|\w+(?:glutide|gliflozin|gliptin|glitazone)|metformin|gli(?:mepiride|pizide|clazide|benclamide)|sulph?onylurea|pramlintide|glucagon|adjunct\w*|blood pressure|multifactorial|exercise|lifestyle|diet\w*|weight (?:loss|management)|telemedicine|alerts?|alarms?|meal announcement|do-it-yourself|algorithms?|app\b|coaching)\b/i;
  // "closed-loop control (CLC)" lets later sentences say CLC
  const abbr = (terms, text) => [...new Set([...terms, ...terms.flatMap(t => [...text.matchAll(new RegExp(t.replace(/[-\s]/g, '[- ]') + '(?: \\w+){0,3}\\s*\\(([A-Za-z]*[A-Z][A-Za-z-]*[A-Z])s?\\)', 'gi'))].map(m => m[1]))])];
  function contrastOK(rec, q, base) {
    if (!/diabet|T[12]DM?\b/i.test(rec.title) && !['cgm', 'aid', 'plgs'].includes(q.intervention)) return false; // not a diabetes trial by title
    const terms = abbr(base, flat(EV.strip(rec.title + '. ' + rec.abstract)));
    const T = flat(rec.title), hit = t => !!EV.find(t, terms), v = /\b(?:versus|vs\.?|compared (?:with|to))\b/i.exec(T);
    let R = T; for (const t of terms) R = R.replace(new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[-\s]/g, '[- ]'), 'gi'), ' '); // the question's own terms are not rivals
    if (RIVAL.test(R)) return false;
    if (q.intervention !== 'education' && EV.find(T, EV.INTERVENTIONS.education.terms)) return false;
    if (/cost-effective|economic|comparative effectiveness|\bimplementation\b|multicomponent|with or without|with and without/i.test(T)) return false;
    if (q.intervention === 'education' && (EV.find(T, EV.INTERVENTIONS.cgm.terms) || EV.find(T, EV.INTERVENTIONS.aid.terms))) return false;
    if (q.intervention === 'cgm' && (EV.find(T, EV.INTERVENTIONS.aid.terms) || EV.find(T, EV.INTERVENTIONS.plgs.terms))) return false;
    if (q.intervention === 'cgm' && /real[- ]?time|rtCGM/i.test(T) && /intermittent\w*|flash|isCGM/i.test(T)) return false; // two kinds of CGM
    if (v && v.index > 5 && (hit(T.slice(v.index)) || !hit(T.slice(0, v.index)))) return false;
    if (terms.some(t => new RegExp('\\b(?:during|among|undergoing|treated (?:with|by)|users? of|using|on) (?:[\\w-]+ ){0,3}' + t.replace(/[-\s]/g, '[- ]') + 's?\\b', 'i').test(T))) return false;
    const abs = flat(EV.strip(rec.abstract));
    if (/\bpooled (?:data|analysis)|data (?:were )?pooled|post[- ]hoc analysis/i.test(abs)) return false;
    if (!COMPARATOR[q.intervention]) { // a drug or programme tested against another active treatment, or against itself
      if (/\bnon-?inferior\w*|active[- ](?:control\w*|comparator)|head-to-head/i.test(rec.title + ' ' + abs)) return false;
      if (/\b(?:in (?:combination|conjunction) with|add(?:ed|-on) to|on top of|background)\b/i.test(T) && hit(T.slice(/\b(?:in (?:combination|conjunction) with|add(?:ed|-on) to|on top of|background)\b/i.exec(T).index))) return false;
    }
    const C = COMPARATOR[q.intervention] || COMPARATOR.other;
    return EV.sentences(rec.abstract).some(x => /random|assign|allocat|cross-?over|compar|versus|\bvs\b|than|difference/i.test(x.s) && (hit(x.s) || /\bintervention (?:group|arm)\b/i.test(x.s)) && C.test(x.s));
  }
  // The direction word that belongs to this number beats a reading of the whole sentence: "9.0 points (CI) higher ..., and lows were 3.0 points (CI) lower".
  const wordDir = w => (/^(?:lower|less|fewer|shorter|reduc|decreas|fell|declin)/i.test(w) ? 'lower' : /^(?:higher|more|greater|longer|increas|rose)/i.test(w) ? 'higher' : '');
  function nearDir(t) { const a = /^[\s)\]%,;]*(?:P\s*[<=>]\s*[\d.]+[)\]\s,;]*)?(higher|lower|less|fewer|shorter|longer|more|greater)\b/i.exec(t.after); if (a) return wordDir(a[1]);
    const b = /\b(reduc\w*|decreas\w*|lower\w*|increas\w*|higher|fell|rose|declin\w*|less|more|greater|fewer) (?:[\w-]+ ){0,4}?by (?:an? )?(?:[\w-]+ ){0,3}$/i.exec(t.seg); return b && !/^(?:more|greater|less)$/i.test(b[1]) ? wordDir(b[1]) : ''; }
  const hit1 = s => /\b(?:between[- ]?(?:the )?(?:two )?groups?|both groups|intervention)\b/i.test(s);
  const LIMIT = { hba1c: 3, tir: 40, hypo: 15 };

  /* First usable between-group effect for this question in one abstract. `hold` names every reason it may not be pooled. */
  function effect(rec, q) {
    const { i, o } = EV.question(q), cur = EV.curate(rec, q), rows = [];
    const base = []; if (cur.gates.some(g => ['retracted', 'protocol', 'nonHuman', 'noId'].includes(g)) || cur.design !== 'trial') base.push('excluded');
    if (cur.gates.includes('population') || (q.population !== 'any' && !EV.find(rec.title, EV.question(q).p.terms) && /type 1 (?:and|or|\/|&) (?:type )?2|type 2 (?:and|or) type 1|T1DM? (?:and|or) T2D|(?:people|adults|patients|individuals) with diabetes\b/i.test(flat(EV.strip(rec.abstract)))) || (/pregnan|postpartum|gestation|prediabet|type 1 (?:and|or|\/) (?:type )?2|diabetes prevention|at (?:high )?risk (?:of|for) (?:type 2 )?diabetes/i.test(rec.title) && q.population !== 'any')) base.push('population');
    const T = flat(rec.title), toolTitle = i.terms.some(t => new RegExp('(?:by|using|with|on|via|from) (?:\\w+ ){0,3}' + t.replace(/[-\s]/g, '[- ]') + '$|' + t.replace(/[-\s]/g, '[- ]') + '[- ](?:derived|measured|metrics|data|profiles?|assessed|recorded|evaluated|based)|(?:assessed|measured|evaluated|monitored|recorded) (?:by|with|using) (?:\\w+ ){0,3}' + t.replace(/[-\s]/g, '[- ]'), 'i').test(T));
    if (cur.gates.includes('notFocus') || (toolTitle && q.intervention === 'cgm') || /\b(?:secondary|post[- ]hoc|exploratory|subgroup|sub-?study) (?:analys[ei]s|study|of)\b|\bpredict(?:s|ors?|ing)\b|\bassociat(?:ed|ion)/i.test(T)) base.push('contrast'); else if (!contrastOK(rec, q, i.terms)) base.push('contrast');
    for (const x of EV.sentences(rec.abstract)) {
      const TS = /\bCIs?\b|confidence interval/i.test(x.s) ? tuples(x.s) : [], stated = TS.some(t => DIFF.test(t.seg));
      if (!/\bCIs?\b|confidence interval/i.test(x.s) || x.sec === 'background') continue;
      for (const t of TS) {
        if (!WANT[q.outcome]?.includes(t.topic)) continue;
        const hold = [...base], add = h => hold.includes(h) || hold.push(h), near = t.seg + ' ' + t.after, r = lastRatio(t.seg.slice(-60));
        let [pt, lo, hi] = [t.pt, t.lo, t.hi].map(num), measure = r ? RTYPE(r) : 'MD', unit = t.unit; const d = Math.min(dp(t.pt), dp(t.lo), dp(t.hi)), tol = 0.75 * 10 ** -d;
        if (measure === 'MD' && !['hba1c', 'tir'].includes(q.outcome) && t.topic !== 'tbr') continue; // counts and risk differences are not pooled
        if (measure !== 'MD' && ['hba1c', 'tir'].includes(q.outcome)) continue;
        if (lo > hi) [lo, hi] = [hi, lo];
        if (t.level && t.level !== '95') add('level'); if (!t.level && !/95\s?%/.test(flat(EV.strip(rec.abstract)))) add('level');
        const nx = TS[TS.indexOf(t) + 1], close = DIFF.test(t.seg.slice(-45));
        if (nx && !close && (!nx.topic || nx.topic === t.topic) && nx.seg.length < 70 && /\b(?:and|vs|versus|compared|than|for)\b/i.test(nx.seg) && !DIFF.test(nx.seg)) add('notComparison'); // "A (CI) and B (CI)": two arms
        if (TS.filter(z => (!z.topic || z.topic === t.topic) && /\bvs\b|versus/i.test(z.seg.slice(-60))).length > 1 && t.unit === (nx ? nx.unit : t.unit)) add('multiArm');
        if (/\b\d+(?:\.\d+)?(?: ?(?:mg|U|µg|mcg|g))?,? (?:and|or) \d+(?:\.\d+)? ?(?:mg|U|µg|mcg|g)\b|\bboth doses\b/i.test(t.s)) add('multiArm');
        if (/\bcompared (?:with|to) (?:the )?(\w+)/i.test(t.s) && !COMPARATOR[q.intervention] && !COMPARATOR.other.test(t.s) && !hit1(t.s)) add('contrast');
        if (/\bchance of|predict\w*|\bassociated with|risk factors?\b|\bper (?:1|unit|each)\b/i.test(t.s) && measure !== 'MD') add('notComparison');
        if (measure !== 'MD' && /%|p/.test(unit)) add('relative');
        if (measure === 'MD') {
          if (stated && !DIFF.test(t.seg) && !(t.bare && t !== TS[0])) add('notComparison'); // the sentence names a difference, and this is not it
          if (!DIFF.test(near) && !(MORE.test(near) && VS.test(near))) add('notComparison');
          if (/^[)\]\s]*(?:vs\.?|versus|and [\d-])/.test(t.after) && !DIFF.test(t.seg)) add('notComparison');
          if (WITHIN.test(t.seg.slice(-110)) && !DIFF.test(t.seg)) add('withinGroup');
          if (/\brelative (?:rate |risk )?(?:reduction|difference|change|increase)|\bRRR\b|\brisk reduction/i.test(near)) add('relative');
          if (!unit && q.outcome === 'hba1c' && /%/.test(t.s.replace(/9\d(?:\.\d)?\s?%/g, '')) && !/mmol\/mol/.test(t.s)) unit = '%';
          const f = /mmol/.test(unit) ? (q.outcome === 'hba1c' ? 0.09148 : 0) : /^min/.test(unit) ? 100 / 1440 : /^h/.test(unit) ? 100 / 24 : /%|p/.test(unit) ? 1 : 0;
          if (!f || (f !== 1 && !/mmol/.test(unit) && q.outcome === 'hba1c')) add('unit'); else [pt, lo, hi] = [pt, lo, hi].map(v => v * f);
          // Which way? Words win over an unsigned number; words against an explicit sign stop the row.
          const c = t.seg.slice(-90) + ' ' + t.after, far = /\b(?:no|not|similar|non-?significant)\b/i.test(c) ? '' : EV.direction(t.s, o), local = nearDir(t), dir = local || far, signed = /^\s*[+-]/.test(t.pt) || /^\s*-/.test(t.lo) || /^\s*-/.test(t.hi);
          if (!signed && lo >= 0 && !dir.match(/lower|higher/)) add('sign'); // unsigned and no stated direction
          if (!signed && lo >= 0 && dir === 'lower') [pt, lo, hi] = [-pt, -hi, -lo];
          else if (dir === 'lower' && !/^\s*[+-]/.test(t.pt) && hi <= 0 && -pt >= lo && -pt <= hi) pt = -pt; // "lower by 0.34% (-0.57 to -0.11)"
          else if ((dir === 'lower' && pt > 0) || (dir === 'higher' && pt < 0)) add('sign');
          const half = (hi - lo) / 2, sc = f || 1;
          if (pt < lo - tol * sc || pt > hi + tol * sc) add('pointOutsideCI'); else if (Math.abs((lo + hi) / 2 - pt) > 0.25 * half + 1.5 * tol * sc) add('asymmetric');
          if (Math.abs(pt) > LIMIT[q.outcome] || half <= 0) add('implausible');
          if (t.p) { const inc = lo < -tol * sc && hi > tol * sc, exc = lo > tol * sc || hi < -tol * sc; if ((t.p[0] !== '>' && t.p[1] <= 0.045 && inc) || (/[=>]/.test(t.p[0]) && t.p[1] >= 0.055 && exc)) add('pConflict'); }
          const range = flat(EV.strip(rec.abstract)); if (q.outcome === 'tir' && (/63(?:-| to )140|3\.5(?:-| to )7\.8|5\.6(?:-| to )10|100(?:-| to )180|70(?:-| to )140/.test(range) && !/70(?: mg\/dL)?(?:-| to )180|3\.9(?: mmol\/L)?(?:-| to )10/.test(range))) add('threshold');
        } else {
          if (pt <= 0 || lo <= 0) add('implausible'); else {
            const half = Math.log(hi / lo) / 2, rt = tol / lo;
            if (pt < lo - tol || pt > hi + tol) add('pointOutsideCI'); else if (Math.abs((Math.log(lo) + Math.log(hi)) / 2 - Math.log(pt)) > 0.2 * half + 1.5 * rt) add('asymmetric');
            if (t.p) { if ((t.p[0] !== '>' && t.p[1] <= 0.045 && lo < 1 - tol && hi > 1 + tol) || (/[=>]/.test(t.p[0]) && t.p[1] >= 0.055 && (lo > 1 + tol || hi < 1 - tol))) add('pConflict'); }
            const dir = EV.direction(t.s, o); if ((dir === 'lower' && lo > 1) || (dir === 'higher' && hi < 1)) add('sign');
          }
        }
        if (SUB.test(t.seg) || SUB.test(t.s.split(',')[0]) || SUB.test(t.after.slice(0, 50))) add('subgroup');
        if (!EV.verbatim(x.s, rec)) add('excluded');
        rows.push({ pmid: rec.pmid, doi: rec.doi, title: rec.title, author: rec.author, year: rec.year, journal: rec.journal, trialId: cur.trialId, measure, est: pt, lo, hi, unit: measure === 'MD' ? 'points' : '', printed: `${t.pt.trim()}${t.unit === '%' ? '%' : t.unit ? ' ' + t.unit : ''} (${t.lo.trim()} to ${t.hi.trim()})`, quote: x.s, hold, status: hold.length ? 'Held' : 'Usable', human: 'NotReviewed' });
      }
    }
    const best = rows.find(r => r.status === 'Usable') || rows[0] || null; if (best) best.also = [...new Set(rows.filter(r => r !== best && r.printed !== best.printed && !r.hold.includes('implausible')).map(r => r.printed))].slice(0, 4); // other results in the same abstract: a later time point may matter more
    return best;
  }

  // ---------- Random-effects summary: REML with Hartung-Knapp interval ----------
  function betacf(a, b, x) { let c = 1, d = 1 - (a + b) * x / (a + 1); d = 1 / (Math.abs(d) < 1e-300 ? 1e-300 : d); let h = d; for (let m = 1; m <= 300; m++) { let n = m * (b - m) * x / ((a + 2 * m - 1) * (a + 2 * m)); d = 1 / (1 + n * d); c = 1 + n / c; h *= d * c; n = -(a + m) * (a + b + m) * x / ((a + 2 * m) * (a + 2 * m + 1)); d = 1 / (1 + n * d); c = 1 + n / c; const e = d * c; h *= e; if (Math.abs(e - 1) < 1e-12) break; } return h; }
  const LG = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.001208650973866179, -0.000005395239384953];
  const lgam = x => { let y = x, t = x + 5.5; t -= (x + 0.5) * Math.log(t); let s = 1.000000000190015; for (const c of LG) s += c / ++y; return -t + Math.log(2.5066282746310005 * s / x); };
  const ibeta = (a, b, x) => { if (x <= 0) return 0; if (x >= 1) return 1; const f = Math.exp(lgam(a + b) - lgam(a) - lgam(b) + a * Math.log(x) + b * Math.log(1 - x)); return x < (a + 1) / (a + b + 2) ? f * betacf(a, b, x) / a : 1 - f * betacf(b, a, 1 - x) / b; };
  const tcrit = df => { let a = 0, b = 700; for (let k = 0; k < 80; k++) { const m = (a + b) / 2; ibeta(df / 2, 0.5, df / (df + m * m)) > 0.05 ? (a = m) : (b = m); } return a; };
  function meta(y, v) {
    const k = y.length, sum = f => y.reduce((s, _, i) => s + f(i), 0); let t2 = 0;
    for (let it = 0; it < 500; it++) { // Fisher scoring for REML
      const w = v.map(x => 1 / (x + t2)), W = sum(i => w[i]), mu = sum(i => w[i] * y[i]) / W, S2 = sum(i => w[i] ** 2), S3 = sum(i => w[i] ** 3);
      const g = sum(i => w[i] ** 2 * (y[i] - mu) ** 2) - W + S2 / W, I = S2 - 2 * S3 / W + (S2 / W) ** 2, n = Math.max(0, t2 + g / I); if (Math.abs(n - t2) < 1e-10) { t2 = n; break; } t2 = n;
    }
    const w = v.map(x => 1 / (x + t2)), W = sum(i => w[i]), est = sum(i => w[i] * y[i]) / W, seW = Math.sqrt(1 / W), q = sum(i => w[i] * (y[i] - est) ** 2) / (k - 1);
    const se = seW * Math.sqrt(Math.max(1, q)), t = tcrit(k - 1), w0 = v.map(x => 1 / x), W0 = sum(i => w0[i]), m0 = sum(i => w0[i] * y[i]) / W0, Q = sum(i => w0[i] * (y[i] - m0) ** 2);
    const pi = t * Math.sqrt(t2 + se * se);
    return { k, est, se, seWald: seW, lo: est - t * se, hi: est + t * se, piLo: est - pi, piHi: est + pi, tau2: t2, Q, I2: Math.max(0, 100 * (Q - (k - 1)) / Q) || 0, weights: w.map(x => x / W) };
  }
  /* One row per registered trial (earliest report). Differences in points and each kind of ratio are never mixed. Fewer than 3 trials: no summary. */
  function pool(rows, { confirmed = false } = {}) {
    const use = rows.filter(r => (confirmed ? r.human === 'Accepted' : r.status === 'Usable' && r.human !== 'Rejected')).sort((a, b) => (+a.year || 0) - (+b.year || 0) || String(a.pmid).localeCompare(String(b.pmid))), seen = new Set(), one = [];
    for (const r of use) { const k = r.trialId || 'p' + (r.pmid || r.doi); if (!seen.has(k)) { seen.add(k); one.push(r); } }
    const by = {}; one.forEach(r => (by[r.measure] ??= []).push(r));
    return Object.entries(by).map(([measure, R]) => {
      if (R.length < 3) return { measure, k: R.length, rows: R, call: 'Fewer than 3 trials: no summary' };
      const ln = measure !== 'MD', f = ln ? Math.log : x => x, g = ln ? Math.exp : x => x, y = R.map(r => f(r.est)), v = R.map(r => Math.max(1e-6, ((f(r.hi) - f(r.lo)) / 3.919928) ** 2)), m = meta(y, v);
      const loo = R.length > 3 ? y.map((_, j) => meta(y.filter((_, i) => i !== j), v.filter((_, i) => i !== j)).est) : [];
      return { measure, k: R.length, rows: R, est: g(m.est), lo: g(m.lo), hi: g(m.hi), piLo: g(m.piLo), piHi: g(m.piHi), I2: m.I2, tau2: m.tau2, weights: m.weights, looLo: loo.length ? g(Math.min(...loo)) : null, looHi: loo.length ? g(Math.max(...loo)) : null, call: '' };
    }).sort((a, b) => b.k - a.k);
  }

  // ---------- Retrieval ----------
  const lim = async (xs, n, f) => { const out = []; let k = 0; await Promise.all(Array.from({ length: Math.min(n, xs.length) }, async () => { while (k < xs.length) { const j = k++; out[j] = await f(xs[j]); } })); return out; };
  const get = async (fetchFn, url) => { const r = await fetchFn(url); if (!r.ok) throw new Error(`${new URL(url).hostname} returned ${r.status}`); return r.json(); };
  async function epmc(query, { max = 300, fetchFn = fetch } = {}) {
    const out = []; let cur = '*', hits = 0;
    while (out.length < max) { const d = await get(fetchFn, EPMC + new URLSearchParams({ query, format: 'json', resultType: 'core', pageSize: String(Math.min(100, max - out.length)), cursorMark: cur })), R = d.resultList?.result || []; hits = d.hitCount; out.push(...R); if (!R.length || !d.nextCursorMark || d.nextCursorMark === cur || out.length >= hits) break; cur = d.nextCursorMark; }
    return { hits, results: out };
  }
  const preQuery = q => EV.buildQuery(q, 'trials').replace(/ AND PUB_TYPE:"Randomized Controlled Trial" AND SRC:MED/, ' AND SRC:PPR');
  function trial(s) {
    const p = s.protocolSection || {}, st = p.statusModule || {}, sp = p.sponsorCollaboratorsModule?.leadSponsor || {};
    return { nct: p.identificationModule?.nctId || '', title: p.identificationModule?.briefTitle || '', acronym: p.identificationModule?.acronym || '', status: st.overallStatus || '', done: st.primaryCompletionDateStruct?.date || '', doneType: st.primaryCompletionDateStruct?.type || '', n: p.designModule?.enrollmentInfo?.count || 0, sponsor: sp.name || '', cls: sp.class || '', allocation: p.designModule?.designInfo?.allocation || '', hasResults: !!s.hasResults, arms: (p.armsInterventionsModule?.interventions || []).map(x => x.name).join('; '), why: st.whyStopped || '',
      pmids: (p.referencesModule?.references || []).filter(r => /RESULT|DERIVED/.test(r.type || '')).map(r => r.pmid).filter(Boolean) };
  }
  // Papers often omit the registry number, so a trial also counts as reported if its acronym or most of its title turns up. Errs towards "reported".
  const acro = t => [t.acronym, ...[...t.title.matchAll(/\(([^()]{4,20})\)/g)].map(m => m[1])].filter(a => a.length >= 4 && /[A-Z].*[A-Z0-9]/.test(a) && !/^(?:T[12]DM?|HbA1c|CGM|AID|HCL|CSII|SMBG|PLGS)$/i.test(a))[0] || '';
  const words = s => new Set(flat(s).toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 3));
  function sameTitle(a, b) { const A = words(a), B = words(b); let n = 0; A.forEach(w => { n += B.has(w); }); return A.size >= 5 && n / A.size >= 0.75; }
  async function registry(q, { max = 1000, fetchFn = fetch, now = new Date() } = {}) {
    const { i, p } = EV.question(q), or = ts => ts.map(t => `"${t.replace(/"/g, '')}"`).join(' OR '), out = []; let tok = '', total = 0;
    do {
      const d = await get(fetchFn, CTG + new URLSearchParams({ 'query.intr': or(i.terms), 'query.cond': or(p.terms), 'filter.advanced': 'AREA[StudyType]INTERVENTIONAL AND AREA[DesignAllocation]RANDOMIZED', pageSize: '100', countTotal: 'true', ...(tok ? { pageToken: tok } : {}),
        fields: 'NCTId,BriefTitle,Acronym,OverallStatus,WhyStopped,PrimaryCompletionDate,PrimaryCompletionDateType,EnrollmentCount,LeadSponsorName,LeadSponsorClass,DesignAllocation,HasResults,InterventionName,ReferencePMID,ReferenceType' }));
      total = d.totalCount ?? total; out.push(...(d.studies || []).map(trial)); tok = d.nextPageToken;
    } while (tok && out.length < max);
    const on = out.filter(t => EV.find(t.title + '. ' + t.arms, i.terms)), read = out.length; out.length = 0; out.push(...on); // the registry search is loose ("HCl" is not HCL): keep trials that name the intervention
    const cut = new Date(now); cut.setFullYear(cut.getFullYear() - 2); const c = cut.toISOString().slice(0, 7);
    const due = out.filter(t => t.status === 'COMPLETED' && t.done && t.done.slice(0, 7) <= c);
    const ask = due.filter(t => !t.hasResults && !t.pmids.length), hits = await lim(ask, 5, async t => (await get(fetchFn, EPMC + new URLSearchParams({ query: `"${t.nct}"` + (acro(t) ? ` OR (TITLE_ABS:"${acro(t).replace(/["\\]/g, '')}" AND TITLE_ABS:diabetes)` : ''), format: 'json', resultType: 'idlist', pageSize: '1' }))).hitCount);
    const left = ask.filter((_, k) => hits[k] === 0), alike = await lim(left, 5, async t => { const w = [...words(t.title)].slice(0, 12); return w.length < 5 ? false : (await get(fetchFn, EPMC + new URLSearchParams({ query: `TITLE:(${w.slice(0, 6).join(' AND ')}) AND SRC:MED`, format: 'json', resultType: 'lite', pageSize: '10' }))).resultList?.result?.some(r => sameTitle(t.title, r.title || '')) || false; });
    const silent = left.filter((_, k) => !alike[k]).sort((a, b) => b.n - a.n);
    return { total, read, matched: out.length, due: due.length, silent, silentN: silent.length, silentPeople: silent.reduce((s, t) => s + t.n, 0), running: out.filter(t => /RECRUITING|ACTIVE|ENROLLING/.test(t.status)).length, stopped: out.filter(t => /TERMINATED|WITHDRAWN/.test(t.status)).length };
  }

  // ---------- Rising topics: which phrases are more common in the last 3 years than before (log-odds, z ≥ 2) ----------
  const STOP = new Set('a an the of in on for to and or with without by from at as is are was were be been that this these those than then it its we our their they which who whom not no nor but if into over under between within during after before per via vs versus using use used both each all any more most less least other others such may can could should would will also however there while when where had has have having did does do done being about only same very two one three four five six first second third mean median p ci sd n m h d kg g l min day days week weeks month percentage percent point points serious adverse event events phase extension above below months year years baseline group groups arm arms study studies trial trials randomized randomised controlled control participants patients people adults results result methods method conclusions conclusion background objective aim aims significant significantly difference differences compared comparison respectively higher lower increase increased decrease decreased reduced reduction primary secondary outcome outcomes end endpoint analysis data total among including included assigned received show showed shown change changes versus evaluate assess assessed evaluated type diabetes mellitus t1d t2d t1dm t2dm level levels glucose clinical treatment intervention interventions trials follow up registered clinicaltrials gov number funding effect effects associated improved improvement improve improvements confidence interval standard care usual well'.split(' '));
  function grams(rec) { const g = new Set(); for (const part of flat(rec.title + '. ' + EV.strip(rec.abstract)).toLowerCase().split(/[^a-z0-9\- ]+/)) { const w = part.split(/\s+/).filter(x => /[a-z]/.test(x) && x.length > 2); for (let i = 0; i < w.length; i++) for (let n = 2; n <= 3 && i + n <= w.length; n++) { const p = w.slice(i, i + n); if (!STOP.has(p[0]) && !STOP.has(p[n - 1]) && p.filter(x => STOP.has(x)).length < n - 1) g.add(p.join(' ')); } } return g; }
  function rising(recs, { year = new Date().getFullYear(), span = 3, top = 10 } = {}) {
    const A = recs.filter(r => +r.year > year - span), B = recs.filter(r => +r.year && +r.year <= year - span); if (A.length < 15 || B.length < 15) return { recent: A.length, earlier: B.length, terms: [] };
    const ca = new Map(), cb = new Map(); A.forEach(r => grams(r).forEach(g => ca.set(g, (ca.get(g) || 0) + 1))); B.forEach(r => grams(r).forEach(g => cb.set(g, (cb.get(g) || 0) + 1)));
    const T = [...ca].filter(([, a]) => a >= 4).map(([term, a]) => { const b = cb.get(term) || 0, lo = Math.log((a + 0.5) / (A.length - a + 0.5)) - Math.log((b + 0.5) / (B.length - b + 0.5)); return { term, recent: a, earlier: b, z: lo / Math.sqrt(1 / (a + 0.5) + 1 / (A.length - a + 0.5) + 1 / (b + 0.5) + 1 / (B.length - b + 0.5)) }; }).filter(t => t.z >= 2).sort((x, y) => y.z - x.z || y.term.length - x.term.length), out = [];
    for (const t of T) { if (!out.some(o => o.term.includes(t.term) || t.term.includes(o.term))) out.push(t); if (out.length >= top) break; }
    return { recent: A.length, earlier: B.length, terms: out };
  }

  /* Randomised trials per intervention × outcome. An empty cell is a gap in this search, not proof that no trial exists. */
  async function gapMap(population, { fetchFn = fetch } = {}) {
    const cells = Object.keys(EV.INTERVENTIONS).flatMap(intervention => Object.keys(EV.OUTCOMES).map(outcome => ({ intervention, outcome })));
    const n = await lim(cells, 5, async c => (await get(fetchFn, EPMC + new URLSearchParams({ query: EV.buildQuery({ ...c, population }, 'trials'), format: 'json', resultType: 'idlist', pageSize: '1' }))).hitCount);
    return cells.map((c, k) => ({ ...c, n: n[k] }));
  }

  function mineRecords(recs, q) { return recs.map(r => effect(r, q)).filter(Boolean); }
  /* The whole run. A source that fails is reported as failed, never as "nothing found". */
  async function mine(q, { max = 300, fetchFn = fetch, now = new Date() } = {}) {
    const [T, P, R] = await Promise.allSettled([epmc(EV.buildQuery(q, 'trials'), { max, fetchFn }), epmc(preQuery(q), { max: 25, fetchFn }), registry(q, { fetchFn, now })]);
    if (T.status === 'rejected') throw T.reason;
    const recs = T.value.results.map(EV.record), rows = mineRecords(recs, q), err = x => (x.status === 'rejected' ? x.reason.message : '');
    return { ruleset: RULESET, q, retrieved: now.toISOString(), queries: { trials: EV.buildQuery(q, 'trials'), preprints: preQuery(q) }, hits: T.value.hits, read: recs.length, rows, rising: rising(recs, { year: now.getFullYear() }),
      preprints: P.status === 'fulfilled' ? { hits: P.value.hits, list: P.value.results.map(r => ({ title: EV.strip(r.title).trim(), doi: r.doi || '', year: r.pubYear || '', date: r.firstPublicationDate || '', server: r.bookOrReportDetails?.publisher || '' })).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5) } : { error: err(P) },
      registry: R.status === 'fulfilled' ? R.value : { error: err(R) } };
  }
  const COLS = ['pmid', 'doi', 'trialId', 'author', 'year', 'journal', 'title', 'measure', 'est', 'lo', 'hi', 'unit', 'printed', 'quote', 'status', 'hold', 'human'];
  const cell = v => { let s = Array.isArray(v) ? v.join('; ') : typeof v === 'number' ? String(+v.toFixed(4)) : String(v ?? ''); if (typeof v !== 'number' && /^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
  const toCSV = rows => [COLS.join(','), ...rows.map(r => COLS.map(c => cell(r[c])).join(','))].join('\n');

  const api = { RULESET, HOLD, tuples, effect, mineRecords, meta, pool, tcrit, epmc, registry, trial, rising, gapMap, mine, toCSV };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.MX = api;
})(typeof self !== 'undefined' ? self : this);
