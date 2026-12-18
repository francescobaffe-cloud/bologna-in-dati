"""
BTP a 30 anni (18/12/2026): rendimento lordo del BTP benchmark a 30 anni, media mensile.
Fonte: Banca d'Italia, Base dati statistica (BDS), tavola BMK0100 «Titoli di Stato guida»,
servizio di esportazione A2A descritto nel manuale BDS (sezione 5.2), gratuito e pubblico.
Restituisce una voce nello stesso formato degli indicatori Eurostat, sezione «Conti pubblici e finanza».
"""
import csv
import io
import json
import urllib.request
import zipfile

URL = "https://a2a.bancaditalia.it/infostat/dataservices/export/EN/CSV/DATA/CUBE/BANKITALIA/DIFF/BMK0100"
SERIE = "MFN_BMK.M.020.922.0.EUR.230"   # Gross yield of benchmark 30-year BTP
PAGINA = "https://infostat.bancaditalia.it/inquiry/home?spyglass/taxo:CUBESET=&ep:LC=IT&COMM=BANKITALIA&ENV=LIVE&CTX=DIFF&view:CUBEIDS=BMK0100"
UA = {"User-Agent": "Mozilla/5.0 (compatible; BolognaItaliaUE-dati/1.0; +https://francescobaffe-cloud.github.io/bologna-in-dati/)"}


def leggi_zip(dati, serie=SERIE):
    """Dallo zip della BDS alla serie [[AAAA-MM, valore, None], ...] in ordine di tempo."""
    with zipfile.ZipFile(io.BytesIO(dati)) as z:
        nome = [n for n in z.namelist() if n.lower().endswith(".csv") and not any(k in n.upper() for k in ("LEGEND", "STRUCTURE", "DOMAIN"))][0]
        testo = z.read(nome).decode("utf-8-sig")
    righe = list(csv.reader(io.StringIO(testo), delimiter=";"))
    col = righe[0].index(serie)
    out = []
    for r in righe[1:]:
        if len(r) > col and r[0] and r[col].strip():
            out.append([r[0][:7].replace("/", "-"), round(float(r[col].replace(",", ".")), 2), None])
    return sorted(out)


def voce(adesso):
    req = urllib.request.Request(URL, headers=UA)
    with urllib.request.urlopen(req, timeout=90) as r:
        serie = leggi_zip(r.read())
    return {"id": "btp30", "sezione": "Conti pubblici e finanza", "titolo": "Rendimento del BTP a 30 anni", "unita": "%", "decimali": 2,
            "frase": "interesse annuo lordo che lo Stato paga a chi gli presta soldi per 30 anni (BTP di riferimento, media del mese)",
            "come_leggerlo": "Più è alto, più costa allo Stato finanziarsi a lungo. Di solito è più alto del rendimento a 10 anni, perché chi presta per più tempo chiede di più. È un dato lordo, prima delle tasse (12,5% sui titoli di Stato).",
            "nota_esperto": "Banca d'Italia, BDS, tavola BMK0100 «Titoli di Stato guida», serie " + SERIE + " (rendimento lordo del BTP benchmark a 30 anni, media mensile). Il dato a 10 anni del sito viene invece da Eurostat (criterio di convergenza), con un metodo diverso: i due numeri non vanno confrontati tra loro alla seconda cifra.",
            "chi_decide": {"chi": "Mercati", "testo": "Lo fissano le aste del Tesoro e gli scambi sul mercato, guardando ai conti pubblici, all'inflazione e ai tassi della BCE."},
            "paesi": ["IT"], "serie": {"IT": serie}, "dataset": "BMK0100", "dataset_usato": "BMK0100",
            "fonte": {"nome": "Banca d'Italia, Base dati statistica", "dataset": "BMK0100", "url": PAGINA},
            "scaricato": adesso, "stato": "ok" if serie else "non_disponibile"}


def aggiorna(adesso, percorso_log=None):
    """Restituisce (voci, riga di log). In caso di errore nessuna voce: la pagina resta com'è."""
    try:
        v = voce(adesso)
        riga = f"btp30: {v['stato']}, {len(v['serie']['IT'])} mesi, ultimo {v['serie']['IT'][-1] if v['serie']['IT'] else '-'}"
        voci = [v] if v["stato"] == "ok" else []
    except Exception as e:
        riga, voci = f"btp30: {type(e).__name__} {str(e)[:200]}", []
    if percorso_log:
        with open(percorso_log, "w", encoding="utf-8") as f:
            json.dump({"stato": "ok" if voci else "errore", "registro": [riga], "aggiornato": adesso}, f, ensure_ascii=False)
    return voci, riga
