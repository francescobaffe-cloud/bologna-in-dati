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


def confronto(prova_variante, indicatori_scaricati, assoluti=None):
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
        valori = {}
        for geo, serie in r["serie"].items():
            if not serie:
                continue
            t, v, flag = serie[-1]
            prima = next((x[1] for x in serie if x[0] == _un_anno_prima(t)), None)
            valori[geo] = [t, v, flag, prima]
        a = assoluti.get(voce["id"])
        ass = None
        if a:
            try:
                ra = prova_variante(a["dataset"], a["filtri"], ["IT"] + [p for p in UE27 if p != "IT"] + ["EU27_2020"], voce.get("da_usato"))
                ass = {"etichetta": a["etichetta"], "valori": {}}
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
