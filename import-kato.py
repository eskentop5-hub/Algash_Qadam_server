#!/usr/bin/env python3
"""Build the small runtime index from the official BNS KATO XLSX.

Uses only Python's standard library. Coordinate enrichment is deliberately
separate from KATO and only attaches an existing GeoNames point when a unique,
high-confidence name match exists inside the same region.
"""
from __future__ import annotations

import hashlib
import json
import re
import sys
import zipfile
import xml.etree.ElementTree as ET
from collections import defaultdict
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "data/places/source/KATO_17.11.2026.xlsx"
OUTPUT = ROOT / "data/places/kz-kato.json"
GEONAMES = ROOT / "data/places/kz-geonames.json"
KATO_URL = "https://stat.gov.kz/upload/iblock/127/4ct86a3xyx9cjx5uy6inndmigqn6a6xv/%D0%9A%D0%90%D0%A2%D0%9E_17.11.2026.xlsx"
KATO_PAGE = "https://stat.gov.kz/ru/classifiers/statistical/21/"
REGIONS = {
    "10": "abai", "11": "akmola", "15": "aktobe", "19": "almaty_region",
    "23": "atyrau", "27": "wko", "31": "zhambyl", "33": "zhetysu",
    "35": "karaganda", "39": "kostanay", "43": "kyzylorda", "47": "mangystau",
    "55": "pavlodar", "59": "nko", "61": "turkestan", "62": "ulytau",
    "63": "eko", "71": "astana", "75": "almaty", "79": "shymkent",
}
NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
TRANSLIT = str.maketrans({
    "а":"a","ә":"a","б":"b","в":"v","г":"g","ғ":"g","д":"d","е":"e","ё":"e","ж":"zh","з":"z","и":"i","й":"y","к":"k","қ":"k","л":"l","м":"m","н":"n","ң":"n","о":"o","ө":"o","п":"p","р":"r","с":"s","т":"t","у":"u","ұ":"u","ү":"u","ф":"f","х":"kh","һ":"h","ц":"ts","ч":"ch","ш":"sh","щ":"sh","ъ":"","ы":"y","і":"i","ь":"","э":"e","ю":"yu","я":"ya",
})

def norm(value: str) -> str:
    value = value.lower().translate(TRANSLIT)
    value = re.sub(r"[^a-z0-9]+", "", value)
    return value.replace("q", "k").replace("gh", "g").replace("iy", "i").replace("y", "i")

def read_workbook(path: Path) -> list[dict[str, str]]:
    with zipfile.ZipFile(path) as zf:
        strings_root = ET.fromstring(zf.read("xl/sharedStrings.xml"))
        strings = ["".join(si.itertext()) for si in strings_root]
        sheet = ET.fromstring(zf.read("xl/worksheets/sheet1.xml"))
        rows = sheet.find("m:sheetData", NS)
        if rows is None:
            raise ValueError("KATO workbook has no sheet data")
        out: list[dict[str, str]] = []
        for row in rows:
            vals: dict[str, str] = {}
            for cell in row:
                ref = cell.get("r", "")
                col = re.match(r"[A-Z]+", ref)
                value = cell.find("m:v", NS)
                if not col or value is None:
                    continue
                raw = value.text or ""
                if cell.get("t") == "s":
                    raw = strings[int(raw)]
                vals[col.group(0)] = raw.strip()
            if vals:
                out.append(vals)
    if not out or out[0].get("A") != "te":
        raise ValueError("Unexpected KATO header; refusing to guess columns")
    return out

def classify(code: str, ru: str, kk: str) -> str:
    ru_low, kk_low = ru.lower(), kk.lower()
    if code[2:] == "0000000":
        return "region"
    if re.search(r"район|ауданы", ru_low + " " + kk_low):
        return "district"
    if re.search(r"(?:г\.а\.|с\.о\.|а\.о\.|п\.а\.|қ\.ә\.|к\.ә\.)", ru_low + " " + kk_low):
        return "admin_unit"
    if re.match(r"^г\.(?!а\.)", ru_low) or re.search(r"(?:^|\s)қ\.(?!ә\.)", kk_low):
        return "city"
    if re.match(r"^(?:п\.(?!а\.)|пос(?:елок|ёлок)\b)", ru_low) or re.search(r"(?:^|\s)к\.(?!ә\.)", kk_low):
        return "town"
    if re.match(r"^с\.(?!о\.)", ru_low) or re.search(r"(?:^|\s)а\.(?!о\.)", kk_low):
        return "village"
    return "other"

def main() -> None:
    raw = read_workbook(SOURCE)
    if len(raw) != 15586:
        raise ValueError(f"Expected 15,585 official KATO records + header; got {len(raw)-1}")
    rows = raw[1:]
    geo_doc = json.loads(GEONAMES.read_text(encoding="utf-8"))
    geo_by_key: dict[tuple[str, str], list[dict]] = defaultdict(list)
    for g in geo_doc["places"]:
        geo_by_key[(g["r"], norm(g["n"]))].append(g)

    by_code = {r["A"]: r for r in rows}
    place_rows = []
    for r in rows:
        code, ru, kk = r["A"], r["H"], r["G"]
        kind = classify(code, ru, kk)
        # KATO is hierarchical. A terminal code (the last three digits are nonzero)
        # can name a locality even when its label has no standard city/town/village prefix.
        if kind not in ("city", "town", "village") and code[-3:] == "000":
            continue
        name = re.sub(r"^(?:г\.|п\.|пос(?:елок|ёлок)|с\.)\s*", "", ru, flags=re.I)
        name = re.sub(r"^(?:қ\.|к\.|а\.)\s*", "", name, flags=re.I)
        key = (REGIONS.get(code[:2], ""), norm(name))
        place_rows.append((r, kind, key))
    kato_by_key: dict[tuple[str, str], list[dict[str, str]]] = defaultdict(list)
    for r, _, key in place_rows:
        kato_by_key[key].append(r)

    settlements = []
    units = []
    district_rows = []
    region_rows = []
    for r in rows:
        code, ru, kk = r["A"], r["H"], r["G"]
        region_code = code[:2] + "0000000"
        district_code = code[:4] + "00000"
        unit_code = code[:6] + "000"
        kind = classify(code, ru, kk)
        region_row = by_code.get(region_code, {})
        district_row = by_code.get(district_code, {})
        unit_row = by_code.get(unit_code, {})
        if kind == "region":
            region_rows.append({"code": code, "ru": ru, "kk": kk, "id": REGIONS.get(code[:2], "")})
        if re.search(r"район|ауданы", ru + " " + kk, re.I):
            district_rows.append({"code": code, "ru": ru, "kk": kk, "region_code": region_code})
        is_terminal = kind in ("city", "town", "village") or (code[-3:] != "000" and kind not in ("region", "district", "admin_unit"))
        if is_terminal:
            name = re.sub(r"^(?:г\.|п\.|пос(?:елок|ёлок)|с\.)\s*", "", ru, flags=re.I)
            name = re.sub(r"^(?:қ\.|к\.|а\.)\s*", "", name, flags=re.I)
            key = (REGIONS.get(code[:2], ""), norm(name))
            candidates = geo_by_key.get(key, [])
            geo = None
            if len(candidates) == 1 and len(kato_by_key[key]) == 1:
                g = candidates[0]
                geo = [g["lat"], g["lon"], "GeoNames", str(g["g"])]
            display_kind = kind if kind in ("city", "town", "village") else "other"
            settlements.append({"code": code, "ru": ru, "kk": kk, "kind": display_kind, "region_code": region_code, "district_code": district_code if district_row else "", "coordinates": geo})
        elif kind != "region" and not re.search(r"район|ауданы", ru + " " + kk, re.I):
            units.append({"code": code, "ru": ru, "kk": kk, "kind": kind, "region_code": region_code, "district_code": district_code if district_row else ""})

    counts: dict[str, int] = defaultdict(int)
    for e in settlements:
        counts[e["kind"]] += 1
    coordinates_count = sum(bool(e["coordinates"]) for e in settlements)
    payload = {
        "source": {
            "publisher": "Бюро национальной статистики АСПиР РК",
            "name": "КАТО НК РК 11-2025",
            "updated": "2026-11-17",
            "retrieved": date.today().isoformat(),
            "url": KATO_PAGE,
            "file_url": KATO_URL,
            "file": "data/places/source/KATO_17.11.2026.xlsx",
            "sha256": hashlib.sha256(SOURCE.read_bytes()).hexdigest(),
            "classifier_rows": len(rows),
            "indexed_locality_records": len(settlements),
            "indexed_admin_objects": len(units) + len(region_rows) + len(district_rows),
            "expected_check": {"as_of": "2026-07-01", "regions": 17, "cities": 90, "towns": 29, "villages": 6060, "source": "https://stat.gov.kz/ru/industries/social-statistics/demography/publications/335821/"},
            "kind_counts": dict(counts),
            "kind_note": "city/town/village are inferred from official bilingual name prefixes. 'other' means a terminal KATO code whose name does not provide a reliable category. These are classifier records, not a reconciled count of independent settlements.",
            "region_rows": len(region_rows),
            "district_rows": len(district_rows),
            "coordinate_matches": coordinates_count,
            "coordinate_source": "GeoNames CC BY 4.0; coordinates are attached only for unique high-confidence name matches inside the same KATO region. This is a source match, not a field survey.",
            "alias_note": "No unverified alternate or historical names are added. Search normalizes Kazakh/Russian scripts, common transliterations, punctuation and case.",
        },
        "regions": region_rows,
        "districts": district_rows,
        "places": settlements,
        "units": units,
    }
    OUTPUT.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(json.dumps({"rows": len(rows), "indexed_locality_records": len(settlements), "kind_counts": dict(counts), "regions": len(region_rows), "districts": len(district_rows), "geo_coordinates": coordinates_count, "bytes": OUTPUT.stat().st_size}, ensure_ascii=False))

if __name__ == "__main__":
    main()
