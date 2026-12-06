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
    """Nome di campo per le interrogazioni: i nomi normali vanno scritti così come sono,
    quelli che iniziano con una cifra (es. «2025») vanno tra apici inversi."""
    return nome if re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", nome) else "`" + nome + "`"


def aggrega(scarica_json, ds, select, group_by=None, where=None):
    """Somme raggruppate sulla tabella del Comune. Usa l'esportazione (nessun limite di righe);
    se non funziona ripiega sull'interrogazione normale (massimo 100 righe)."""
    par = {"select": select}
    if group_by:
        par["group_by"] = group_by
    if where:
        par["where"] = where
    try:
        r = scarica_json(f"{BASE}/catalog/datasets/{ds}/exports/json?" + urllib.parse.urlencode(par), tentativi=2, attesa=5)
        if isinstance(r, list) and r:
            return r
    except Exception:
        pass
    par["limit"] = 100
    return scarica_json(f"{BASE}/catalog/datasets/{ds}/records?" + urllib.parse.urlencode(par), tentativi=2, attesa=5).get("results", [])


RIGHE_TOTALE = re.compile(r"^(tot|totale|tutt|bologna$|comune)", re.I)


def filtro_senza_totali(scarica_json, ds, fields, valore):
    """Alcune tabelle contengono righe di subtotale (es. eta = «Totale»): vanno escluse,
    altrimenti le persone vengono contate due volte."""
    condizioni = []
    for f in fields:
        if f.get("type") != "text":
            continue
        try:
            vals = aggrega(scarica_json, ds, f"{_q(f['name'])} as v, sum({_q(valore)}) as n", group_by=_q(f["name"]))
        except Exception:
            continue
        for r in vals:
            v = r.get("v")
            if isinstance(v, str) and RIGHE_TOTALE.match(v.strip()):
                condizioni.append(f'{_q(f["name"])} != {json.dumps(v)}')
    return " and ".join(condizioni) or None


def _prova_popolazione(scarica_json, ds, fields, note):
    anno, quart, valore = scegli_campi(fields)
    colonne_anno = sorted(f["name"] for f in fields if re.fullmatch(r"(19|20)\d\d", f["name"]) and f.get("type") in NUMERICI)
    rec = f"{BASE}/catalog/datasets/{ds}/records"
    if quart and not anno and colonne_anno:
        # formato «largo»: una colonna per ogni anno (es. campo "2025")
        ultimo = colonne_anno[-1]
        dove = filtro_senza_totali(scarica_json, ds, fields, ultimo)
        if dove:
            note.append(f"{ds}: escluse righe di totale ({dove})")
        sel = ", ".join(f"sum({_q(c)}) as y{c}" for c in colonne_anno)
        tot = (aggrega(scarica_json, ds, sel, where=dove) or [{}])[0]
        serie = [[c, tot.get("y" + c)] for c in colonne_anno if tot.get("y" + c)]
        righe_q = aggrega(scarica_json, ds, f"{_q(quart)} as nome_q, sum({_q(ultimo)}) as totale", group_by=_q(quart), where=dove)
        righe_q = [{"quartiere": r.get("nome_q"), "totale": r.get("totale")} for r in righe_q]
        q = None
        campi_usati = {"anno": "colonne " + ", ".join(colonne_anno), "quartiere": quart, "valore": ultimo, "filtro": dove}
    elif anno and quart and valore:
        q0 = urllib.parse.urlencode({"select": f"{_q(anno)} as anno, sum({_q(valore)}) as totale",
                                     "group_by": _q(anno), "limit": 100})
        righe = scarica_json(rec + "?" + q0, tentativi=2, attesa=5).get("results", [])
        righe = sorted(righe, key=lambda r: str(r.get("anno")))
        serie = [[str(r["anno"])[:4], r["totale"]] for r in righe if r.get("totale") and r.get("anno") is not None]
        if not serie:
            note.append(f"{ds}: nessun totale per anno")
            return None
        va = righe[-1]["anno"]
        filtro = f"{_q(anno)}={json.dumps(va)}" if isinstance(va, str) else f"{_q(anno)}={va}"
        q = urllib.parse.urlencode({"select": f"{_q(quart)} as quartiere, sum({_q(valore)}) as totale",
                                    "where": filtro, "group_by": _q(quart), "limit": 100})
        campi_usati = {"anno": anno, "quartiere": quart, "valore": valore}
        righe_q = None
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
    per_q = righe_q if q is None else scarica_json(rec + "?" + q, tentativi=2, attesa=5).get("results", [])
    per_q = {str(r["quartiere"]): r["totale"] for r in per_q if r.get("quartiere") not in (None, "")}
    somma = sum(per_q.values())
    if abs(somma - serie[-1][1]) > 0.01 * serie[-1][1] or not (5 <= len(per_q) <= 9):
        note.append(f"{ds}: somma dei quartieri ({somma}) diversa dal totale ({serie[-1][1]}) "
                    f"o numero di quartieri strano ({len(per_q)}: {list(per_q)[:10]})")
        return None
    return {"stato": "ok", "anno": serie[-1][0], "serie_totale": serie, "per_quartiere": per_q,
            "dataset": ds, "url": PORTALE.format(ds), "campi_usati": campi_usati, "_fields": fields}


def _classe_eta(v):
    """Etichetta di età -> (da, a) inclusi. Gestisce '45', '00_17', '18-24', '18 e oltre', '100+'."""
    t = str(v).strip().lower()
    m = re.fullmatch(r"(\d+)\s*(?:[_\-–]|a)\s*(\d+)", t)
    if m:
        return int(m.group(1)), int(m.group(2))
    m = re.fullmatch(r"(\d+)\s*(?:\+|e oltre|e più|e piu|anni e oltre)", t)
    if m:
        return int(m.group(1)), 200
    m = re.fullmatch(r"(\d+)", t)
    if m:
        return int(m.group(1)), int(m.group(1))
    return None


SPECIALI = re.compile(r"^(none|null|senza fissa dimora|non definit|non attribuit|n\.?d\.?)$", re.I)


def statistiche_zone(scarica_json, pop, note):
    """Per quartiere e per zona: residenti, % stranieri, % over 65, % under 15.
    Ogni quota passa un controllo di plausibilità, altrimenti non viene pubblicata."""
    fields = pop.get("_fields", [])
    ds = pop["dataset"]
    nomi = {f["name"]: norm(f["name"] + " " + f.get("label", "")) for f in fields}
    quart = pop["campi_usati"]["quartiere"]
    zona = next((n for n, l in nomi.items() if re.search(r"\bzona\b", l)), None)
    eta = next((n for n, l in nomi.items() if re.search(r"\beta\b", l)), None)
    citt = next((n for n, l in nomi.items() if "cittadinanza" in l), None)
    val = pop["campi_usati"]["valore"]
    dove = pop["campi_usati"].get("filtro")
    if pop["campi_usati"]["anno"] and not str(pop["campi_usati"]["anno"]).startswith("colonne"):
        return None   # formato «lungo»: per ora le statistiche per zona solo dal formato per colonne
    chiavi = [_q(quart)] + ([_q(zona)] if zona else [])
    sel_k = f"{_q(quart)} as q" + (f", {_q(zona)} as z" if zona else "")
    base = aggrega(scarica_json, ds, f"{sel_k}, sum({_q(val)}) as n", group_by=", ".join(chiavi), where=dove)
    out = {"livelli": {}, "campi": {"zona": zona, "eta": eta, "cittadinanza": citt}}

    def accumula(righe, extra_key=None):
        acc = {}
        for r in righe:
            k = (str(r.get("q")), str(r.get("z")) if zona else None)
            acc.setdefault(k, {})
            acc[k][r.get(extra_key) if extra_key else "_"] = acc[k].get(r.get(extra_key) if extra_key else "_", 0) + (r.get("n") or 0)
        return acc

    totali = {k: v["_"] for k, v in accumula(base).items()}
    if abs(sum(totali.values()) - pop["serie_totale"][-1][1]) > 0.01 * pop["serie_totale"][-1][1]:
        note.append("statistiche per zona: la somma delle zone non torna con il totale, non pubblicate")
        return None
    quote = {}
    if citt:
        r = aggrega(scarica_json, ds, f"{sel_k}, {_q(citt)} as c, sum({_q(val)}) as n", group_by=", ".join(chiavi + [_q(citt)]), where=dove)
        valori = {str(x.get("c")) for x in r}
        italia = [v for v in valori if re.match(r"\s*ital", v, re.I)]
        if len(italia) == 1:
            acc = accumula(r, "c")
            quote["stranieri"] = {k: 1 - acc[k].get(italia[0], 0) / totali[k] for k in acc if totali.get(k)}
        else:
            note.append(f"cittadinanza: valori non riconosciuti ({sorted(valori)[:8]})")
    if eta:
        r = aggrega(scarica_json, ds, f"{sel_k}, {_q(eta)} as e, sum({_q(val)}) as n", group_by=", ".join(chiavi + [_q(eta)]), where=dove)
        acc = accumula(r, "e")
        classi = {str(e): _classe_eta(e) for k in acc for e in acc[k] if not SPECIALI.match(str(e))}
        if classi and all(c is not None for c in classi.values()):
            for nome, soglia, sopra in (("over65", 65, True), ("under15", 15, False), ("under18", 18, False)):
                # si può calcolare solo se nessuna classe «scavalca» la soglia
                if any(c[0] < soglia <= c[1] for c in classi.values()):
                    continue
                def dentro(e):
                    c = classi.get(str(e))
                    return c is not None and ((c[0] >= soglia) if sopra else (c[1] < soglia))
                quote[nome] = {k: sum(n for e, n in acc[k].items() if dentro(e)) / totali[k] for k in acc if totali.get(k)}
            if "under15" in quote and "under18" in quote:
                quote.pop("under18")
            note.append(f"età: classi {sorted(classi)[:10]}, quote calcolabili: {[m for m in quote if m != 'stranieri']}")
        else:
            note.append(f"età: classi non riconosciute ({sorted({str(e) for k in acc for e in acc[k]})[:8]})")
    limiti = {"stranieri": (0.02, 0.45), "over65": (0.08, 0.45), "under15": (0.04, 0.25), "under18": (0.06, 0.30)}
    def speciale(k):
        return any(SPECIALI.match(str(x)) for x in k if x is not None)
    for nome, (lo, hi) in limiti.items():
        if nome in quote:
            valori = {k: v for k, v in quote[nome].items() if not speciale(k)}
            fuori = {f"{k[0]}/{k[1]}": round(v, 3) for k, v in valori.items() if not (lo <= v <= hi)}
            if fuori:
                note.append(f"{nome}: quote fuori dai limiti plausibili, non pubblicate ({list(fuori.items())[:5]})")
                quote.pop(nome)

    def livello(per_zona):
        righe = []
        for (q, z), n in sorted(totali.items()):
            if per_zona is False or SPECIALI.match(str(q)) or (z is not None and SPECIALI.match(str(z))):
                continue
            righe.append({"quartiere": q, "zona": z, "residenti": n,
                          **{m: round(100 * quote[m][(q, z)], 1) for m in quote if (q, z) in quote[m]},
                          **{m + "_n": round(quote[m][(q, z)] * n) for m in quote if (q, z) in quote[m]}})
        return righe
    zone_righe = livello(True)
    # aggregato per quartiere
    per_q = {}
    for r in zone_righe:
        a = per_q.setdefault(r["quartiere"], {"quartiere": r["quartiere"], "residenti": 0, "_w": {}})
        a["residenti"] += r["residenti"]
        for m in quote:
            if m in r:
                a["_w"][m] = a["_w"].get(m, 0) + r[m] * r["residenti"]
    quartieri = []
    for a in per_q.values():
        quartieri.append({"quartiere": a["quartiere"], "residenti": a["residenti"],
                          **{m: round(w / a["residenti"], 1) for m, w in a["_w"].items()},
                          **{m + "_n": round(w / 100) for m, w in a["_w"].items()}})
    out["livelli"]["quartieri"] = quartieri
    if zona:
        out["livelli"]["zone"] = zone_righe
    out["misure"] = sorted(quote)
    return out


def abitazioni(scarica_json):
    """Numero di abitazioni (unità immobiliari a uso abitativo, campo uiu_abitaz) per quartiere,
    dalla tabella «patrimonio-abitativo» del Comune. Controllo: il totale deve essere
    credibile per Bologna (tra 150 e 320 mila abitazioni) e i quartieri tra 5 e 9."""
    ds = "patrimonio-abitativo"
    try:
        fields = {f["name"] for f in campi(scarica_json, ds)}
        if not {"nomequart", "uiu_abitaz"} <= fields:
            return {"stato": "non_disponibile", "note": [f"campi cambiati: {sorted(fields)}"]}
        dove = None
        if "data_ril" in fields:
            date = aggrega(scarica_json, ds, "data_ril as d, count(*) as n", group_by="data_ril")
            date = sorted(str(r["d"])[:10] for r in date if r.get("d"))
            if date:
                dove = f"data_ril = date'{date[-1]}'"
        sel = "nomequart as nome_q, sum(uiu_abitaz) as n" + (", max(data_ril) as data" if "data_ril" in fields else "")
        righe = aggrega(scarica_json, ds, sel, group_by="nomequart", where=dove)
        per_q = {str(r["nome_q"]): r["n"] for r in righe if r.get("nome_q") and r.get("n")}
        tot = sum(per_q.values())
        if not (150_000 <= tot <= 320_000) or not (5 <= len(per_q) <= 9):
            return {"stato": "non_disponibile", "note": [f"totale non plausibile ({tot}) o quartieri strani ({list(per_q)}); filtro data: {dove}"]}
        date = [str(r.get("data"))[:10] for r in righe if r.get("data")]
        return {"stato": "ok", "per_quartiere": per_q, "totale": tot, "data": max(date) if date else None,
                "dataset": ds, "url": PORTALE.format(ds)}
    except Exception as e:
        return {"stato": "non_disponibile", "note": [str(e)[:200]]}


def patrimonio_abitativo(scarica_json):
    """Solo diagnostica per ora: campi ed esempi della tabella del patrimonio abitativo,
    per capire cosa contiene prima di pubblicarla."""
    try:
        meta = campi(scarica_json, "patrimonio-abitativo")
        es = scarica_json(f"{BASE}/catalog/datasets/patrimonio-abitativo/records?limit=3", tentativi=2, attesa=5).get("results", [])
        for e in es:
            for k in list(e):
                if isinstance(e[k], dict):
                    e[k] = "(forma)"
        return {"campi": [f"{f['name']}:{f.get('type')}" for f in meta], "esempi": es}
    except Exception as e:
        return {"errore": str(e)[:200]}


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
        storica = max(validi, key=lambda x: len(x["serie_totale"]))
        if len(storica["serie_totale"]) > len(r["serie_totale"]):
            r["serie_storica"] = {"serie": storica["serie_totale"], "dataset": storica["dataset"], "url": storica["url"]}
        try:
            r["zone"] = statistiche_zone(scarica_json, r, note)
        except Exception as e:
            note.append(f"statistiche per zona: {e}")
        for v in validi:
            v.pop("_fields", None)
        r["note"] = note
        return r
    return {"stato": "non_disponibile", "note": note}


DS_CONFINI_NOTO = "quartieri-di-bologna"
DS_AREE_NOTO = "aree-statistiche"


def confini_quartieri(scarica_json):
    """Cerca nel catalogo una tabella con le FORME dei quartieri (poligoni) e la
    scarica in GeoJSON. Deve contenere tra 5 e 9 elementi."""
    note = []
    trovati = cerca(scarica_json, ["quartieri", "confini quartieri", "perimetri quartieri", "quartieri cittadini",
                                   "limiti amministrativi", "circoscrizioni"])
    # Prima scelta: le aree statistiche, che portano anche le ZONE (es. le 4 zone del Navile).
    # Solo se non vanno si ripiega sui 6 poligoni dei quartieri, che le zone non le hanno.
    gj, info = aree_per_quartiere(scarica_json, trovati, note)
    if gj and any(f["properties"].get("zona") for f in gj["features"]):
        return gj, info
    note.append("aree statistiche senza zone: provo i confini dei 6 quartieri")
    candidati = [d for d in trovati
                 if any(f.get("type") == "geo_shape" for f in d["fields"])
                 and (d["righe"] is None or 5 <= d["righe"] <= 9)]
    candidati.sort(key=lambda d: 0 if "quartier" in norm(d["titolo"] + " " + d["id"]) else 1)
    # la tabella che ha sempre funzionato va provata per prima, anche se la ricerca nel catalogo
    # (che a volte restituisce risultati diversi) non la trova
    if not any(d["id"] == DS_CONFINI_NOTO for d in candidati):
        candidati.insert(0, {"id": DS_CONFINI_NOTO, "titolo": "Quartieri di Bologna", "righe": None, "fields": []})
    note.append(f"candidati: {[(d['id'], d['righe']) for d in candidati][:12]}")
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
    if gj:   # aree statistiche senza zone: meglio di niente
        return gj, info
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
    # la tabella che ha sempre funzionato si prova per prima, anche se la ricerca non la restituisce
    candidati = [d for d in candidati if d["id"] != DS_AREE_NOTO]
    candidati.insert(0, {"id": DS_AREE_NOTO, "titolo": "Aree statistiche", "righe": None, "fields": []})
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
            kz = next((k for k in props if norm(k) == "zona"), None) or \
                next((k for k in props if re.search(r"\bzona\b", norm(k)) and "fiu" not in norm(k) and k != kq), None)
            ka = next((k for k in props if re.search(r"area|nome|denominaz", norm(k)) and k not in (kq, kz)), None)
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
                f["properties"] = {"nome": str(p.get(kq, "")), "zona": str(p.get(kz, "")) if kz else "",
                                   "area": str(p.get(ka, "")) if ka else ""}
            return ({"type": "FeatureCollection", "features": feats},
                    {"stato": "ok", "tipo": "aree", "dataset": ds, "url": PORTALE.format(ds),
                     "campo_nome": kq, "aree": len(feats), "quartieri": sorted(quartieri), "note": note})
        except Exception as e:
            note.append(f"{ds}: {e}")
    return None, {"stato": "non_disponibile", "note": note}


def _token(s):
    return {t for t in norm(s).split() if len(t) > 3 and t not in ("quartiere", "zona", "area")}


def _simile(a, b):
    na, nb = norm(a), norm(b)
    if not na or not nb:
        return False
    return na == nb or na.startswith(nb) or nb.startswith(na) or bool(_token(a) & _token(b))


def collega_zone(gj, pop):
    """Collega ogni area della mappa alla zona (e al quartiere) della tabella dei residenti.
    Scrive nel registro i nomi che non trovano corrispondenza, per poterli correggere."""
    zone = ((pop or {}).get("zone") or {}).get("livelli", {}).get("zone") or []
    quartieri = list(((pop or {}).get("per_quartiere") or {}).keys())
    nomi_zone = sorted({r["zona"] for r in zone if r.get("zona")})
    geo_zone = sorted({f["properties"].get("zona", "") for f in gj["features"]} - {""})
    geo_q = sorted({f["properties"].get("nome", "") for f in gj["features"]} - {""})
    mappa_z = {g: next((z for z in nomi_zone if norm(z) == norm(g)), None) or next((z for z in nomi_zone if _simile(z, g)), None) for g in geo_zone}
    mappa_q = {g: next((q for q in quartieri if norm(q) == norm(g)), None) or next((q for q in quartieri if _simile(q, g)), None) for g in geo_q}
    for f in gj["features"]:
        p = f["properties"]
        p["zona_dati"] = mappa_z.get(p.get("zona", ""))
        p["quartiere_dati"] = mappa_q.get(p.get("nome", ""))
    return {
        "zone_tabella": nomi_zone, "zone_mappa": geo_zone,
        "zone_mappa_senza_dati": [g for g, z in mappa_z.items() if not z],
        "zone_tabella_senza_forma": [z for z in nomi_zone if z not in mappa_z.values()],
        "quartieri_mappa_senza_dati": [g for g, q in mappa_q.items() if not q],
    }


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
