"""
Confronto Italia - paesi UE: per ogni indicatore si riscarica la stessa tabella
Eurostat (con gli stessi filtri che hanno funzionato per l'Italia) per tutti i
27 paesi, e si tiene per ogni paese l'ultimo valore e quello di un anno prima.
Scarica anche i confini dei paesi da GISCO, il servizio geografico di Eurostat.
"""

import re

UE27 = ["AT", "BE", "BG", "CY", "CZ", "DE", "DK", "EE", "EL", "ES", "FI", "FR", "HR", "HU", "IE",
        "IT", "LT", "LU", "LV", "MT", "NL", "PL", "PT", "RO", "SE", "SI", "SK"]

GISCO = [
    "https://gisco-services.ec.europa.eu/distribution/v2/countries/geojson/CNTR_RG_20M_2024_4326.geojson",
    "https://gisco-services.ec.europa.eu/distribution/v2/countries/geojson/CNTR_RG_20M_2020_4326.geojson",
    "https://gisco-services.ec.europa.eu/distribution/v2/countries/geojson/CNTR_RG_60M_2024_4326.geojson",
    "https://gisco-services.ec.europa.eu/distribution/v2/countries/geojson/CNTR_RG_60M_2020_4326.geojson",
]
# riquadro dell'Europa (per tenere anche i paesi vicini, in grigio)
LON, LAT = (-25, 45), (34, 72)


def _un_anno_prima(t):
    m = re.match(r"^(\d{4})(.*)$", t)
    return f"{int(m.group(1)) - 1}{m.group(2)}" if m else None


def confronto(prova_variante, indicatori_scaricati, assoluti=None, storiche=None):
    assoluti = assoluti or {}
    """indicatori_scaricati: le voci già scaricate per l'Italia (con dataset e filtri usati)."""
    out, note = {}, []
    for voce in indicatori_scaricati:
        if voce.get("nascosto") or voce.get("derivato") or voce.get("stato") not in ("ok",) or not voce.get("dataset_usato"):
            continue
        try:
            r = prova_variante(voce["dataset_usato"], voce["filtri_usati"], ["IT"] + [p for p in UE27 if p != "IT"] + ["EU27_2020"],
                               voce.get("da_usato"))
        except Exception as e:
            note.append(f"{voce['id']}: {str(e)[:200]}")
            continue
        if voce.get("scala"):
            r["serie"] = {g: [[x[0], round(x[1] * voce["scala"], 1) if x[1] is not None else None] + list(x[2:]) for x in sr] for g, sr in r["serie"].items()}
        valori = _ultimi(r["serie"])
        # un totale (es. popolazione): l'aggregato UE è il totale UE, non una media; si tiene a parte
        totale_ue = valori.pop("EU27_2020", None) if voce.get("senza_media_ue") else None
        if storiche is not None:
            storiche[voce["id"]] = compatta(r["serie"])
        a = assoluti.get(voce["id"])
        ass = None
        if a:
            try:
                ra = prova_variante(a["dataset"], a["filtri"], ["IT"] + [p for p in UE27 if p != "IT"] + ["EU27_2020"], voce.get("da_usato"))
                ass = {"etichetta": a["etichetta"], "cosa": a.get("cosa"), "cosa_neg": a.get("cosa_neg"), "valori": {}}
                for geo, serie in ra["serie"].items():
                    if serie:
                        ass["valori"][geo] = [serie[-1][0], serie[-1][1] * a["fattore"]]
            except Exception as e:
                note.append(f"{voce['id']} (numeri assoluti): {str(e)[:150]}")
        mancanti = [p for p in UE27 if p not in valori]
        out[voce["id"]] = {"titolo": voce["titolo"], "sezione": voce["sezione"], "unita": voce.get("unita", ""),
                           "decimali": voce.get("decimali", 1), "frase": voce.get("frase", ""),
                           "come_leggerlo": voce.get("come_leggerlo", ""), "valori": valori, "mancanti": mancanti, "assoluto": ass,
                           "dataset": voce["dataset_usato"], "filtri": voce["filtri_usati"], "url": voce["fonte"]["url"]}
        if totale_ue:
            out[voce["id"]]["totale_ue"] = totale_ue
    return out, note


def _ultimi(serie_per_geo):
    """Per ogni paese: ultimo periodo, valore, segnalazione e valore di un anno prima."""
    valori = {}
    for geo, serie in serie_per_geo.items():
        if not serie:
            continue
        t, v, flag = serie[-1][0], serie[-1][1], (serie[-1][2] if len(serie[-1]) > 2 else None)
        prima = next((x[1] for x in serie if x[0] == _un_anno_prima(t)), None)
        valori[geo] = [t, v, flag, prima]
    return valori


def compatta(serie_per_geo):
    """Serie storiche di tutti i paesi in forma compatta: un solo elenco di periodi
    e, per ogni paese, i valori nello stesso ordine (null dove il paese non ha il dato)."""
    import re as _re

    def chiave(t):
        m = _re.match(r"^(\d{4})(?:-?([MQS]?)(\d{1,2}))?$", t)
        if not m:
            return (t,)
        return (int(m.group(1)), int(m.group(3) or 0))
    periodi = sorted({x[0] for s in serie_per_geo.values() for x in s}, key=chiave)
    pos = {t: i for i, t in enumerate(periodi)}
    geo = {}
    for g, s in serie_per_geo.items():
        if not s:
            continue
        v = [None] * len(periodi)
        for x in s:
            v[pos[x[0]]] = x[1]
        geo[g] = v
    return {"t": periodi, "geo": geo}


def derivati(scarica_derivato, definizioni, usciti, storiche=None):
    """Indicatori calcolati dal sito (energia prodotta in casa, mix energetico) per tutti i 27 paesi:
    stessa procedura usata per l'Italia, ripetuta su tutti i paesi."""
    out, note = {}, []
    per_id = {u["id"]: u for u in usciti}
    for d in definizioni:
        u = per_id.get(d["id"], {})
        if u.get("stato") not in ("ok",):
            continue
        try:
            r = scarica_derivato(dict(d, paesi=["IT"] + [p for p in UE27 if p != "IT"] + ["EU27_2020"]))
        except Exception as e:
            note.append(f"{d['id']}: {str(e)[:200]}")
            continue
        valori = _ultimi(r["serie"])
        voce = {"titolo": u.get("titolo", d.get("titolo")), "sezione": u.get("sezione", d.get("sezione")), "unita": u.get("unita", d.get("unita", "")),
                "decimali": u.get("decimali", d.get("decimali", 1)), "frase": u.get("frase", ""), "come_leggerlo": u.get("come_leggerlo", ""),
                "valori": valori, "mancanti": [p for p in UE27 if p not in valori], "assoluto": None,
                "dataset": r.get("dataset_usato"), "filtri": r.get("filtri_usati"), "url": (u.get("fonte") or {}).get("url", ""), "derivato": True}
        if r.get("mix"):
            voce["mix"] = {g: m[-1] for g, m in r["mix"].items() if m}
            voce["componenti"] = r.get("componenti", [])
        out[d["id"]] = voce
        if storiche is not None:
            storiche[d["id"]] = compatta(r["serie"])
    return out, note


def _arrotonda(coord):
    if isinstance(coord[0], (int, float)):
        return [round(coord[0], 3), round(coord[1], 3)]
    return [_arrotonda(c) for c in coord]


def _nel_riquadro(geom):
    def punti(c):
        if isinstance(c[0], (int, float)):
            yield c
        else:
            for x in c:
                yield from punti(x)
    for lon, lat in punti(geom["coordinates"]):
        if LON[0] <= lon <= LON[1] and LAT[0] <= lat <= LAT[1]:
            return True
    return False


def confini(scarica_json):
    note = []
    for url in GISCO:
        try:
            gj = scarica_json(url, tentativi=2, attesa=10, timeout=180)
        except Exception as e:
            note.append(f"{url.rsplit('/', 1)[-1]}: {str(e)[:150]}")
            continue
        feats = []
        for f in gj.get("features", []):
            p = f.get("properties", {})
            cid = p.get("CNTR_ID") or p.get("cntr_id")
            g = f.get("geometry")
            if not cid or not g or not _nel_riquadro(g):
                continue
            g = {"type": g["type"], "coordinates": _arrotonda(g["coordinates"])}
            feats.append({"type": "Feature", "properties": {"id": cid, "ue": cid in UE27,
                                                            "nome": p.get("NAME_ENGL") or p.get("CNTR_NAME") or cid}, "geometry": g})
        n_ue = sum(1 for f in feats if f["properties"]["ue"])
        if n_ue < 25:
            note.append(f"{url.rsplit('/', 1)[-1]}: trovati solo {n_ue} paesi UE")
            continue
        return {"type": "FeatureCollection", "features": feats}, {"stato": "ok", "fonte": url, "note": note}
    return None, {"stato": "non_disponibile", "note": note}
