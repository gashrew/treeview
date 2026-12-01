"""Small, polite Wikidata client: batched, throttled, retried and cached on disk.

Only the standard library is used, so the weekly GitHub job needs no installs.
"""
from __future__ import annotations

import hashlib
import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

USER_AGENT = "TreeView/0.1 (https://github.com/gashrew/treeview; family history research tool)"
SPARQL = "https://query.wikidata.org/sparql"
API = "https://www.wikidata.org/w/api.php"
CACHE = Path(os.environ.get("WD_CACHE", Path(__file__).parent / ".cache"))
# Wikidata's query service currently allows about one request a minute from one
# address. A batch needs only a few large queries, so this costs minutes, not hours.
MIN_GAP = float(os.environ.get("WD_MIN_GAP", "62"))
_last = 0.0


def _get(url: str, params: dict, accept: str) -> dict:
    global _last
    key = hashlib.sha1((url + json.dumps(params, sort_keys=True)).encode()).hexdigest()
    cached = CACHE / f"{key}.json"
    if cached.exists():
        return json.loads(cached.read_text())
    full = url + "?" + urllib.parse.urlencode(params)
    delay = 5.0
    for attempt in range(8):
        wait = MIN_GAP - (time.time() - _last)
        if wait > 0:
            time.sleep(wait)
        _last = time.time()
        request = urllib.request.Request(full, headers={"User-Agent": USER_AGENT, "Accept": accept})
        try:
            with urllib.request.urlopen(request, timeout=90) as response:
                data = json.loads(response.read().decode("utf-8"))
            CACHE.mkdir(parents=True, exist_ok=True)
            cached.write_text(json.dumps(data))
            return data
        except urllib.error.HTTPError as error:
            if error.code in (429, 500, 502, 503, 504):
                retry = error.headers.get("Retry-After")
                pause = min(float(retry), 90.0) if retry and retry.isdigit() else delay
                pause = max(pause, MIN_GAP)
                print(f"  Wikidata busy ({error.code}) on attempt {attempt + 1}; waiting {pause:.0f}s", flush=True)
                time.sleep(pause)
                delay = min(delay * 2, 120)
                continue
            raise
        except (urllib.error.URLError, TimeoutError) as error:
            print(f"  network problem ({error}); retrying")
            time.sleep(delay)
            delay = min(delay * 2, 120)
    raise RuntimeError("Wikidata did not answer after several attempts; try again later.")


def sparql(query: str, label: str = "query") -> list[dict]:
    print(f"  asking Wikidata: {label}", flush=True)
    data = _get(SPARQL, {"query": query}, "application/sparql-results+json")
    return data["results"]["bindings"]


def qid(uri: str) -> str:
    return uri.rsplit("/", 1)[-1]
