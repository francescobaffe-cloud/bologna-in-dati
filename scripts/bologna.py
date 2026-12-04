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


def popolazione(scarica_json):
    note = []
    for ds in DATASET_POPOLAZIONE:
        try:
            fields = campi(scarica_json, ds)
            anno, quart, valore = scegli_campi(fields)
            if not (anno and quart and valore):
                note.append(f"{ds}: campi non riconosciuti (anno={anno}, quartiere={quart}, valore={valore}); "
                            f"campi presenti: {[f['name'] + ':' + f.get('type', '') for f in fields]}")
                continue
            rec = f"{BASE}/catalog/datasets/{ds}/records"
            # serie del totale per anno
            q = urllib.parse.urlencode({"select": f"{anno} as anno, sum({valore}) as totale",
                                        "group_by": anno, "order_by": anno, "limit": 100})
            righe = scarica_json(rec + "?" + q, tentativi=2, attesa=5).get("results", [])
            serie = [[str(r["anno"])[:4], r["totale"]] for r in righe if r.get("totale")]
            if not serie:
                note.append(f"{ds}: nessun totale per anno")
                continue
            fuori = [s for s in serie if not (POP_MIN <= s[1] <= POP_MAX)]
            if fuori:
                note.append(f"{ds}: totali non plausibili per Bologna (es. {fuori[:3]}): "
                            f"probabilmente il campo {valore} non è il numero di residenti o la tabella ha righe di subtotale")
                continue
            ultimo = serie[-1][0]
            valore_anno = righe[-1]["anno"]
            filtro = f"{anno}={json.dumps(valore_anno)}" if isinstance(valore_anno, str) else f"{anno}={valore_anno}"
            q = urllib.parse.urlencode({"select": f"{quart} as quartiere, sum({valore}) as totale",
                                        "where": filtro, "group_by": quart, "limit": 50})
            per_q = scarica_json(rec + "?" + q, tentativi=2, attesa=5).get("results", [])
            per_q = {str(r["quartiere"]): r["totale"] for r in per_q if r.get("quartiere") is not None}
            somma = sum(per_q.values())
            if abs(somma - serie[-1][1]) > 0.01 * serie[-1][1] or not (5 <= len(per_q) <= 9):
                note.append(f"{ds}: la somma dei quartieri ({somma}) non torna con il totale "
                            f"({serie[-1][1]}) o numero di quartieri strano ({len(per_q)})")
                continue
            return {
                "stato": "ok", "anno": ultimo, "serie_totale": serie, "per_quartiere": per_q,
                "dataset": ds, "url": PORTALE.format(ds),
                "campi_usati": {"anno": anno, "quartiere": quart, "valore": valore},
                "note": note,
            }
        except Exception as e:
            note.append(f"{ds}: {e}")
    return {"stato": "non_disponibile", "note": note}


def confini_quartieri(scarica_json):
    """Cerca nel catalogo una tabella con la forma geografica dei quartieri e la
    scarica in formato GeoJSON. Deve contenere tra 5 e 9 quartieri."""
    note = []
    q = urllib.parse.urlencode({"where": '"quartieri"', "limit": 50})
    try:
        cat = scarica_json(f"{BASE}/catalog/datasets?" + q, tentativi=2, attesa=5).get("results", [])
    except Exception as e:
        return None, {"stato": "non_disponibile", "note": [f"catalogo: {e}"]}
    candidati = []
    for d in cat:
        ds = d.get("dataset_id", "")
        tipi = [f.get("type") for f in d.get("fields", [])]
        if "geo_shape" in tipi and "quartier" in ds and not re.search(r"case|elezion|consig|sezion|zone", ds):
            candidati.append(ds)
    note.append(f"candidati: {candidati}")
    for ds in candidati:
        try:
            gj = scarica_json(f"{BASE}/catalog/datasets/{ds}/exports/geojson", tentativi=2, attesa=5)
            feats = gj.get("features", [])
            if not (5 <= len(feats) <= 9):
                note.append(f"{ds}: {len(feats)} forme, non sembrano i quartieri")
                continue
            props = feats[0].get("properties", {})
            nome = next((k for k in props if "quartiere" in norm(k)), None) or \
                next((k for k in props if norm(k) in ("nome", "name", "denominazione")), None)
            if not nome:
                note.append(f"{ds}: nessun campo con il nome del quartiere ({list(props)})")
                continue
            for f in feats:
                f["properties"] = {"nome": str(f["properties"].get(nome, ""))}
            gj = {"type": "FeatureCollection", "features": feats}
            return gj, {"stato": "ok", "dataset": ds, "url": PORTALE.format(ds), "campo_nome": nome, "note": note}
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
