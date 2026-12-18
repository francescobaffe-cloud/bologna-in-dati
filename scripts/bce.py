"""
Tassi e BCE (18/12/2026): dati della Banca centrale europea (data-api.ecb.europa.eu, gratuiti e pubblici).
- tasso sui depositi presso la BCE (DFR): è il tasso guida di oggi, uguale per tutta l'area euro;
- tasso medio sui nuovi mutui per la casa, Italia e area euro (statistiche MIR delle banche).
Restituisce voci nello stesso formato degli indicatori Eurostat, con sezione «Tassi e BCE».
"""
import csv
import io
import urllib.request

API = "https://data-api.ecb.europa.eu/service/data/"
UA = {"User-Agent": "Mozilla/5.0 (compatible; BolognaItaliaUE-dati/1.0; +https://francescobaffe-cloud.github.io/bologna-in-dati/)",
      "Accept": "text/csv"}


def _serie(chiave, da="2000-01"):
    req = urllib.request.Request(API + chiave + "?format=csvdata&startPeriod=" + da, headers=UA)
    with urllib.request.urlopen(req, timeout=40) as r:
        righe = list(csv.DictReader(io.StringIO(r.read().decode("utf-8", "replace"))))
    out = {}
    for x in righe:
        if x.get("OBS_VALUE") not in (None, ""):
            out[x["TIME_PERIOD"][:7]] = round(float(x["OBS_VALUE"]), 3)   # giornaliera → ultimo valore del mese
    return [[p, v, None] for p, v in sorted(out.items())]


def _voce(ident, titolo, chiavi, unita, frase, leggere, esperto, chi, adesso):
    serie = {g: _serie(k) for g, k in chiavi.items()}
    url = "https://data.ecb.europa.eu/data/datasets/" + list(chiavi.values())[0].split("/")[0]
    return {"id": ident, "sezione": "Tassi e BCE", "titolo": titolo, "unita": unita, "decimali": 2, "frase": frase,
            "come_leggerlo": leggere, "nota_esperto": esperto, "chi_decide": chi, "paesi": list(chiavi.keys()),
            "serie": serie, "dataset": " / ".join(chiavi.values()), "dataset_usato": " / ".join(chiavi.values()),
            "fonte": {"nome": "Banca centrale europea", "dataset": " / ".join(chiavi.values()), "url": url},
            "scaricato": adesso, "stato": "ok" if all(serie.values()) else "non_disponibile"}


def indicatori(adesso):
    voci, log = [], []
    prove = [
        ("tasso_bce", "Tasso BCE sui depositi", {"IT": "FM/B.U2.EUR.4F.KR.DFR.LEV"}, "%",
         "tasso che la BCE paga alle banche sui depositi: è il tasso guida dell'area euro (ultimo valore del mese)",
         "È uguale per Italia, Germania e tutti i paesi dell'euro. Quando la BCE lo alza, salgono i tassi di mutui e prestiti; quando lo abbassa, scendono, ma con qualche mese di ritardo.",
         "Deposit facility rate (DFR), serie FM della BCE. Dal 2024 è il tasso che orienta la politica monetaria.",
         {"chi": "BCE", "testo": "Lo decide il Consiglio direttivo della BCE (i governatori delle banche centrali dell'euro più il comitato esecutivo), circa ogni sei settimane. Il Governo non può cambiarlo."}),
        ("tasso_mutui", "Tasso medio sui nuovi mutui per la casa", {"IT": "MIR/M.IT.B.A2C.A.R.A.2250.EUR.N", "EU27_2020": "MIR/M.U2.B.A2C.A.R.A.2250.EUR.N"}, "%",
         "tasso d'interesse medio dei nuovi mutui per comprare casa (Italia e area euro)",
         "È la media dei mutui firmati nel mese, a tasso fisso e variabile insieme. Il confronto qui è con l'area euro (20 paesi), non con l'UE a 27.",
         "Statistiche MIR della BCE: prestiti alle famiglie per acquisto di abitazioni, nuove operazioni, tasso annuo concordato (AAR).",
         {"chi": "Banche", "testo": "Lo fissano le banche, partendo dai tassi della BCE e da quanto rischioso giudicano il prestito. Lo Stato può dare garanzie (Fondo prima casa)."}),
    ]
    for ident, tit, chiavi, unita, frase, leggere, esperto, chi in prove:
        try:
            v = _voce(ident, tit, chiavi, unita, frase, leggere, esperto, chi, adesso)
            voci.append(v)
            log.append(f"{ident}: {v['stato']}, ultimo " + ", ".join(f"{g} {s[-1][:2] if s else '-'}" for g, s in v["serie"].items()))
        except Exception as e:
            log.append(f"{ident}: {type(e).__name__} {str(e)[:120]}")
    return voci, log
