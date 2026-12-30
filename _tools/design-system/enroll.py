#!/usr/bin/env python3
"""Enrol / un-enrol the PTF design system stylesheet on every public page.

The link is injected inside the shared shell-assets block
(``<!--ptf-shell-assets--> … <!--/ptf-shell-assets-->``) so that
``tools/sync_site_shell.py`` (which strips that block before hashing) keeps
treating page content as unchanged. The block is also the last thing in
``<head>``, which is what makes the design layer win ties against
``assets/css/style.css`` and per-page ``<style>`` blocks.

Usage:
    python _tools/design-system/enroll.py            # add / refresh the link
    python _tools/design-system/enroll.py --check    # verify, non-zero on drift
    python _tools/design-system/enroll.py --remove   # roll the layer back
"""
from __future__ import annotations

import argparse
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
VERSION = "20261230-1"
MARKER = "<!--ptf-shell-assets-->"
END = "<!--/ptf-shell-assets-->"
LINK = f'<link rel="stylesheet" href="/assets/css/design-system.css?v={VERSION}">'
SKIP = ("crm/", "_tools/", "docs/", "docs-deploy/", "node_modules/", ".git/")


def pages() -> list[pathlib.Path]:
    out = []
    for path in sorted(ROOT.rglob("*.html")):
        rel = path.relative_to(ROOT).as_posix()
        if rel.startswith(SKIP):
            continue
        try:
            text = path.read_text(encoding="utf-8")
        except (UnicodeDecodeError, OSError):
            continue
        if MARKER in text and END in text:
            out.append(path)
    return out


def enroll(text: str) -> str:
    if LINK in text:
        return text
    head, sep, tail = text.partition(END)
    if not sep:
        return text
    return head + LINK + sep + tail


def strip(text: str) -> str:
    if LINK not in text:
        return text
    return text.replace(LINK, "")


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--remove", action="store_true")
    args = ap.parse_args(argv)

    files = pages()
    changed = 0
    for path in files:
        before = path.read_text(encoding="utf-8")
        after = strip(before) if args.remove else enroll(before)
        if after != before:
            changed += 1
            if not args.check:
                path.write_text(after, encoding="utf-8")

    missing = [p.relative_to(ROOT).as_posix() for p in files
               if LINK not in p.read_text(encoding="utf-8")]

    if args.check:
        bad = missing if not args.remove else [p for p in missing if False]
        print(f"{len(files)} pages scanned; {len(bad)} missing the design layer")
        return 1 if bad else 0

    verb = "removed from" if args.remove else "enrolled on"
    print(f"{len(files)} pages scanned; design layer {verb} {changed}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
