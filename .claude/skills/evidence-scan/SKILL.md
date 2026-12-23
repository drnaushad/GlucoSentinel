---
name: evidence-scan
description: Find and log the latest evidence (papers, trials, preprints) on a diabetes-AI question using PubMed, BioMCP, Clinical Trials, bioRxiv/medRxiv and the NotebookLM notebook "diabetes-ai". Use before a design decision, when adding a clinical constant, or when asked for recent literature.
---

# Evidence scan

## Sources, in order
1. NotebookLM `diabetes-ai` (alias): `notebook_query` for what the curated corpus already says; `source_get_content` on `artificial-intelligence-in-diabetes_f8662e.pdf` for the field map.
2. PubMed: `search_articles` (3–5 key terms, `date_from` = last 2 years, `sort: pub_date`), then `get_article_metadata` for abstracts + DOIs.
3. BioMCP: `search` with `entity: article` (keywords) or `entity: trial` (condition + intervention, `status: recruiting`).
4. Clinical Trials connector for endpoints (`analyze_endpoints`); bioRxiv/medRxiv for preprints (label as not peer-reviewed).

## Rules
- Cite every paper with its DOI as a link; say "According to PubMed" when the facts came from it.
- Grade each finding: design (RCT / prospective / retrospective / in silico / review), n, external validation yes/no.
- In-silico or single-dataset results never justify a clinical threshold.
- Append to `docs/EVIDENCE.md` under the right heading: one line per paper, `Author Year — finding (design, n). [doi](https://doi.org/...)`.
- Keep the log short: what changes a decision, not everything found.
