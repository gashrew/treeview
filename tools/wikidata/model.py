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
    """Basic facts, date statements and relationship statements for each QID.

    Uses the entity API (reliable). The query service is used only for one extra:
    children who name this person as a parent but are not listed on this
    person's own record. If that service is down, the import continues without it.
    """
    raw = wd.entities(qids)
    people: dict[str, dict] = {}
    to_label: set[str] = set()
    for qid, entity in raw.items():
        claims = entity.get("claims", {})
        rec = {
            "qid": qid,
            "label": entity.get("labels", {}).get("en", {}).get("value", ""),
            "description": entity.get("descriptions", {}).get("en", {}).get("value", ""),
            "aliases": sorted({a["value"] for a in entity.get("aliases", {}).get("en", [])}),
            "article": entity.get("sitelinks", {}).get("enwiki", {}).get("url", ""),
            "sex": "", "birth": [], "death": [], "relations": [], "_items": {},
        }
        sex = _item_values(claims, "P21")
        rec["sex"] = "M" if set(sex) & MALE else "F" if set(sex) & FEMALE else ""
        for prop, key in (("P569", "birth"), ("P570", "death")):
            for st in _statements(claims, prop):
                value = st["mainsnak"].get("datavalue", {}).get("value")
                if not isinstance(value, dict) or "time" not in value:
                    continue  # "unknown value"
                circumstances = _qualifier_items(st, "P1480")
                rec[key].append({
                    "time": value["time"], "precision": value.get("precision", 9),
                    "julian": value.get("calendarmodel", "").endswith(JULIAN),
                    "rank": _rank(st), "circa": "Q5727902" in circumstances,
                    "early": _qualifier_year(st, "P1319"), "late": _qualifier_year(st, "P1326")})
        for prop, key in (("P53", "houses"), ("P97", "titles"), ("P106", "occupations"),
                          ("P19", "birth_place"), ("P20", "death_place"), ("P119", "burial_place")):
            values = _item_values(claims, prop)
            rec["_items"][key] = values
            to_label.update(values)
        for prop, kind in (("P22", "father"), ("P25", "mother"), ("P40", "child"), ("P26", "spouse"), ("P451", "partner")):
            for st in _statements(claims, prop):
                other = _item(st["mainsnak"])
                if not other:
                    continue
                rel = {"kind": kind, "qid": other, "_circ": _qualifier_items(st, "P1480"),
                       "_kin": _qualifier_items(st, "P1039"), "_end": _qualifier_items(st, "P1534"),
                       "start": _qualifier_year(st, "P580"), "end": _qualifier_year(st, "P582")}
                to_label.update(rel["_circ"] + rel["_kin"] + rel["_end"])
                rec["relations"].append(rel)
        people[qid] = rec

    # Children recorded only on the child's own page (optional; skipped if the service is down).
    try:
        values = _values(list(people))
        rows = wd.sparql(f"""SELECT ?p ?c WHERE {{ VALUES ?p {{ {values} }}
  {{ ?c wdt:P22 ?p }} UNION {{ ?c wdt:P25 ?p }} }}""", "children listed on their own records", attempts=3)
        for b in rows:
            p, c = wd.qid(b["p"]["value"]), wd.qid(b["c"]["value"])
            if not any(r["kind"] == "child" and r["qid"] == c for r in people[p]["relations"]):
                people[p]["relations"].append({"kind": "child", "qid": c, "_circ": [], "_kin": [], "_end": [],
                                               "start": None, "end": None})
    except Exception as error:  # noqa: BLE001
        print(f"  (query service unavailable: {error}; using children listed on parents' records only)", flush=True)

    names = wd.labels(sorted(to_label)) if to_label else {}
    for rec in people.values():
        items = rec.pop("_items")
        for key in ("houses", "titles", "occupations"):
            rec[key] = sorted({names[q] for q in items.get(key, []) if q in names})
        for key in ("birth_place", "death_place", "burial_place"):
            rec[key] = next((names[q] for q in items.get(key, []) if q in names), "")
        for rel in rec["relations"]:
            label = lambda ids: " ".join(names.get(q, "") for q in ids).strip().lower()  # noqa: E731
            rel["circumstance"] = label(rel.pop("_circ"))
            rel["kinship"] = label(rel.pop("_kin"))
            rel["end_cause"] = label(rel.pop("_end"))
    return people


def _statements(claims: dict, prop: str) -> list[dict]:
    return [st for st in claims.get(prop, []) if st.get("rank") != "deprecated"]


def _rank(st: dict) -> str:
    return {"preferred": "PreferredRank", "normal": "NormalRank"}.get(st.get("rank", ""), "NormalRank")


def _item(snak: dict) -> str:
    value = snak.get("datavalue", {}).get("value")
    return value.get("id", "") if isinstance(value, dict) else ""


def _item_values(claims: dict, prop: str) -> list[str]:
    preferred = [st for st in _statements(claims, prop) if st.get("rank") == "preferred"]
    return [q for q in (_item(st["mainsnak"]) for st in (preferred or _statements(claims, prop))) if q]


def _qualifier_items(st: dict, prop: str) -> list[str]:
    return [q for q in (_item(snak) for snak in st.get("qualifiers", {}).get(prop, [])) if q]


def _qualifier_year(st: dict, prop: str) -> int | None:
    for snak in st.get("qualifiers", {}).get(prop, []):
        value = snak.get("datavalue", {}).get("value")
        if isinstance(value, dict) and "time" in value:
            return _year(value["time"].lstrip("+"))
    return None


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
