"""Fetch people from Wikidata in three large queries and convert them to pack rows."""
from __future__ import annotations

import re
from datetime import date

import wd

MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September",
          "October", "November", "December"]
JULIAN = "Q1985786"
MALE, FEMALE = {"Q6581097", "Q44148"}, {"Q6581072", "Q43445"}


def _values(qids: list[str]) -> str:
    return " ".join(f"wd:{q}" for q in qids)


def fetch(qids: list[str]) -> dict[str, dict]:
    """Basic facts, date statements and relationship statements for each QID."""
    people: dict[str, dict] = {q: {"qid": q, "birth": [], "death": [], "relations": []} for q in qids}
    values = _values(qids)

    def concat(prop: str, name: str, how: str = "GROUP_CONCAT(DISTINCT ?l; separator=\"|\")") -> str:
        # One small sub-query per multi-valued property avoids multiplying rows together.
        return f"""
  OPTIONAL {{ SELECT ?p ({how} AS ?{name}) WHERE {{
    VALUES ?p {{ {values} }} ?p wdt:{prop} ?x . ?x rdfs:label ?l FILTER(lang(?l) = "en") }} GROUP BY ?p }}"""

    for b in wd.sparql(f"""
SELECT ?p ?label ?desc ?sex ?article ?houses ?titles ?occupations ?aliases ?birthPlace ?deathPlace ?burial WHERE {{
  VALUES ?p {{ {values} }}
  OPTIONAL {{ ?p rdfs:label ?label FILTER(lang(?label) = "en") }}
  OPTIONAL {{ ?p schema:description ?desc FILTER(lang(?desc) = "en") }}
  OPTIONAL {{ ?p wdt:P21 ?sex }}
  OPTIONAL {{ ?article schema:about ?p ; schema:isPartOf <https://en.wikipedia.org/> }}
  OPTIONAL {{ SELECT ?p (GROUP_CONCAT(DISTINCT ?a; separator="|") AS ?aliases) WHERE {{
    VALUES ?p {{ {values} }} ?p skos:altLabel ?a FILTER(lang(?a) = "en") }} GROUP BY ?p }}
  {concat("P53", "houses")}{concat("P97", "titles")}{concat("P106", "occupations")}
  {concat("P19", "birthPlace", "SAMPLE(?l)")}{concat("P20", "deathPlace", "SAMPLE(?l)")}{concat("P119", "burial", "SAMPLE(?l)")}
}}""", "names, places and titles"):
        q = wd.qid(b["p"]["value"])
        g = lambda k: b.get(k, {}).get("value", "")  # noqa: E731
        people[q].update({
            "label": g("label"), "description": g("desc"),
            "sex": "M" if wd.qid(g("sex")) in MALE else "F" if wd.qid(g("sex")) in FEMALE else "",
            "article": g("article"),
            "houses": _split(g("houses")), "titles": _split(g("titles")),
            "occupations": _split(g("occupations")), "aliases": _split(g("aliases")),
            "birth_place": g("birthPlace"), "death_place": g("deathPlace"), "burial_place": g("burial"),
        })

    for b in wd.sparql(f"""
SELECT ?p ?kind ?t ?prec ?cal ?rank ?circ ?early ?late WHERE {{
  VALUES ?p {{ {values} }}
  {{ ?p p:P569 ?st . ?st psv:P569 ?v . BIND("birth" AS ?kind) }}
  UNION {{ ?p p:P570 ?st . ?st psv:P570 ?v . BIND("death" AS ?kind) }}
  ?v wikibase:timeValue ?t ; wikibase:timePrecision ?prec ; wikibase:timeCalendarModel ?cal .
  ?st wikibase:rank ?rank .
  OPTIONAL {{ ?st pq:P1480 ?circ }}
  OPTIONAL {{ ?st pq:P1319 ?early }}
  OPTIONAL {{ ?st pq:P1326 ?late }}
}}""", "dates"):
        q = wd.qid(b["p"]["value"])
        g = lambda k: b.get(k, {}).get("value", "")  # noqa: E731
        people[q][g("kind")].append({
            "time": g("t"), "precision": int(g("prec") or 9), "julian": wd.qid(g("cal")) == JULIAN,
            "rank": wd.qid(g("rank")), "circa": wd.qid(g("circ")) == "Q5727902",
            "early": _year(g("early")), "late": _year(g("late"))})

    for b in wd.sparql(f"""
SELECT ?p ?kind ?o ?rank ?circL ?kinL ?start ?end ?endL WHERE {{
  VALUES ?p {{ {values} }}
  {{ ?p p:P22 ?st . ?st ps:P22 ?o . BIND("father" AS ?kind) }}
  UNION {{ ?p p:P25 ?st . ?st ps:P25 ?o . BIND("mother" AS ?kind) }}
  UNION {{ ?p p:P40 ?st . ?st ps:P40 ?o . BIND("child" AS ?kind) }}
  UNION {{ ?p p:P26 ?st . ?st ps:P26 ?o . BIND("spouse" AS ?kind) }}
  UNION {{ ?p p:P451 ?st . ?st ps:P451 ?o . BIND("partner" AS ?kind) }}
  UNION {{ ?o wdt:P22 ?p . BIND("child" AS ?kind) BIND(wikibase:NormalRank AS ?rank0) }}
  UNION {{ ?o wdt:P25 ?p . BIND("child" AS ?kind) BIND(wikibase:NormalRank AS ?rank0) }}
  FILTER(isIRI(?o))
  OPTIONAL {{ ?st wikibase:rank ?rank }}
  OPTIONAL {{ ?st pq:P1480 ?c . ?c rdfs:label ?circL FILTER(lang(?circL) = "en") }}
  OPTIONAL {{ ?st pq:P1039 ?k . ?k rdfs:label ?kinL FILTER(lang(?kinL) = "en") }}
  OPTIONAL {{ ?st pq:P580 ?start }}
  OPTIONAL {{ ?st pq:P582 ?end }}
  OPTIONAL {{ ?st pq:P1534 ?ec . ?ec rdfs:label ?endL FILTER(lang(?endL) = "en") }}
}}""", "families"):
        q = wd.qid(b["p"]["value"])
        g = lambda k: b.get(k, {}).get("value", "")  # noqa: E731
        if wd.qid(g("rank")) == "DeprecatedRank":
            continue
        people[q]["relations"].append({
            "kind": g("kind"), "qid": wd.qid(g("o")), "circumstance": g("circL").lower(),
            "kinship": g("kinL").lower(), "start": _year(g("start")), "end": _year(g("end")),
            "end_cause": g("endL").lower()})
    return people


def _split(text: str) -> list[str]:
    return sorted({part for part in text.split("|") if part})


def _year(value: str) -> int | None:
    m = re.match(r"^([+-]?\d{1,4})-", value or "")
    return int(m.group(1)) if m else None


# ------------------------------------------------------------------ dates

def describe_date(statements: list[dict]) -> tuple[str, str, str, str]:
    """(display text, earliest year, latest year, uncertainty note) from date statements."""
    if not statements:
        return "", "", "", ""
    preferred = [s for s in statements if s["rank"] == "PreferredRank"] or statements
    shown = [_one(s) for s in preferred]
    texts = list(dict.fromkeys(text for text, _, _ in shown))
    lo = min(lo for _, lo, _ in shown)
    hi = max(hi for _, _, hi in shown)
    note = ""
    if len(texts) > 1:
        note = "Wikidata gives more than one date: " + "; ".join(texts) + "."
    text = texts[0] if len(texts) == 1 else " or ".join(texts)
    if any(s["julian"] and s["precision"] >= 10 for s in preferred):
        note = (note + " Day and month as recorded in the Julian calendar.").strip()
    return text, str(lo), str(hi), note


def _one(s: dict) -> tuple[str, int, int]:
    m = re.match(r"^([+-]?)(\d+)-(\d\d)-(\d\d)", s["time"])
    if not m:
        return "", 0, 0
    y = int(m.group(2)) * (-1 if m.group(1) == "-" else 1)
    month, day, p = int(m.group(3)), int(m.group(4)), s["precision"]
    if p >= 11:
        text, lo, hi = f"{day} {MONTHS[month - 1]} {y}", y, y
    elif p == 10:
        text, lo, hi = f"{MONTHS[month - 1]} {y}", y, y
    elif p == 9:
        text, lo, hi = str(y), y, y
    elif p == 8:
        decade = y - y % 10
        text, lo, hi = f"{decade}s", decade, decade + 9
    elif p == 7:
        century = (y - 1) // 100 + 1
        text, lo, hi = f"{century}{_suffix(century)} century", (century - 1) * 100 + 1, century * 100
    else:
        return "", 0, 0
    if s["circa"]:
        text, lo, hi = f"c. {text}", min(lo, y - 2), max(hi, y + 2)
    if s["early"]:
        lo = min(lo, s["early"])
    if s["late"]:
        hi = max(hi, s["late"])
    if s["early"] and s["late"] and p <= 9:
        text = f"{s['early']}–{s['late']}"
    return text, lo, hi


def _suffix(n: int) -> str:
    return "th" if 10 <= n % 100 <= 20 else {1: "st", 2: "nd", 3: "rd"}.get(n % 10, "th")


def living(person: dict, today: date | None = None) -> str:
    today = today or date.today()
    if person["death"]:
        return "no"
    births = [s for s in person["birth"]]
    if not births:
        return "unknown"
    _, lo, _ = _one(births[0])
    return "yes" if today.year - lo < 110 else "no"


def parent_status(relation: dict) -> str:
    c = relation["circumstance"]
    if any(word in c for word in ("disputed", "allegedly", "contested", "unconfirmed", "legend")):
        return "disputed"
    if any(word in c for word in ("presumably", "possibly", "probably", "circa", "uncertain")):
        return "probable"
    return "secure"


def parent_type(relation: dict) -> str:
    k = relation["kinship"]
    if "adopt" in k:
        return "adoptive_parent"
    if "step" in k:
        return "step_parent"
    return "parent"


def legitimacy(relation: dict) -> str:
    k = relation["kinship"]
    if "illegitimate" in k or "natural" in k or "extramarital" in k:
        return "no"
    if "legitimate" in k:
        return "yes"
    return ""


def end_reason(cause: str) -> str:
    if not cause:
        return ""
    if "death" in cause:
        return "death"
    if "divorce" in cause:
        return "divorce"
    if "annul" in cause:
        return "annulment"
    if "separat" in cause:
        return "separation"
    return ""
