#!/usr/bin/env python3
"""The battery's records as a table.

    battery-report.py <battery folder> <run label> [<earlier run label>]

Reads `<folder>/runs/<label>/*.json` (written by battery.test.ts) and
`<folder>/meta.tsv` (id, producer, kind, text layer, stamped, pages), grades
each document on the fixed rubric and prints Markdown: one row per document,
then totals by producer and by kind. With an earlier run it adds its verdicts
beside the new ones. Documents are named by their anonymous ids only.
"""
import glob, json, os, sys, collections, subprocess, unicodedata

SCAN_LOST_SHARE, LOST_SHARE, OFF_PAGE_SHARE, OFF_LINE_SHARE, NUMBERS_SHARE = 0.03, 0.005, 0.01, 0.02, 0.02
STAMP_LETTERS = 200
CUT_WORDS = 3

def verdict(rec):
    """The worst class a document falls into; the order is the order of harm."""
    if 'failed' in rec: return 'A export failed'
    m = rec['metrics']; words = max(1, m['sourceWords'])
    # A scan's words are read twice (the file's OCR layer, or ours, against Word's page): misreads are not losses.
    lost_share = SCAN_LOST_SHARE if is_scan(rec) else LOST_SHARE
    # The court's e-filing stamp is left out on purpose and the receipt says so: its letters are not a silent loss.
    announced = STAMP_LETTERS if any('stamps were left out' in note for note in rec.get('notes', [])) else 0
    if m['lostChars'] - announced > max(40, lost_share * m['sourceChars']): return 'B text lost'
    if m['pagesOut'] != m['pagesIn']: return 'C page count'
    off_share = SCAN_LOST_SHARE if is_scan(rec) else OFF_PAGE_SHARE
    if m['lettersOffPage'] - announced > max(40, off_share * m['sourceChars']): return 'D words on another page'
    if m['lineNumbers'] and m['numbersOffLines'] > NUMBERS_SHARE * m['lineNumbers']: return 'E numbers off lines'
    if m['wordsOffLine'] > OFF_LINE_SHARE * words: return 'F words off their line'
    # Words in the file and on the page, but drawn with their top or bottom cut off by a line box or a table row.
    if rec.get('cutWords', 0) >= CUT_WORDS: return 'F text cut off by its box'
    return 'G clean'

def marks(rec):
    k = rec.get('marks')
    if not k: return '–'
    return f"{k['blanksKept']}/{k['blanks']}; {k['leadersKept']}/{k['leaders']}"

def is_scan(rec):
    return rec.get('scannedPages', 0) > 0.5 * rec['metrics']['pagesIn'] if 'metrics' in rec else False

def edit_verdict(rec):
    """Typing a sentence in: did the document gain a page (the measure every run has), and did the page hold."""
    e = rec.get('edit')
    if not e or e.get('page') is None: return 'n/a'
    if e['pagesAfter'] > e['pagesBefore']: return 'adds a page'
    if e['numbersMoved'] > 0 or e['onGridShare'] < 0.9: return 'page shifts'
    return 'holds'

def cut_verdict(rec):
    """Deleting a sentence: the page count never grows and the numbers stay; did the text after it close up through the page turn."""
    e = rec.get('cut')
    if not e or e.get('page') is None: return 'n/a'
    if e['pagesAfter'] > e['pagesBefore'] or e['numbersMoved'] > 0: return 'page shifts'
    return 'closes up' if e.get('ranOn') else 'leaves a gap'

def page_letters(pdf):
    """Letters and digits of each page, read with pdftotext."""
    text = subprocess.run(['pdftotext', pdf, '-'], capture_output=True).stdout.decode('utf8', 'replace')
    return [collections.Counter(c for c in unicodedata.normalize('NFKD', page).lower() if c.isascii() and c.isalnum()) for page in text.split('\f')]

def letters_off_page(folder, label, rec):
    """For a record made before the battery counted them: each source page's letters against the export's same page."""
    source, export = page_letters(f"{folder}/src/{rec['name']}.pdf"), page_letters(f"{folder}/runs/{label}/{rec['name']}.word.pdf")
    off = 0
    for index, letters in enumerate(source):
        if index + 1 in rec.get('picturePages', []): continue
        held = export[index] if index < len(export) else collections.Counter()
        off += sum(max(0, count - held[letter]) for letter, count in letters.items())
    return off

def load(folder, label):
    recs = {os.path.basename(p)[:-5]: json.load(open(p)) for p in sorted(glob.glob(f'{folder}/runs/{label}/*.json')) if not p.endswith('.probes.json')}
    for name, rec in recs.items():
        probes = f'{folder}/runs/{label}/{name}.probes.json'
        if os.path.exists(probes): rec.update(json.load(open(probes)))
        if 'metrics' in rec and 'lettersOffPage' not in rec['metrics']:
            rec['metrics']['lettersOffPage'] = letters_off_page(folder, label, rec)
            json.dump(rec, open(f'{folder}/runs/{label}/{name}.json', 'w'), indent=1)
    return recs

def row(name, rec, meta, earlier):
    if 'failed' in rec:
        return f"| {name} | {' | '.join(meta)} | FAILED: {rec['failed'][:60]} ||||||||| {verdict(rec)} |"
    m, s = rec['metrics'], rec['shape']
    cells = [name, *meta, f"{m['pagesIn']}→{m['pagesOut']}", f"{m['lostChars']}/{m['sourceChars']}", str(m['extraChars']),
             str(m['lettersOffPage']), str(m['wordsOffLine']), f"{m['worstMedianDy']:.1f}",
             f"{m['numbersOffLines']}/{m['lineNumbers']}" if m['lineNumbers'] else '–', s['numbersIn'],
             f"{m['paragraphsPerLine']:.2f}", str(s['footnotes']), str(s['tables']), marks(rec), edit_verdict(rec), cut_verdict(rec), verdict(rec)]
    if earlier is not None: cells.append(verdict(earlier.get(name, {'failed': 'absent'})) if name in earlier else '–')
    return '| ' + ' | '.join(cells) + ' |'

def totals(title, recs, metas, index):
    by = collections.defaultdict(collections.Counter)
    for name, rec in recs.items(): by[metas.get(name, ['?'] * 5)[index]][verdict(rec)[0]] += 1
    out = [f'\n### By {title}\n', '| ' + title + ' | files | clean (G) | off line (F) | numbers (E) | other page (D) | page count (C) | text lost (B) | failed (A) |', '|---|---|---|---|---|---|---|---|---|']
    for key, c in sorted(by.items()):
        out.append(f"| {key} | {sum(c.values())} | " + ' | '.join(str(c.get(k, 0)) for k in 'GFEDCBA') + ' |')
    return out

def main():
    folder, label = sys.argv[1], sys.argv[2]
    recs = load(folder, label); earlier = load(folder, sys.argv[3]) if len(sys.argv) > 3 else None
    metas = {l.split('\t')[0]: l.rstrip('\n').split('\t')[1:6] for l in open(f'{folder}/meta.tsv')}
    head = ['id', 'producer', 'kind', 'text', 'stamp', 'pages', 'pages in→out', 'letters lost', 'letters extra', 'letters on another page', 'off line', 'worst median dy', 'numbers off', 'numbers in', 'paras/line', 'footnotes', 'tables', 'blanks kept; leaders kept', 'type a sentence', 'delete a sentence', 'verdict'] + (['before'] if earlier is not None else [])
    out = [f'# Battery run `{label}` – {len(recs)} documents\n', '| ' + ' | '.join(head) + ' |', '|' + '---|' * len(head)]
    out += [row(name, rec, metas.get(name, ['?'] * 5), earlier) for name, rec in recs.items()]
    counts = collections.Counter(verdict(r) for r in recs.values()); edits = collections.Counter(edit_verdict(r) for r in recs.values()); cuts = collections.Counter(cut_verdict(r) for r in recs.values())
    out += ['\n### Verdicts\n'] + [f'- {k}: {v}' for k, v in sorted(counts.items())] + ['\n### Editing probe: a sentence typed in\n'] + [f'- {k}: {v}' for k, v in sorted(edits.items())] + ['\n### Editing probe: a sentence deleted\n'] + [f'- {k}: {v}' for k, v in sorted(cuts.items())]
    kept = [r['marks'] for r in recs.values() if r.get('marks')]
    out += ['\n### Drawn marks\n', f"- blanks to sign kept: {sum(k['blanksKept'] for k in kept)} of {sum(k['blanks'] for k in kept)}", f"- rows of leader dots kept: {sum(k['leadersKept'] for k in kept)} of {sum(k['leaders'] for k in kept)}"]
    out += totals('producer', recs, metas, 0) + totals('kind', recs, metas, 1)
    print('\n'.join(out))

main()
