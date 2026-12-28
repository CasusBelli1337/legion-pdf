#!/usr/bin/env python3
"""Does a search mark cover the word it found? Measured against the ink.

For every word on every page of each PDF: where the app's matcher puts the
padded mark (qa/search-marks.ts, the app's own code under Node) against where
the word's ink really is in a 300 dpi picture of the page (MuPDF, an engine the
app does not use). Prints, per file, how many words have ink outside their mark
and the worst overhang, for the glyph geometry ("now") and for the even-split
estimate it replaced ("before"). Exit 1 when any word has ink outside its mark.

    bash qa/search-marks.sh <file.pdf> [<file.pdf> ...]      # needs: pip install pymupdf
    VERBOSE=1 bash qa/search-marks.sh <file.pdf>             # lists every word with ink outside

MuPDF and pdf.js do not always agree where a word ends (a narrow blank between
two table cells, or between two recognized words of a scan). A MuPDF word that
no mark touches as typed is asked for again with one blank inside; found that
way it is measured like any other and counted under "split".
"""
import json
import os
import subprocess
import sys
import tempfile

import pymupdf

DPI = 300
SCALE = DPI / 72
# A pixel this dark (0 = black) is ink. Lighter is paper or the soft edge of a letter.
INK = 160
# Ink this far outside a mark is rounding, not a leak (one pixel at 300 dpi is 0.24 pt).
TOLERANCE_PT = 0.3


def ink_box(pixmap, rect):
    """The tight box of the dark pixels inside `rect` (points, top-left origin), or None."""
    x0, y0 = max(0, int(rect.x0 * SCALE)), max(0, int(rect.y0 * SCALE))
    x1, y1 = min(pixmap.width, int(rect.x1 * SCALE) + 1), min(pixmap.height, int(rect.y1 * SCALE) + 1)
    samples, stride = pixmap.samples, pixmap.stride
    left = top = None
    right = bottom = -1
    for row in range(y0, y1):
        line = samples[row * stride + x0: row * stride + x1]
        dark = [i for i, value in enumerate(line) if value < INK]
        if not dark:
            continue
        top = row if top is None else top
        bottom = row
        left = dark[0] if left is None else min(left, dark[0])
        right = max(right, dark[-1])
    if top is None:
        return None
    return ((x0 + left) / SCALE, top / SCALE, (x0 + right + 1) / SCALE, (bottom + 1) / SCALE)


def overhang(ink, marks, height):
    """How far the ink sticks out of the marks that touch it, in points; None when no mark touches it."""
    ix0, iy0, ix1, iy1 = ink
    best = None
    for mark in marks:
        # Marks are PDF user space (origin bottom-left); the ink box is top-left.
        mx0, mx1 = mark["x"], mark["x"] + mark["width"]
        my0, my1 = height - mark["y"] - mark["height"], height - mark["y"]
        if mx1 <= ix0 or mx0 >= ix1 or my1 <= iy0 or my0 >= iy1:
            continue
        out = max(mx0 - ix0, ix1 - mx1, my0 - iy0, iy1 - my1, 0.0)
        best = out if best is None else min(best, out)
    return best


def ask(node_script, pdf_path, queries):
    """The app's marks for each (page, query)."""
    if not queries:
        return {}
    with tempfile.TemporaryDirectory() as tmp:
        q, o = os.path.join(tmp, "q.json"), os.path.join(tmp, "o.json")
        json.dump([{"page": page, "query": query} for page, query in queries], open(q, "w"))
        subprocess.run(["node", node_script, pdf_path, q, o], check=True)
        return {(a["page"], a["query"]): a for a in json.load(open(o))}


def with_a_blank(node_script, pdf_path, missed):
    """For each word no mark touched as typed: the same word with one blank inside, where THAT is found."""
    splits = {key: [key[1][:at] + " " + key[1][at:] for at in range(1, len(key[1]))] for key in missed}
    answers = ask(node_script, pdf_path, sorted({(key[0], s) for key, each in splits.items() for s in each}))
    found = {}
    for key, each in splits.items():
        # A split can also be found somewhere else on the page; the ink decides which marks count.
        hits = [answers[(key[0], s)] for s in each if answers[(key[0], s)]["marks"]]
        if hits:
            found[key] = {"marks": [m for h in hits for m in h["marks"]],
                          "oldMarks": [m for h in hits for m in h["oldMarks"]],
                          "approximate": max(h["approximate"] for h in hits),
                          "unplaced": max(h["unplaced"] for h in hits)}
    return found


def flat(answer, key):
    return [mark for hit in answer[key] for mark in hit]


def inks_of(document):
    """Every word with its ink box in the page's own (unturned) space: (page, word, box or None)."""
    inks = []
    for number, page in enumerate(document, start=1):
        pixmap = page.get_pixmap(dpi=DPI, colorspace=pymupdf.csGRAY, alpha=False)
        for word in page.get_text("words"):
            if not any(c.isalnum() for c in word[4]):
                continue
            # MuPDF gives words in the unturned page; the picture is the page as displayed.
            shown = pymupdf.Rect(word[:4]) * page.rotation_matrix
            shown.normalize()
            ink = ink_box(pixmap, shown)
            if ink is not None:
                ink = pymupdf.Rect(ink) * page.derotation_matrix
                ink.normalize()
            inks.append((number, word[4], None if ink is None else (ink.x0, ink.y0, ink.x1, ink.y1)))
    return inks


def measure(node_script, pdf_path):
    document = pymupdf.open(pdf_path)
    heights = {number: page.mediabox.height for number, page in enumerate(document, start=1)}
    inks = inks_of(document)
    answers = ask(node_script, pdf_path, sorted({(n, text) for n, text, _ in inks}))
    # A word no mark touches as typed (its hits may all be elsewhere on the page) is asked for again.
    untouched = {(n, text) for n, text, box in inks
                 if box is not None and overhang(box, flat(answers[(n, text)], "marks"), heights[n]) is None}
    retried = with_a_blank(node_script, pdf_path, sorted(untouched))
    totals = {"words": 0, "blank": 0, "split": 0, "approximate": 0, "unplaced": 0,
              "now": {"out": 0, "missed": 0, "worst": 0.0, "worst_word": ""},
              "before": {"out": 0, "missed": 0, "worst": 0.0, "worst_word": ""}}
    for number, text, box in inks:
        if box is None:
            totals["blank"] += 1  # invisible text (a text-recognition layer) or white on white
            continue
        key = (number, text)
        answer = retried.get(key, answers[key])
        totals["words"] += 1
        totals["split"] += 1 if key in retried else 0
        totals["approximate"] += 1 if answer["approximate"] else 0
        totals["unplaced"] += 1 if answer["unplaced"] else 0
        for label, marks_key in (("now", "marks"), ("before", "oldMarks")):
            out = overhang(box, flat(answer, marks_key), heights[number])
            side = totals[label]
            if out is None:
                side["missed"] += 1
                out = box[2] - box[0]
            if out > TOLERANCE_PT:
                side["out"] += 1
                if label == "now" and os.environ.get("VERBOSE"):
                    print(f"    out {out:5.1f} pt: {text!r} page {number} ink {[round(v, 1) for v in box]}")
            if out > side["worst"]:
                side["worst"], side["worst_word"] = out, f"{text} (page {number})"
    return totals


def main():
    node_script, files = sys.argv[1], sys.argv[2:]
    failed = False
    print(f"{'file':34} {'words':>6} | {'BEFORE out':>10} {'missed':>6} {'worst pt':>8} | "
          f"{'NOW out':>7} {'missed':>6} {'worst pt':>8} | whole-run unplaced split")
    for path in files:
        t = measure(node_script, os.path.abspath(path))
        b, n = t["before"], t["now"]
        print(f"{os.path.basename(path)[:34]:34} {t['words']:6d} | {b['out']:10d} {b['missed']:6d} {b['worst']:8.1f} | "
              f"{n['out']:7d} {n['missed']:6d} {n['worst']:8.1f} | {t['approximate']:9d} {t['unplaced']:8d} {t['split']:5d}")
        if n["out"] or n["missed"]:
            failed = True
            print(f"    worst now: {n['worst_word']}")
        if t["blank"]:
            print(f"    {t['blank']} words draw no ink (invisible text) and were not measured")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
