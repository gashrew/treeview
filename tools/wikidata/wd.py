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
# The entity API is fast and reliable; the query service is rate-limited (about one
# request a minute from a busy address) and has outages, so it is used sparingly.
GAPS = {API: float(os.environ.get("WD_API_GAP", "1.0")), SPARQL: float(os.environ.get("WD_SPARQL_GAP", "62"))}
_last: dict[str, float] = {}


def _get(url: str, params: dict, accept: str, attempts: int = 8) -> dict:
    key = hashlib.sha1((url + json.dumps(params, sort_keys=True)).encode()).hexdigest()
    cached = CACHE / f"{key}.json"
    if cached.exists():
        return json.loads(cached.read_text())
    full = url + "?" + urllib.parse.urlencode(params)
    delay = 5.0
    gap = GAPS.get(url, 1.0)
    for attempt in range(attempts):
        wait = gap - (time.time() - _last.get(url, 0.0))
        if wait > 0:
            time.sleep(wait)
        _last[url] = time.time()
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
                pause = max(pause, gap)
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


def sparql(query: str, label: str = "query", attempts: int = 8) -> list[dict]:
    print(f"  asking Wikidata query service: {label}", flush=True)
    data = _get(SPARQL, {"query": query}, "application/sparql-results+json", attempts)
    return data["results"]["bindings"]


def entities(ids: list[str]) -> dict[str, dict]:
    """Full records (labels, aliases, description, statements, English Wikipedia link), 50 per request."""
    out: dict[str, dict] = {}
    ids = sorted(set(ids))
    for start in range(0, len(ids), 50):
        chunk = ids[start:start + 50]
        print(f"  asking Wikidata for {len(chunk)} records", flush=True)
        data = _get(API, {"action": "wbgetentities", "ids": "|".join(chunk), "format": "json",
                          "props": "labels|aliases|descriptions|claims|sitelinks/urls", "languages": "en",
                          "sitefilter": "enwiki"}, "application/json")
        for key, entity in data.get("entities", {}).items():
            if "missing" not in entity:
                out[entity.get("id", key)] = entity
    return out


def labels(ids: list[str]) -> dict[str, str]:
    """English labels for places, titles, occupations and qualifier values."""
    out: dict[str, str] = {}
    ids = sorted(set(ids))
    for start in range(0, len(ids), 50):
        chunk = ids[start:start + 50]
        data = _get(API, {"action": "wbgetentities", "ids": "|".join(chunk), "format": "json",
                          "props": "labels", "languages": "en"}, "application/json")
        for key, entity in data.get("entities", {}).items():
            label = entity.get("labels", {}).get("en", {}).get("value")
            if label:
                out[key] = label
    return out


def qid(uri: str) -> str:
    return uri.rsplit("/", 1)[-1]
