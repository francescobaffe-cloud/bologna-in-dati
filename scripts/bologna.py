"""
Dati del Comune di Bologna dal portale open data (piattaforma Opendatasoft).

Siccome i nomi delle colonne delle tabelle del Comune non sono documentati in
modo stabile, il programma:
1. legge la descrizione della tabella (elenco dei campi);
2. riconosce i campi giusti (anno, quartiere, numero di residenti);
3. fa i conti e li sottopone a un CONTROLLO DI PLAUSIBILITÀ: se il totale
   dei residenti non è credibile per Bologna, il dato viene scartato.
Tutto quello che fa viene annotato, così un errore si corregge leggendo il registro.
"""

import json
import re
import unicodedata
import urllib.parse

BASE = "https://opendata.comune.bologna.it/api/explore/v2.1"
PORTALE = "https://opendata.comune.bologna.it/explore/dataset/{}/"

DATASET_POPOLAZIONE = [
    "annuale_popolazione_residente_eta_quart_zonadal1986",
    "popolazione-residente-per-stato-civile-eta-sessocittadinanza-quartiere-e-zona-se",
]
# Residenti nel Comune di Bologna: circa 390mila negli ultimi decenni.
# Un totale fuori da questo intervallo vuol dire che i conti sono sbagliati.
POP_MIN, POP_MAX = 330_000, 450_000

NUMERICI = ("int", "double")


def norm(s):
    s = unicodedata.normalize("NFD", str(s)).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", " ", s.lower()).strip()


def campi(scarica_json, dataset):
    meta = scarica_json(f"{BASE}/catalog/datasets/{dataset}", tentativi=2, attesa=5)
    return meta.get("fields") or meta.get("dataset", {}).get("fields") or []


def scegli_campi(fields):
    nomi = [(f["name"], f.get("type", ""), norm(f.get("label", "")) + " " + norm(f["name"])) for f in fields]
    anno = next((n for n, t, l in nomi if re.search(r"\banno\b", l)), None)
    quart = next((n for n, t, l in nomi if "quartiere" in l), None)
    valore = next((n for n, t, l in nomi if t in NUMERICI and n not in (anno,)
                   and re.search(r"resident|popolaz|totale|numero|valore|abitanti", l)
                   and not re.search(r"\beta\b|codice|cod ", l)), None)
    return anno, quart, valore


def cerca(scarica_json, frasi, limite=50):
    """Cerca nel catalogo del Comune. Restituisce i dataset trovati (senza doppioni),
    ciascuno con id, titolo, numero di righe e campi."""
    visti, out = set(), []
    for frase in frasi:
        cond = " AND ".join(f'"{w}"' for w in frase.split())
        q = urllib.parse.urlencode({"where": cond, "limit": limite})
        try:
            res = scarica_json(f"{BASE}/catalog/datasets?" + q, tentativi=2, attesa=5).get("results", [])
        except Exception:
            continue
        for d in res:
            ds = d.get("dataset_id")
            if ds and ds not in visti:
                visti.add(ds)
                meta = d.get("metas", {}).get("default", {})
                out.append({"id": ds, "titolo": meta.get("title") or "", "righe": meta.get("records_count"),
                            "fields": d.get("fields", [])})
    return out


def _q(nome):
    """Nome di campo protetto per le interrogazioni (serve se inizia con una cifra)."""
    return "`" + nome + "`"


def _prova_popolazione(scarica_json, ds, fields, note):
    anno, quart, valore = scegli_campi(fields)
    colonne_anno = sorted(f["name"] for f in fields if re.fullmatch(r"(19|20)\d\d", f["name"]) and f.get("type") in NUMERICI)
    rec = f"{BASE}/catalog/datasets/{ds}/records"
    if quart and not anno and colonne_anno:
        # formato «largo»: una colonna per ogni anno (es. campo "2025")
        sel = ", ".join(f"sum({_q(c)}) as y{c}" for c in colonne_anno)
        tot = scarica_json(rec + "?" + urllib.parse.urlencode({"select": sel, "limit": 1}), tentativi=2, attesa=5).get("results", [{}])[0]
        serie = [[c, tot.get("y" + c)] for c in colonne_anno if tot.get("y" + c)]
        ultimo = colonne_anno[-1]
        q = urllib.parse.urlencode({"select": f"{_q(quart)} as quartiere, sum({_q(ultimo)}) as totale", "group_by": _q(quart), "limit": 50})
        campi_usati = {"anno": "colonne " + ", ".join(colonne_anno), "quartiere": quart, "valore": ultimo}
    elif anno and quart and valore:
        q0 = urllib.parse.urlencode({"select": f"{_q(anno)} as anno, sum({_q(valore)}) as totale",
                                     "group_by": _q(anno), "order_by": _q(anno), "limit": 100})
        righe = scarica_json(rec + "?" + q0, tentativi=2, attesa=5).get("results", [])
        serie = [[str(r["anno"])[:4], r["totale"]] for r in righe if r.get("totale")]
        if not serie:
            note.append(f"{ds}: nessun totale per anno")
            return None
        va = righe[-1]["anno"]
        filtro = f"{_q(anno)}={json.dumps(va)}" if isinstance(va, str) else f"{_q(anno)}={va}"
        q = urllib.parse.urlencode({"select": f"{_q(quart)} as quartiere, sum({_q(valore)}) as totale",
                                    "where": filtro, "group_by": _q(quart), "limit": 50})
        campi_usati = {"anno": anno, "quartiere": quart, "valore": valore}
    else:
        note.append(f"{ds}: campi non riconosciuti (anno={anno}, quartiere={quart}, valore={valore}); "
                    f"campi: {[f['name'] + ':' + f.get('type', '') for f in fields][:20]}")
        return None
    if not serie:
        note.append(f"{ds}: nessun totale")
        return None
    fuori = [x for x in serie if not (POP_MIN <= x[1] <= POP_MAX)]
    if fuori:
        note.append(f"{ds}: totali non plausibili per Bologna (es. {fuori[:3]})")
        return None
    per_q = scarica_json(rec + "?" + q, tentativi=2, attesa=5).get("results", [])
    per_q = {str(r["quartiere"]): r["totale"] for r in per_q if r.get("quartiere") not in (None, "")}
    somma = sum(per_q.values())
    if abs(somma - serie[-1][1]) > 0.01 * serie[-1][1] or not (5 <= len(per_q) <= 9):
        note.append(f"{ds}: somma dei quartieri ({somma}) diversa dal totale ({serie[-1][1]}) "
                    f"o numero di quartieri strano ({len(per_q)}: {list(per_q)[:10]})")
        return None
    return {"stato": "ok", "anno": serie[-1][0], "serie_totale": serie, "per_quartiere": per_q,
            "dataset": ds, "url": PORTALE.format(ds), "campi_usati": campi_usati}


def popolazione(scarica_json):
    note = []
    candidati = []
    for ds in DATASET_POPOLAZIONE:          # nomi noti, se ancora esistono
        try:
            candidati.append({"id": ds, "titolo": ds, "fields": campi(scarica_json, ds)})
        except Exception as e:
            note.append(f"{ds}: {e}")
    trovati = cerca(scarica_json, ["popolazione residente quartiere", "popolazione quartiere", "residenti quartiere"])
    trovati = [d for d in trovati if any("quartiere" in norm(f.get("name", "") + " " + f.get("label", "")) for f in d["fields"])]
    trovati.sort(key=lambda d: (0 if "popolazione" in norm(d["titolo"]) else 1, 0 if "eta" in norm(d["titolo"]) else 1))
    note.append(f"candidati dal catalogo: {[d['id'] for d in trovati][:12]}")
    candidati += trovati
    validi = []
    for d in candidati[:10]:
        try:
            r = _prova_popolazione(scarica_json, d["id"], d["fields"], note)
            if r:
                validi.append(r)
                note.append(f"{d['id']}: valido, ultimo anno {r['anno']}")
        except Exception as e:
            note.append(f"{d['id']}: {e}")
    if validi:
        # vince la tabella con il dato più recente (a parità, quella con la serie più lunga)
        validi.sort(key=lambda r: (r["anno"], len(r["serie_totale"])), reverse=True)
        r = validi[0]
        r["note"] = note
        return r
    return {"stato": "non_disponibile", "note": note}


def confini_quartieri(scarica_json):
    """Cerca nel catalogo una tabella con le FORME dei quartieri (poligoni) e la
    scarica in GeoJSON. Deve contenere tra 5 e 9 elementi."""
    note = []
    trovati = cerca(scarica_json, ["quartieri", "confini quartieri", "perimetri quartieri", "quartieri cittadini",
                                   "limiti amministrativi", "circoscrizioni"])
    candidati = [d for d in trovati
                 if any(f.get("type") == "geo_shape" for f in d["fields"])
                 and (d["righe"] is None or 5 <= d["righe"] <= 9)]
    candidati.sort(key=lambda d: 0 if "quartier" in norm(d["titolo"] + " " + d["id"]) else 1)
    note.append(f"candidati: {[(d['id'], d['righe']) for d in candidati][:12]}")
    if not candidati:
        forme = [(d["id"], d["righe"]) for d in trovati if any(f.get("type") == "geo_shape" for f in d["fields"])]
        note.append(f"tabelle con forme trovate ma con un numero di elementi diverso da 5-9: {forme[:15]}")
    if not candidati:
        return aree_per_quartiere(scarica_json, trovati, note)
    for d in candidati[:6]:
        ds = d["id"]
        try:
            gj = scarica_json(f"{BASE}/catalog/datasets/{ds}/exports/geojson", tentativi=2, attesa=5)
            feats = gj.get("features", [])
            if not (5 <= len(feats) <= 9):
                note.append(f"{ds}: {len(feats)} forme, non sembrano i quartieri")
                continue
            if not all((f.get("geometry") or {}).get("type") in ("Polygon", "MultiPolygon") for f in feats):
                note.append(f"{ds}: non sono poligoni")
                continue
            props = feats[0].get("properties", {})
            nome = next((k for k in props if "quartiere" in norm(k)), None) or \
                next((k for k in props if norm(k) in ("nome", "name", "denominazione", "nomequart")), None) or \
                next((k for k in props if isinstance(props[k], str) and len(props[k]) > 3), None)
            if not nome:
                note.append(f"{ds}: nessun campo con il nome del quartiere ({list(props)})")
                continue
            for f in feats:
                f["properties"] = {"nome": str(f["properties"].get(nome, ""))}
            return ({"type": "FeatureCollection", "features": feats},
                    {"stato": "ok", "dataset": ds, "url": PORTALE.format(ds), "campo_nome": nome, "note": note})
        except Exception as e:
            note.append(f"{ds}: {e}")
    return None, {"stato": "non_disponibile", "note": note}


def aree_per_quartiere(scarica_json, trovati, note):
    """Ripiego: il Comune divide la città in aree statistiche, ognuna dentro un quartiere.
    Si scaricano le aree e si etichetta ciascuna con il suo quartiere: sulla mappa
    vengono colorate come il quartiere, così i 6 quartieri si vedono comunque."""
    extra = cerca(scarica_json, ["aree statistiche", "zone statistiche"])
    tutti = {d["id"]: d for d in trovati + extra}
    candidati = [d for d in tutti.values()
                 if any(f.get("type") == "geo_shape" for f in d["fields"])
                 and re.search(r"aree statistiche|zone statistiche", norm(d["titolo"] + " " + d["id"]))]
    note.append(f"ripiego sulle aree statistiche, candidati: {[(d['id'], d['righe']) for d in candidati]}")
    for d in candidati[:3]:
        ds = d["id"]
        try:
            gj = scarica_json(f"{BASE}/catalog/datasets/{ds}/exports/geojson", tentativi=2, attesa=5)
            feats = [f for f in gj.get("features", []) if (f.get("geometry") or {}).get("type") in ("Polygon", "MultiPolygon")]
            if not feats:
                note.append(f"{ds}: nessun poligono")
                continue
            props = feats[0].get("properties", {})
            kq = next((k for k in props if "quartiere" in norm(k)), None)
            ka = next((k for k in props if re.search(r"area|nome|denominaz", norm(k)) and k != kq), None)
            if not kq:
                note.append(f"{ds}: le aree non indicano il quartiere ({list(props)})")
                continue
            quartieri = {str(f["properties"].get(kq, "")) for f in feats}
            quartieri.discard("")
            if not (5 <= len(quartieri) <= 9):
                note.append(f"{ds}: {len(quartieri)} quartieri diversi nelle aree, non plausibile")
                continue
            for f in feats:
                p = f["properties"]
                f["properties"] = {"nome": str(p.get(kq, "")), "area": str(p.get(ka, "")) if ka else ""}
            return ({"type": "FeatureCollection", "features": feats},
                    {"stato": "ok", "tipo": "aree", "dataset": ds, "url": PORTALE.format(ds),
                     "campo_nome": kq, "aree": len(feats), "quartieri": sorted(quartieri), "note": note})
        except Exception as e:
            note.append(f"{ds}: {e}")
    return None, {"stato": "non_disponibile", "note": note}


def catalogo(scarica_json, parole):
    """Per ogni parola chiave: dataset trovati, con campi ed esempio di righe,
    così si può decidere con cognizione quali collegare al sito."""
    out = {}
    for p in parole:
        q = urllib.parse.urlencode({"where": f'"{p}"', "limit": 20})
        try:
            res = scarica_json(f"{BASE}/catalog/datasets?" + q, tentativi=2, attesa=5).get("results", [])
            out[p] = [{
                "id": d.get("dataset_id"),
                "titolo": d.get("metas", {}).get("default", {}).get("title"),
                "modificato": d.get("metas", {}).get("default", {}).get("modified"),
                "righe": d.get("metas", {}).get("default", {}).get("records_count"),
                "campi": [f"{f.get('name')}:{f.get('type')}" for f in d.get("fields", [])][:25],
            } for d in res]
        except Exception as e:
            out[p] = {"errore": str(e)[:200]}
    return out
