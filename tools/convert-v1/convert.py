"""Convert KinWindow's 92-person william-family CSV into the pack format."""
import csv, json, re, sys
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit, parse_qsl, urlencode

sys.path.insert(0, str(Path(__file__).parent))
from overrides import O
SRC = Path(sys.argv[1])
OUT = Path(sys.argv[2])
TODAY = "2026-11-30"

rows = list(csv.DictReader(SRC.open(encoding="utf-8-sig")))
log = []          # (id, change) for CHANGES.md
review = []       # (id, item) for Graham to check

# ---------- ID rename ----------
RENAME = {"beatrice-of-england-duchess-of-brittany": "beatrice-of-england-countess-of-richmond"}
def rid(x): return RENAME.get(x, x)

# ---------- sex ----------
FEMALE = {
 "matilda-of-flanders","adeliza-of-normandy","cecilia-of-normandy","matilda-of-normandy","constance-of-normandy",
 "adela-of-normandy","agatha-of-normandy","sibyl-of-conversano","empress-matilda","matilda-of-england",
 "eleanor-of-england","joan-of-england","eleanor-of-england-countess-of-leicester","joan-of-acre",
 "matilda-of-scotland","eleanor-of-aquitaine","isabella-of-angouleme","eleanor-of-provence","eleanor-of-castile",
 "margaret-of-france","isabella-of-france","philippa-of-hainault","joan-of-kent","blanche-of-lancaster",
 "mary-de-bohun","catherine-of-valois","joan-of-england-queen-of-scots","isabella-of-england-empress",
 "margaret-of-england-queen-of-scots","beatrice-of-england-countess-of-richmond","katherine-of-england",
 "eleanor-of-england-countess-of-bar","margaret-of-england-duchess-of-brabant","mary-of-woodstock",
 "elizabeth-of-rhuddlan","eleanor-of-england-1306","eleanor-of-woodstock","joan-of-the-tower",
 "isabella-of-england-countess-of-bedford","joan-of-england-1335","mary-of-england-duchess-of-brittany",
 "margaret-of-england-countess-of-pembroke","matilda-of-boulogne","marie-i-of-boulogne",
 "constance-duchess-of-brittany","eleanor-fair-maid-of-brittany","elizabeth-de-burgh-countess-of-ulster",
 "philippa-countess-of-ulster","isabella-of-castile-duchess-of-york"}

# ---------- house (natal, conventional) ----------
HOUSE = {}
for i in ["william-i","robert-curthose","adeliza-of-normandy","richard-of-normandy","william-ii","cecilia-of-normandy",
          "matilda-of-normandy","constance-of-normandy","adela-of-normandy","henry-i","agatha-of-normandy",
          "william-clito","empress-matilda","william-adelin"]: HOUSE[i] = "Normandy"
for i in ["stephen","stephen-count-of-blois","theobald-ii-of-champagne","henry-of-blois","eustace-iv-of-boulogne",
          "william-i-of-boulogne","marie-i-of-boulogne"]: HOUSE[i] = "Blois"
HOUSE["geoffrey-v-of-anjou"] = "Anjou"
for i in ["henry-ii","henry-the-young-king","matilda-of-england","richard-i","john","geoffrey-of-brittany",
          "eleanor-of-england","joan-of-england","henry-iii","richard-of-cornwall","eleanor-of-england-countess-of-leicester",
          "edward-i","edmund-crouchback","joan-of-acre","edward-ii","edward-iii","john-of-eltham","edward-black-prince",
          "lionel-of-antwerp","richard-ii","joan-of-england-queen-of-scots","isabella-of-england-empress",
          "margaret-of-england-queen-of-scots","beatrice-of-england-countess-of-richmond","katherine-of-england",
          "eleanor-of-england-countess-of-bar","margaret-of-england-duchess-of-brabant","mary-of-woodstock",
          "elizabeth-of-rhuddlan","alphonso-earl-of-chester","thomas-of-brotherton","edmund-of-woodstock",
          "eleanor-of-england-1306","eleanor-of-woodstock","joan-of-the-tower","isabella-of-england-countess-of-bedford",
          "joan-of-england-1335","mary-of-england-duchess-of-brittany","margaret-of-england-countess-of-pembroke",
          "thomas-of-woodstock","joan-of-kent","arthur-i-of-brittany","eleanor-fair-maid-of-brittany",
          "philippa-countess-of-ulster","blanche-of-lancaster"]: HOUSE[i] = "Plantagenet"
for i in ["john-of-gaunt","henry-iv","henry-v","henry-vi"]: HOUSE[i] = "Lancaster"
for i in ["edmund-of-langley","edward-of-norwich","richard-of-conisburgh"]: HOUSE[i] = "York"
HOUSE.update({"matilda-of-flanders":"Flanders","matilda-of-scotland":"Dunkeld","margaret-of-france":"Capet",
              "isabella-of-france":"Capet","catherine-of-valois":"Valois","philippa-of-hainault":"Avesnes",
              "mary-de-bohun":"Bohun","matilda-of-boulogne":"Boulogne","elizabeth-de-burgh-countess-of-ulster":"de Burgh",
              "edmund-mortimer-3rd-earl-of-march":"Mortimer","roger-mortimer-4th-earl-of-march":"Mortimer"})
# Deliberately left blank (conventions vary): Sibyl of Conversano, Eleanor of Aquitaine, Isabella of Angoulême,
# Eleanor of Provence, Eleanor of Castile, Constance of Brittany, Isabella of Castile.

# ---------- titles pulled out of aliases ----------
TITLE_ALIASES = {"Prince of Wales","Duke of Cornwall","Earl of Chester","Prince of Aquitaine","Lord of Ireland",
                 "Duke of Clarence","Earl of Ulster","Earl of Antwerp","Duke of Lancaster","Earl of Richmond",
                 "styled King of Castile and León","Earl of Derby","Duke of Hereford","Countess of Pembroke",
                 "Countess of Leicester","King of the Romans","titular King of Sicily",
                 "Count Palatine of Champagne and Brie","fourth Earl of March","sixth Earl of Ulster",
                 "seventh Earl of Ulster","4th Countess of Ulster","English princess","Prince Edmund",
                 "Edmund, 1st Earl of Lancaster","Edmund, 1st Earl of Leicester"}
DESCRIPTIVE = {"England's Youngest Monarch","the Infant King"}

# ---------- dates ----------
def yrange(text):
    """Earliest/latest possible year from free text. Returns (from, to, clean)."""
    t = (text or "").strip()
    if not t: return "", "", True
    years = [int(y) for y in re.findall(r"(?<!\d)(\d{4})(?!\d)", t)]
    if not years: return "", "", False
    lo, hi = min(years), max(years)
    if re.search(r"\bbefore\b", t, re.I): return "", hi, True
    if re.search(r"\bafter\b", t, re.I): return lo, "", True
    if re.search(r"\b(c\.|c(?=\d)|about|circa|\?)", t, re.I) and lo == hi:
        return lo - 2, hi + 2, True   # 'c. 1080' treated as +/- 2 years
    return lo, hi, True

FILL = {  # five monarchs + others with blank dates: from general reference knowledge, flagged needs_source
 "william-i": ("c. 1028", "9 September 1087"),
 "matilda-of-flanders": ("c. 1031", "2 November 1083"),
 "stephen": ("c. 1092–1096", "25 October 1154"),
 "henry-ii": ("5 March 1133", "6 July 1189"),
 "richard-i": ("8 September 1157", "6 April 1199"),
 "john": ("24 December 1166", "19 October 1216"),
}

# ---------- notes cleaning ----------
DROP = [r"Extension v\d", r"Provenance", r"Researched original", r"selected coverage", r"starter subset",
        r"selective extension", r"Data extension", r"Source labels shared", r"Ambiguous source labels",
        r"external parent record", r"\bsupplied\b", r"proposed (parent|included|child)", r"existing child", r"\broster\b", r"_links?\b", r"child IDs",
        r"[Tt]his record", r"\bdataset\b", r"PDF", r"original_nodes", r"\bJSON\b",
        r"mother_or_spouse", r"Source dates text", r"[Ss]election notes", r"^Accepted as", r"Absence is not childlessness",
        r"children_status", r"[Nn]o child link", r"No spouse or child", r"Earlier notes", r"manifest", r"\bbatch\b",
        r"\bthe chart\b", r"user monarch chart", r"display (field|retains|uses)", r"source uncertain=", r"\bIDs?\b",
        r"not added", r"no parent (record|link)", r"remain unlinked", r"are omitted", r"is omitted",
        r"census", r"JSON birth", r"\bplan\b", r"no child-link", r"Other children and", r"in this file",
        r"Parent uncertainty: parent_ids", r"listed separately", r"Type relative", r"compact", r"saved"]
SPLIT = re.compile(r"(?<=[.!?])\s+(?=[A-Z\[(])|\s+(?=mother_or_spouse:|Source dates text:|Provenance:)")
SUBS = [(r"^Included only as a clearly flagged disputed candidate: ", ""),
        (r"; parent of the children in William_I_family\.json", ""),
        (r" and mother of the legitimate children in William_I_family\.json", " and mother of his legitimate children"),
        (r"Original (?:user monarch )?chart detail(?: for [^:]+)?: r\. ([0-9–]+)\.?", r"Reigned \1."),
        (r"This is a reign, not a lifespan\.?", ""), (r"\s*Do not treat her as secure in a count of confirmed children\.", ""),
        (r"\s*This row is not a confirmed tenth child\.", "")]
def clean_notes(text):
    out, seen = [], set()
    for pat, rep in SUBS: text = re.sub(pat, rep, text or "")
    for s in SPLIT.split(text or ""):
        s = s.strip()
        if not s or any(re.search(p, s) for p in DROP): continue
        k = s.lower()
        if k in seen: continue
        seen.add(k); out.append(s)
    return " ".join(out)

def clean_url(u):
    p = urlsplit(u)
    q = [(k, v) for k, v in parse_qsl(p.query) if k not in ("p", "d")]
    return urlunsplit((p.scheme, p.netloc, p.path, urlencode(q), p.fragment))

def batch_of(notes, rid_):
    if "Extension v3, researched" in notes: return "research batch v3 (Manus, 2026-11-29)"
    if "Extension v2, researched" in notes: return "research batch v2 (Manus, 2026-11-29)"
    if "Data extension v1" in notes: return "research batch v1 (Manus, 2026-11-29)"
    return "original seed (Manus)"

# ---------- people ----------
people, rels = [], []
for r in rows:
    pid = rid(r["id"])
    if pid != r["id"]: log.append((pid, f"ID renamed from `{r['id']}` (name says Countess of Richmond; she died before John became duke)."))
    birth, death = r["birth"], r["death"]
    status = "researched"
    if pid in FILL:
        birth, death = FILL[pid]
        status = "needs_source"
        log.append((pid, f"Dates added from general reference knowledge: {birth} – {death}. Marked needs_source."))
        review.append((pid, f"Confirm dates {birth} – {death} and add a source."))
    bf, bt, okb = yrange(birth); df, dt, okd = yrange(death)
    if not okb or not okd: review.append((pid, f"Could not derive year range from '{birth}' / '{death}'."))
    # died young
    dy = ""
    if bf != "" and dt != "":
        age_max = int(dt) - int(bf)
        if age_max < 2: dy = "infant"
        elif age_max < 12: dy = "child"
    if dy: log.append((pid, f"died_young = {dy} (latest possible age {age_max})."))
    # aliases / titles
    aliases, titles = [], []
    for a in filter(None, r["aliases"].split("|")):
        a = a.strip()
        if a == r["name"]: log.append((pid, f"Removed alias identical to name: {a}.")); continue
        if a in DESCRIPTIVE: log.append((pid, f"Removed descriptive alias: {a}.")); continue
        if a in TITLE_ALIASES: titles.append(a); continue
        aliases.append(a)
    if titles: log.append((pid, "Moved from aliases to titles: " + "; ".join(titles) + "."))
    sources = [clean_url(s) for s in filter(None, r["sources"].split("|"))]
    if sources != list(filter(None, r["sources"].split("|"))): log.append((pid, "Removed personal email-share parameters from Oxford DNB link(s)."))
    notes = clean_notes(r["notes"])
    unc = clean_notes(r["uncertainty"])
    unc = " ".join(x for x in SPLIT.split(unc) if not re.search(r"(securely|well|explicitly|consistently|directly) supported|parentage not marked disputed|No material uncertainty|no material disagreement", x))
    if re.match(r"^(No material uncertainty identified|Identity and (the|both) .*(securely|well|explicitly) supported\.?$)", unc):
        unc = ""
    people.append({
        "id": pid, "name": r["name"], "type": "monarch" if r["type"] == "monarch" else "", "sex": "F" if pid in FEMALE else "M",
        "birth": birth, "birth_from": bf, "birth_to": bt, "death": death, "death_from": df, "death_to": dt,
        "died_young": dy, "house": HOUSE.get(pid, ""), "titles": "|".join(titles), "aliases": "|".join(aliases),
        "summary": O[pid][0], "notes": notes, "uncertainty": O[pid][1], "sources": "|".join(sources), "further_reading": "",
        "wikidata": "", "living": "no", "record_status": status, "checked_by": batch_of(r["notes"], pid), "checked_on": "2026-11-29",
        "_orig_notes": r["notes"], "_type": r["type"],
    })
    # parent links
    for par in filter(None, r["parent_ids"].split("|")):
        par = rid(par); st, note = "secure", ""
        if pid == "agatha-of-normandy":
            st = "disputed"; note = "Named as a daughter only by Orderic Vitalis; the Henry Project and Historic Royal Palaces treat her existence as doubtful (possibly confused with Adeliza)."
        if pid == "richard-of-conisburgh" and par == "edmund-of-langley":
            st = "legal"; note = "Recorded and legal father. A single late source suggests Isabella's liaison with John Holland; ODNB treats this as unproven."
        leg = "yes" if re.search(r"\b[Ll]egitimate (son|daughter)|only legitimate son|legitimate live-born", r["notes"]) else ""
        rels.append({"from_id": par, "to_id": pid, "type": "parent", "status": st, "legitimate": leg, "start": "", "end": "",
                     "note": note, "sources": "", "record_status": "researched",
                     "checked_by": batch_of(r["notes"], pid), "checked_on": "2026-11-29"})
    # marriages from spouse_details (once per pair)
    if r["spouse_ids"]:
        det = json.loads(r["spouse_details"] or "{}")
        for sp in r["spouse_ids"].split("|"):
            pair = tuple(sorted([pid, rid(sp)]))
            if any(x["type"] == "spouse" and tuple(sorted([x["from_id"], x["to_id"]])) == pair for x in rels): continue
            d = det.get(sp, {})
            rels.append({"from_id": pair[0], "to_id": pair[1], "type": "spouse", "status": d.get("status", "married"),
                         "start": d.get("start", ""), "end": d.get("end", ""), "end_reason": "death" if d.get("end") else "", "note": d.get("notes", ""),
                         "sources": "|".join(d.get("sources", [])), "record_status": "researched",
                         "checked_by": "research batch v3 (Manus, 2026-11-29)", "checked_on": "2026-11-29"})

assert set(O) == {p["id"] for p in people}, set(O) ^ {p["id"] for p in people}
review.append(("marie-i-of-boulogne", "Source record says she was taken from the convent of 'Ramsey'; Romsey Abbey is probably meant. Check and correct."))
review.append(("matilda-of-england", "Original chart marked her with an uncertainty sign (†) without explanation. Decide whether anything is actually uncertain."))
review.append(("(all)", "house values are conventional assignments by Claude (by birth family). Seven spouses left blank where conventions vary."))
review.append(("(all)", "died_young was derived from dates (latest possible age under 12): Katherine, Alphonso and Eleanor (1306). Check whether others, e.g. Richard of Normandy, Joan (1335), should be included."))

# ---------- 15 co-parent marriages not previously recorded ----------
# start year only where an existing record already states it with a source; otherwise blank.
NEW_M = [
 ("william-i","matilda-of-flanders","",""), ("robert-curthose","sibyl-of-conversano","",""),
 ("henry-i","matilda-of-scotland","",""),
 ("empress-matilda","geoffrey-v-of-anjou","1128","Geoffrey V record: married Empress Matilda in June 1128 (Britannica)."),
 ("henry-ii","eleanor-of-aquitaine","",""),
 ("john","isabella-of-angouleme","1200","Isabella record: married John 24 August 1200 (Oxford DNB)."),
 ("henry-iii","eleanor-of-provence","1236","Eleanor of Provence record: married at Canterbury 14 January 1236 (Oxford DNB)."),
 ("edward-i","eleanor-of-castile","",""),
 ("edward-i","margaret-of-france","1299","Margaret of France record: married at Canterbury 10 September 1299 (Oxford DNB)."),
 ("edward-ii","isabella-of-france","",""), ("edward-iii","philippa-of-hainault","",""),
 ("edward-black-prince","joan-of-kent","",""), ("john-of-gaunt","blanche-of-lancaster","",""),
 ("henry-iv","mary-de-bohun","",""), ("henry-v","catherine-of-valois","",""),
]
for a, b, start, note in NEW_M:
    rels.append({"from_id": a, "to_id": b, "type": "spouse", "status": "married", "start": start, "end": "",
                 "note": note, "sources": "", "record_status": "needs_source",
                 "checked_by": "added by Claude from existing records", "checked_on": TODAY})
    log.append((a, f"Marriage to {b} added (status married, needs_source)."))
    review.append((a, f"Add a source for the marriage to {b}" + ("" if start else " and its year") + "."))

# ---------- write ----------
OUT.mkdir(parents=True, exist_ok=True)
PF = ["id","name","type","birth_name","sex","birth","birth_from","birth_to","death","death_from","death_to","birth_order",
      "birth_place","death_place","burial_place","died_young","living","public_figure","house","titles","occupation",
      "aliases","summary","notes","uncertainty","sources","further_reading","portrait","portrait_licence","wikidata",
      "record_status","checked_by","checked_on"]
RF = ["from_id","to_id","type","status","legitimate","start","end","end_reason","note","sources","record_status","checked_by","checked_on"]
CF = ["person_id","related_id","field","value_a","source_a","value_b","source_b","chosen","reason","checked_by","checked_on"]
def write(path, fields, data):
    with path.open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=fields, extrasaction="ignore", lineterminator="\r\n")
        w.writeheader(); w.writerows(data)
write(OUT / "people.csv", PF, people)
write(OUT / "relationships.csv", RF, rels)
write(OUT / "conflicts.csv", CF, [])
(OUT / "pack.json").write_text(json.dumps({
  "id": "william-i", "title": "Descendants of William I (selected)", "version": "2.0", "updated": TODAY,
  "builds_on": [], "coverage": "Selected lines, mothers and siblings from William I to Henry VI and the York and Mortimer branches. Not a complete genealogy; absence of a child is not evidence of childlessness.",
  "converted_from": "william-family.csv (92 people, KinWindow research batches v1-v3)"}, indent=2), encoding="utf-8")
(OUT / "archive").mkdir(exist_ok=True)
(OUT / "archive" / "william-family-original.csv").write_bytes(SRC.read_bytes())
json.dump({"log": log, "review": review}, (OUT.parent / "_changes.json").open("w"), indent=1)
print(len(people), "people;", sum(x["type"]=="parent" for x in rels), "parent links;", sum(x["type"]=="spouse" for x in rels), "marriages")
