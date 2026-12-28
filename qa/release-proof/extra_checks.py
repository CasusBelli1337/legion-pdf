#!/usr/bin/env python3
"""Optional second opinions for the release proof, from libraries the repo does
not ship: qpdf (through pikepdf) and MuPDF (through pymupdf). Each part runs
only when its library is installed; the JSON says which ran.

    extra_checks.py <file.pdf> <dump path>   ->   JSON on stdout:
      { "pikepdf": {"ran", "unreachable": [...], "pieces": N} | {"ran": false},
        "pymupdf": {"ran", ...} | {"ran": false} }

Everything both libraries could read is written to <dump path>, which is searched for the redacted terms by the caller (scan-bytes.mjs), so
the list of encodings lives in one place.
"""
import json
import sys


def with_pikepdf(path, out):
    try:
        import pikepdf
    except ImportError:
        return {"ran": False}
    report = {"ran": True, "unreachable": [], "pieces": 0, "error": None}
    try:
        with pikepdf.open(path) as pdf:
            reached, stack = set(), [pdf.trailer]
            while stack:
                node = stack.pop()
                if not isinstance(node, pikepdf.Object):
                    continue
                if node.is_indirect:
                    if node.objgen in reached:
                        continue
                    reached.add(node.objgen)
                if isinstance(node, pikepdf.Stream):
                    stack.extend(node.stream_dict.values())
                elif isinstance(node, pikepdf.Dictionary):
                    stack.extend(node.values())
                elif isinstance(node, pikepdf.Array):
                    stack.extend(list(node))
            for obj in pdf.objects:
                if not isinstance(obj, pikepdf.Object) or not obj.is_indirect:
                    continue
                is_stream = isinstance(obj, pikepdf.Stream)
                kind = str(obj.stream_dict.get("/Type", "")) if is_stream else ""
                if kind in ("/XRef", "/ObjStm"):
                    continue
                if obj.objgen not in reached:
                    report["unreachable"].append("%d %d (%s)" % (obj.objgen[0], obj.objgen[1], kind or type(obj).__name__))
                try:
                    out.write(obj.unparse(resolved=True) + b"\n")
                    if is_stream:
                        try:
                            out.write(obj.read_bytes() + b"\n")
                        except Exception:
                            out.write(obj.read_raw_bytes() + b"\n")
                    report["pieces"] += 1
                except Exception:
                    pass
    except Exception as error:
        report["error"] = str(error)
    return report


def with_pymupdf(path, out):
    try:
        import pymupdf
    except ImportError:
        return {"ran": False}
    report = {"ran": True, "pages": 0, "error": None}
    try:
        doc = pymupdf.open(path)
        parts = [json.dumps(doc.metadata), doc.get_xml_metadata() or "", json.dumps(doc.get_toc())]
        for name in doc.embfile_names():
            parts.append(name)
            parts.append(doc.embfile_get(name).decode("latin1"))
        for page in doc:
            report["pages"] += 1
            text = page.get_text()
            parts.append(text)
            parts.append("".join(text.split()))
            for annot in page.annots() or []:
                parts.append(json.dumps(annot.info))
            for widget in page.widgets() or []:
                parts.append("%s=%s" % (widget.field_name, widget.field_value))
            for link in page.get_links():
                parts.append(json.dumps({key: str(value) for key, value in link.items()}))
        out.write("\n".join(parts).encode("utf-8", "replace"))
    except Exception as error:
        report["error"] = str(error)
    return report


def main():
    path, dump = sys.argv[1:3]
    with open(dump, "wb") as out:
        result = {"pikepdf": with_pikepdf(path, out), "pymupdf": with_pymupdf(path, out)}
    json.dump(result, sys.stdout)


if __name__ == "__main__":
    main()
