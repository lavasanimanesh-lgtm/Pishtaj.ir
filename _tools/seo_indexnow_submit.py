#!/usr/bin/env python3
"""IndexNow instant-indexing submitter for pishtaj.ir (Bing / ChatGPT Search / Copilot / Yandex).

Reads all local sub-sitemaps (or explicit --url arguments) and submits canonical
public URLs to https://api.indexnow.org/indexnow using the root key file.
"""
from __future__ import annotations

import argparse
import json
import pathlib
import re
import sys
import urllib.error
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
HOST = "pishtaj.ir"
KEY = "f8a3c91e74d205b69e1c4a82d70f35b1"
KEY_LOCATION = f"https://{HOST}/{KEY}.txt"
ENDPOINT = "https://api.indexnow.org/indexnow"


def collect_sitemap_urls() -> list[str]:
    urls: list[str] = []
    seen: set[str] = set()
    for sm in sorted(ROOT.glob("sitemap-*.xml")):
        if sm.name == "sitemap-index.xml":
            continue
        text = sm.read_text(encoding="utf-8", errors="ignore")
        for loc in re.findall(r"<loc>([^<]+)</loc>", text):
            u = loc.strip()
            if u.startswith(f"https://{HOST}/") and u not in seen:
                seen.add(u)
                urls.append(u)
    return urls


def build_payload(urls: list[str]) -> dict:
    return {
        "host": HOST,
        "key": KEY,
        "keyLocation": KEY_LOCATION,
        "urlList": urls,
    }


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Submit pishtaj.ir URLs to IndexNow.")
    ap.add_argument("--url", action="append", default=[], help="Specific URL(s) to submit")
    ap.add_argument("--all", action="store_true", help="Submit all canonical URLs from sitemaps")
    ap.add_argument("--dry-run", action="store_true", help="Print payload summary without network request")
    ap.add_argument("--batch-size", type=int, default=500, help="Max URLs per IndexNow POST (max 10000)")
    args = ap.parse_args(argv)

    key_file = ROOT / f"{KEY}.txt"
    if not key_file.is_file() or key_file.read_text(encoding="utf-8").strip() != KEY:
        print(f"ERROR: Missing or invalid IndexNow key file: {key_file}", file=sys.stderr)
        return 2

    urls = list(dict.fromkeys(args.url)) if args.url else (collect_sitemap_urls() if args.all or args.dry_run else [])
    if not urls:
        print("ERROR: Specify --all or one or more --url https://pishtaj.ir/...", file=sys.stderr)
        return 2

    bs = max(1, min(10000, args.batch_size))
    batches = [urls[i : i + bs] for i in range(0, len(urls), bs)]

    if args.dry_run:
        print(json.dumps({"ok": True, "dryRun": True, "host": HOST, "keyLocation": KEY_LOCATION, "totalUrls": len(urls), "batches": len(batches), "sample": urls[:5]}, ensure_ascii=False, indent=2))
        return 0

    for idx, batch in enumerate(batches, 1):
        data = json.dumps(build_payload(batch)).encode("utf-8")
        req = urllib.request.Request(ENDPOINT, data=data, headers={"Content-Type": "application/json; charset=utf-8"}, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=20) as resp:
                print(f"Batch {idx}/{len(batches)} ({len(batch)} URLs): HTTP {resp.status}")
        except urllib.error.HTTPError as e:
            print(f"Batch {idx}/{len(batches)} FAILED: HTTP {e.code} {e.reason}", file=sys.stderr)
            return 1
        except Exception as e:
            print(f"Batch {idx}/{len(batches)} ERROR: {e}", file=sys.stderr)
            return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
