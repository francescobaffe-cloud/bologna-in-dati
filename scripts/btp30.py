"""
BTP a 30 anni (prova, 18/12/2026).

La Banca d'Italia pubblica i rendimenti dei «titoli di Stato guida» a 3, 10 e 30 anni (tavole BDS BMK0100 mensile,
BMK0200 giornaliera), ma non documenta un servizio per scaricarli in automatico. Questo script, al primo giro,
CERCA una fonte ufficiale leggibile e lo scrive nel registro di Actions:
1. Banca centrale europea (data-api.ecb.europa.eu): serie mensili del dataset FM per l'Italia, cercando nel titolo
   «30 anni» (30-year / 30Y);
2. Banca d'Italia (infostat): prova gli indirizzi di download della tavola BMK0100.
Se trova una serie, la salva in data/btp30.json (periodo, valore). Se non trova nulla lo dice: il sito resta com'è.
"""
import csv
import io
import json
import re
import urllib.request

UA = {"User-Agent": "Mozilla/5.0 (compatible; BolognaItaliaUE-dati/1.0; +https://francescobaffe-cloud.github.io/bologna-in-dati/)"}


def _get(url, timeout=40):
    req = urllib.request.Request(url, headers=dict(UA, Accept="text/csv, application/json, */*"))
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read(20_000_000).decode("utf-8", "replace")


def da_bce(log):
    """Tutte le serie mensili FM dell'Italia; tiene quelle a 30 anni."""
    testo = None
    for chiave in ("M.IT.....", "M.IT......", "M.IT...."):      # il numero di dimensioni del dataset FM non è documentato qui
        url = f"https://data-api.ecb.europa.eu/service/data/FM/{chiave}?format=csvdata&startPeriod=2000-01"
        try:
            testo = _get(url)
            log.append(f"BCE FM {chiave}: risponde")
            break
        except Exception as e:
            log.append(f"BCE FM {chiave}: {type(e).__name__} {str(e)[:120]}")
    if not testo:
        return None
    righe = list(csv.DictReader(io.StringIO(testo)))
    chiavi = {}
    for r in righe:
        k = r.get("KEY") or r.get("SERIES_KEY") or ""
        tit = (r.get("TITLE") or "") + " " + (r.get("TITLE_COMPL") or "")
        chiavi.setdefault(k, tit)
    log.append(f"BCE FM Italia: {len(chiavi)} serie mensili")
    for k, t in list(chiavi.items())[:60]:
        log.append(f"    {k} · {t[:150]}")
    trenta = [k for k, t in chiavi.items() if re.search(r"30[- ]?(year|y\b|anni)|30Y", t + " " + k, re.I)]
    if not trenta:
        return None
    k = trenta[0]
    serie = [[r["TIME_PERIOD"], round(float(r["OBS_VALUE"]), 3)] for r in righe
             if (r.get("KEY") or r.get("SERIES_KEY")) == k and r.get("OBS_VALUE") not in (None, "")]
    return {"fonte": "Banca centrale europea, " + k, "titolo": chiavi[k], "serie": sorted(serie)}


def da_bancaditalia(log):
    prove = ["https://infostat.bancaditalia.it/inquiry/api/data/BMK0100?format=csv",
             "https://infostat.bancaditalia.it/inquiry/rest/BMK0100/csv",
             "https://infostat.bancaditalia.it/GIAVAInquiry-public/publish/BMK0100?format=csv"]
    for u in prove:
        try:
            t = _get(u)
            log.append(f"Banca d'Italia {u}: risponde, {len(t)} caratteri, inizio: {t[:200]!r}")
        except Exception as e:
            log.append(f"Banca d'Italia {u}: {type(e).__name__} {str(e)[:100]}")
    return None


def aggiorna(percorso):
    log = []
    r = da_bce(log) or da_bancaditalia(log)
    for riga in log:
        print("        " + riga)
    if r and r["serie"]:
        with open(percorso, "w", encoding="utf-8") as f:
            json.dump(r, f, ensure_ascii=False, indent=1)
        print(f"BTP 30 anni: ok, {len(r['serie'])} mesi, ultimo {r['serie'][-1]} ({r['fonte']})")
    else:
        print("BTP 30 anni: nessuna fonte ufficiale leggibile trovata (vedi righe sopra)")
        # in prova: si salva il registro, così si può leggere anche senza aprire Actions
        with open(percorso, "w", encoding="utf-8") as f:
            json.dump({"stato": "nessuna_fonte", "registro": log}, f, ensure_ascii=False, indent=1)
