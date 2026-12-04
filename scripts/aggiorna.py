"""
Scarica i dati dalle fonti pubbliche e scrive data/indicatori.json.

Regole:
- Si usa solo la libreria standard di Python: nessuna installazione.
- Se una fonte non risponde o cambia formato, NON si inventa nulla:
  si tiene l'ultimo dato buono già salvato e lo si segna come "non aggiornato".
- Ogni indicatore porta con sé fonte, codice della tabella e link.

Uso:  python scripts/aggiorna.py
"""

import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone

sys.path.insert(0, os.path.dirname(__file__))
from indicatori import INDICATORI, PAESI  # noqa: E402

RADICE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FILE_DATI = os.path.join(RADICE, "data", "indicatori.json")
FILE_MANUALE = os.path.join(RADICE, "data", "manuale.json")
FILE_CATALOGO = os.path.join(RADICE, "data", "catalogo_bologna.json")

EUROSTAT_API = "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/"
EUROSTAT_BROWSER = "https://ec.europa.eu/eurostat/databrowser/view/{}/default/table?lang=it"
BOLOGNA_CATALOGO = "https://opendata.comune.bologna.it/api/explore/v2.1/catalog/datasets"

UA = {"User-Agent": "bologna-in-dati (progetto personale, dati pubblici)"}


def scarica_json(url, tentativi=3, attesa=10, timeout=120):
    """GET con qualche tentativo: le API pubbliche a volte sono lente."""
    ultimo_errore = None
    for i in range(tentativi):
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return json.loads(r.read().decode("utf-8"))
        except Exception as e:  # rete, timeout, JSON non valido, HTTP 4xx/5xx
            ultimo_errore = e
            if i < tentativi - 1:
                time.sleep(attesa)
    raise RuntimeError(f"{type(ultimo_errore).__name__}: {ultimo_errore}")


# ---------------------------------------------------------------- JSON-stat

def leggi_jsonstat(js):
    """Converte una risposta JSON-stat 2.0 (Eurostat) in una lista di record
    {dimensione: codice, ..., 'value': numero, 'status': flag o None}."""
    ids = js["id"]
    dimensioni = js["size"]
    codici = []
    for d in ids:
        indice = js["dimension"][d]["category"]["index"]
        if isinstance(indice, list):
            codici.append(indice)
        else:
            lista = [None] * len(indice)
            for codice, pos in indice.items():
                lista[pos] = codice
            codici.append(lista)

    valori = js.get("value", {})
    if isinstance(valori, list):
        valori = {str(i): v for i, v in enumerate(valori) if v is not None}
    stati = js.get("status", {})
    if isinstance(stati, list):
        stati = {str(i): s for i, s in enumerate(stati) if s}

    record = []
    for chiave, valore in valori.items():
        if valore is None:
            continue
        n = int(chiave)
        coord = []
        for dim in reversed(dimensioni):
            coord.append(n % dim)
            n //= dim
        coord.reverse()
        rec = {d: codici[i][coord[i]] for i, d in enumerate(ids)}
        rec["value"] = valore
        rec["status"] = stati.get(chiave)
        record.append(rec)
    return record


def chiave_tempo(t):
    """Ordina periodi come '2026-10', '2026M10', '2026-Q3', '2026Q3', '2025'."""
    m = re.match(r"^(\d{4})(?:[-M]?(\d{1,2})|-?Q(\d))?$", t)
    if not m:
        return (0, 0)
    anno = int(m.group(1))
    if m.group(2):
        return (anno, int(m.group(2)))
    if m.group(3):
        return (anno, int(m.group(3)) * 3)
    return (anno, 12)


def url_eurostat(ind, paesi):
    parametri = [("lang", "en")]
    for k, v in ind["filtri"].items():
        parametri.append((k, v))
    for p in paesi:
        parametri.append(("geo", p))
    if ind.get("da"):
        parametri.append(("sinceTimePeriod", ind["da"]))
    return EUROSTAT_API + ind["dataset"] + "?" + urllib.parse.urlencode(parametri)


def scarica_indicatore(ind):
    paesi = ind.get("paesi", PAESI)
    url = url_eurostat(ind, paesi)
    js = scarica_json(url)
    record = leggi_jsonstat(js)

    serie = {}
    for rec in record:
        geo = rec.get("geo")
        tempo = rec.get("time")
        if geo not in paesi or tempo is None:
            continue
        serie.setdefault(geo, []).append([tempo, rec["value"], rec["status"]])
    for geo in serie:
        serie[geo].sort(key=lambda x: chiave_tempo(x[0]))

    if not serie.get(paesi[0]):
        raise RuntimeError("la risposta non contiene dati per " + paesi[0] +
                           " (filtri o codici forse cambiati)")

    risultato = {
        "serie": serie,
        "api_url": url,
        "aggiornato_fonte": js.get("updated"),
    }

    if ind.get("spread"):
        s = ind["spread"]
        a = {t: v for t, v, _ in serie.get(s["a"], [])}
        b = {t: v for t, v, _ in serie.get(s["b"], [])}
        comuni = sorted(set(a) & set(b), key=chiave_tempo)
        risultato["spread"] = [[t, round((a[t] - b[t]) * 100)] for t in comuni]
    return risultato


# ---------------------------------------------------------------- Bologna

def catalogo_bologna():
    """Elenca i dataset del portale open data del Comune per alcune parole chiave.
    Serve a scegliere, con calma e a mano, quali collegare al sito."""
    parole = ["incidenti", "popolazione", "nati", "morti", "reati",
              "redditi", "rifiuti", "aria", "turismo", "elezioni", "PNRR"]
    trovati = {}
    for p in parole:
        q = urllib.parse.urlencode({
            "where": f'"{p}"',
            "limit": 20,
            "select": "dataset_id, metas.default.title, metas.default.modified",
        })
        try:
            js = scarica_json(BOLOGNA_CATALOGO + "?" + q, tentativi=2, attesa=5)
            trovati[p] = js.get("results", js)
        except Exception as e:
            trovati[p] = {"errore": str(e)}
    return trovati


# ---------------------------------------------------------------- main

def carica(percorso, predefinito):
    try:
        with open(percorso, encoding="utf-8") as f:
            return json.load(f)
    except (FileNotFoundError, json.JSONDecodeError):
        return predefinito


def main():
    adesso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    precedente = carica(FILE_DATI, {})
    vecchi = {i["id"]: i for i in precedente.get("indicatori", [])}

    usciti = []
    ok = 0
    for ind in INDICATORI:
        voce = {k: v for k, v in ind.items() if k not in ("filtri", "da")}
        voce["fonte"] = {
            "nome": "Eurostat (dati trasmessi dall'Istat per l'Italia)",
            "dataset": ind["dataset"],
            "filtri": ind["filtri"],
            "url": EUROSTAT_BROWSER.format(ind["dataset"]),
        }
        try:
            voce.update(scarica_indicatore(ind))
            voce["stato"] = "ok"
            voce["scaricato"] = adesso
            ok += 1
            print(f"OK      {ind['id']}")
        except Exception as e:
            vecchio = vecchi.get(ind["id"])
            if vecchio and vecchio.get("serie"):
                voce.update({k: vecchio[k] for k in
                             ("serie", "spread", "api_url", "aggiornato_fonte", "scaricato")
                             if k in vecchio})
                voce["stato"] = "non_aggiornato"
            else:
                voce["stato"] = "non_disponibile"
            voce["errore"] = str(e)[:300]
            print(f"ERRORE  {ind['id']}: {e}")
        usciti.append(voce)

    dati = {
        "generato": adesso,
        "indicatori": usciti,
        "manuale": carica(FILE_MANUALE, {}),
        "riepilogo": {"ok": ok, "totale": len(INDICATORI)},
    }
    os.makedirs(os.path.dirname(FILE_DATI), exist_ok=True)
    with open(FILE_DATI, "w", encoding="utf-8") as f:
        json.dump(dati, f, ensure_ascii=False, indent=1)

    with open(FILE_CATALOGO, "w", encoding="utf-8") as f:
        json.dump({"generato": adesso, "risultati": catalogo_bologna()},
                  f, ensure_ascii=False, indent=1)

    print(f"\nIndicatori aggiornati: {ok}/{len(INDICATORI)}")
    # Non si fa fallire il workflow per una singola fonte giù: il sito
    # mostra comunque gli ultimi dati buoni, segnati come non aggiornati.


if __name__ == "__main__":
    main()
