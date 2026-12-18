"""
Radar delle testate: titoli di giornale che parlano di cose che il sito misura.

Ogni notte:
1. legge i feed RSS delle testate scelte (solo titolo, link e data: mai il testo degli articoli);
2. tiene i titoli che parlano di un tema che il sito misura (parole chiave);
   in più tiene i titoli della cronaca di Bologna che nominano un «tema caldo» della città
   (tram, traffico, cantieri, bus, ...: elenco CITTA), per la fermata Bologna della pagina Stampa;
   e i titoli non su Bologna che nominano un «tema caldo» nazionale o europeo (armi, energia, UE, ...:
   elenco NAZIONALI), per le fermate Italia ed Europa e Mondo;
3. se il titolo contiene UN numero su un indicatore che abbiamo, lo mette accanto al dato
   ufficiale e dice se coincide, se coincide con un dato precedente o se è diverso.
   NON dà verdetti: un numero diverso può riferirsi a un'altra misura, a un altro periodo,
   a un altro territorio o a una previsione. È una segnalazione «da controllare».
4. conserva i titoli degli ultimi 14 giorni in data/radar.json.
"""

import html
import json
import re
import unicodedata
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime

GIORNI = 14
MAX_TITOLI = 600

# Per ogni testata più indirizzi: si usano tutti quelli che rispondono (sezioni diverse),
# e se nessuno risponde si cerca il feed nella home page.
TESTATE = {
    "ANSA": {"home": "https://www.ansa.it/", "feed": [
        "https://www.ansa.it/sito/ansait_rss.xml",
        "https://www.ansa.it/sito/notizie/economia/economia_rss.xml",
        "https://www.ansa.it/sito/notizie/politica/politica_rss.xml",
        "https://www.ansa.it/emiliaromagna/notizie/emiliaromagna_rss.xml"]},
    "Corriere della Sera": {"home": "https://www.corriere.it/", "feed": [
        "https://xml2.corriereobjects.it/rss/homepage.xml",
        "https://xml2.corriereobjects.it/rss/economia.xml",
        "https://xml2.corriereobjects.it/rss/politica.xml"]},
    "la Repubblica": {"home": "https://www.repubblica.it/", "feed": [
        "https://www.repubblica.it/rss/homepage/rss2.0.xml",
        "https://www.repubblica.it/rss/economia/rss2.0.xml",
        "https://www.repubblica.it/rss/politica/rss2.0.xml",
        "https://bologna.repubblica.it/rss/rss2.0.xml"]},
    "Il Sole 24 Ore": {"home": "https://www.ilsole24ore.com/", "feed": [
        "https://www.ilsole24ore.com/rss/italia.xml",
        "https://www.ilsole24ore.com/rss/economia.xml",
        "https://www.ilsole24ore.com/rss/finanza.xml"]},
    "La Stampa": {"home": "https://www.lastampa.it/", "feed": [
        "https://www.lastampa.it/rss/copertina.xml",
        "https://www.lastampa.it/rss/economia.xml",
        "https://www.lastampa.it/rss/politica.xml"]},
    "Il Messaggero": {"home": "https://www.ilmessaggero.it/", "feed": [
        "https://www.ilmessaggero.it/rss/home.xml",
        "https://www.ilmessaggero.it/rss/economia.xml",
        "https://www.ilmessaggero.it/rss/politica.xml"]},
    "Il Fatto Quotidiano": {"home": "https://www.ilfattoquotidiano.it/", "feed": [
        "https://www.ilfattoquotidiano.it/feed/",
        "https://www.ilfattoquotidiano.it/economia-lobby/feed/",
        "https://www.ilfattoquotidiano.it/politica-palazzo/feed/"]},
    "il Resto del Carlino": {"home": "https://www.ilrestodelcarlino.it/", "feed": [
        "https://www.ilrestodelcarlino.it/rss",
        "https://www.ilrestodelcarlino.it/bologna/rss",
        "https://www.ilrestodelcarlino.it/rss/bologna"]},
}

# Temi: chiave -> (nome per il sito, espressione da cercare nel titolo, indicatore del sito o None, pagina)
# L'ordine conta: i temi più specifici prima (es. disoccupazione giovanile prima di disoccupazione).
TEMI = [
    ("disoccupazione_giovani", "Disoccupazione giovanile", r"disoccupazione giovanil|giovani senza lavoro|disoccupati under", "disoccupazione_giovani", "italia.html#lavoro"),
    ("disoccupazione", "Disoccupazione", r"disoccupa|senza lavoro", "disoccupazione", "italia.html#lavoro"),
    ("occupazione", "Occupazione", r"tasso di occupazione|\boccupati\b|\boccupazione\b", "occupazione", "italia.html#lavoro"),
    ("inflazione_energia", "Prezzi dell'energia", r"bollett|prezzo (della |dell )?luce|prezzi (della |dell )?energia|prezzo del gas|caro energia", "inflazione_energia", "italia.html#redditi-e-bollette"),
    ("inflazione", "Inflazione e prezzi", r"inflazion|carovita|caro vita|prezzi al consumo|\bistat\b.{0,40}prezzi", "inflazione", "italia.html#prezzi"),
    ("pil", "Crescita (PIL)", r"\bpil\b|prodotto interno lordo|recession|crescita economica|crescita dell economia", "pil_anno", "italia.html#crescita"),
    ("spread", "Spread e BTP", r"\bspread\b|\bbtp\b", "spread", "italia.html#conti-pubblici-e-finanza"),
    ("debito", "Debito pubblico", r"debito pubblico", "debito", "italia.html#conti-pubblici-e-finanza"),
    ("deficit", "Deficit", r"\bdeficit\b|rapporto deficit", "deficit", "italia.html#conti-pubblici-e-finanza"),
    ("poverta", "Povertà", r"povert|poveri\b", "poverta", "italia.html#societa"),
    ("natalita", "Nascite", r"natalit|nascite|\bculle\b|denatalit|nati nel", "natalita", "italia.html#societa"),
    ("stipendi", "Stipendi", r"stipend|salari|busta paga|retribuzion|potere d acquisto", "stipendio_netto", "italia.html#redditi-e-bollette"),
    ("affitti", "Affitti", r"affitt|canon[ei] di locazione|caro casa|emergenza abitativa", "affitti", "italia.html#casa"),
    ("case", "Prezzi delle case", r"prezzi delle case|mercato immobiliare|compravendit|mutu[io]", "prezzi_case", "italia.html#casa"),
    ("sicurezza", "Sicurezza e reati", r"criminalit|\breati\b|delitti|denunce|sicurezza urbana|sicurezza in citta|citta sicur|femminicidi\b|omicidi\b.{0,30}(anno|calo|aumento|dati)|furti in (aumento|calo)|rapine in (aumento|calo)", None, "italia.html#sicurezza"),
    ("comunali_bo", "Comunali di Bologna 2027", r"lepore|gualmini|favia|\bzanni\b|ugolini|comunali.{0,30}bologna|bologna.{0,30}comunali|palazzo d accursio", None, "elezioni.html"),
]
TEMA_BOLOGNA = re.compile(r"\bbologna\b|\bbolognes")
# Pagina Stampa, fermata Bologna: «temi caldi» della città. Un titolo di Bologna (cronaca locale) entra anche se non
# tocca un tema dei dati, ma SOLO se nel titolo compare una di queste parole (scelta di Francesco, 16/12/2026).
CITTA = [
    ("tram", r"\btram\b|tranvi"), ("traffico", r"traffic|ingorg|tangenziale|citta 30|autovelox"),
    ("cantieri", r"cantier|lavori in corso|deviazion"), ("bus", r"\bbus\b|autobus|\btper\b|filobus|navett"),
    ("parcheggi", r"parchegg|strisce blu"), ("bici", r"\bbici|ciclabil|monopattin|pedon"),
    ("treni", r"stazione|\btren[io]\b|passante|aeroporto|people mover"),
    ("sicurezza", r"sicurezza|criminalit|rapin|\bfurt[oi]\b|spaccio|aggre|accoltell"),
    ("casa", r"affitt|case popolari|\bcasa\b|alloggi|studentat|sfratt"), ("rifiuti", r"rifiut|raccolta differenziata|\bhera\b|degrado"),
    ("aria", r"smog|\baria\b|pm10|alluvion|maltempo|allerta"), ("scuole", r"scuol|\bnid[io]\b|asil|refezione")]
CRONACA_BOLOGNA = re.compile(r"/bologna/|bologna\.repubblica\.it|corrieredibologna")
# Pagina Stampa, fermate Italia ed Europa e Mondo: «temi caldi» nazionali ed europei. Un titolo che non è su Bologna
# entra anche se non tocca un tema dei dati, ma SOLO se nel titolo compare una di queste parole (stesse parole di IE_CALDI in app.js).
NAZIONALI = [
    ("armi", r"\barm[ie]\b|riarm|difesa|militar|missil|\bnato\b|esercit|\bdron"),
    ("energia", r"energi|bollett|\bgas\b|elettric|petroli|carburant|benzin|nucleare|rinnovabil"),
    ("ue", r"\bue\b|\bu e\b|commissione (europea|ue)|parlamento europeo|eurocamera|bruxelles|strasburgo|von der leyen|consiglio europeo|eurodeputat"),
    ("manovra", r"manovra|legge di bilancio|\btass[ae]\b|fisco|fiscal|irpef|\biva\b|cuneo|condono"),
    ("prezzi", r"prezz|inflazion|carrello|rincar|carovita"),
    ("lavoro", r"salari|stipend|lavorator|occupazion|disoccup|sciopero|contratt"),
    ("pensioni", r"pension"), ("sanita", r"sanit|ospedal|\bmedic|liste d attesa|pronto soccorso"),
    ("migranti", r"migrant|sbarc|immigra|rimpatr|\bcpr\b|richiedent"),
    ("bce", r"\bbce\b|tass[io] d interesse|\btass[io]\b|lagarde|mutu"),
    ("elezioni_gov", r"elezioni politiche|politiche 2027|legge elettorale|premierato|campo largo|sondagg|elezioni 2027|voto 2027")]


def temi_nazionali(titolo):
    n = " " + norm(titolo) + " "
    return [k for k, rx in NAZIONALI if re.search(rx, n)]


def temi_citta(titolo):
    n = " " + norm(titolo) + " "
    return [k for k, rx in CITTA if re.search(rx, n)]
# Se il titolo è su questi, il numero non è confrontabile con il dato nazionale
ALTRO_TERRITORIO = re.compile(r"\b(bologna|emilia|romagna|lombardia|milano|roma\b|lazio|veneto|piemonte|toscana|campania|sicilia|puglia|"
                              r"sud\b|mezzogiorno|nord\b|regione|regioni|provinc|comune)\b")
ALTRO_PAESE = re.compile(r"\b(usa|stati uniti|america|germania|francia|spagna|regno unito|gran bretagna|cina|giappone|turchia|argentina|russia|"
                         r"svizzera|grecia|portogallo|olanda|fed)\b")
EUROPA = re.compile(r"eurozona|area euro|zona euro|\bue\b|\beuropa\b|europea|eurostat|ue27|\bocse\b")
PREVISIONE = re.compile(r"prevision|stim[ae]\b|potrebbe|potrebbero|nel 202[7-9]|nel 203|entro il|prevede|attes[oa]\b|rischi[ao]\b|verso\b|obiettivo|target")

MESI = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"]
PERC = re.compile(r"(?<![\d,.])([+-]?\d{1,3}(?:[.,]\d{1,2})?)\s?(?:%|per ?cento)")
PUNTI = re.compile(r"(?<![\d,.])(\d{2,3})\s?punti(?! percentual)")

NOTA_MISURA = {
    "inflazione": "il sito usa l'indice armonizzato europeo (IPCA, Eurostat); molti titoli citano l'indice nazionale Istat (NIC), che può differire di qualche decimale",
    "inflazione_energia": "il sito usa la variazione annua dei prezzi dell'energia nell'indice armonizzato; i titoli parlano spesso di bollette o tariffe, che sono un'altra misura",
    "pil_anno": "il sito usa la variazione sullo stesso trimestre dell'anno prima; i titoli citano spesso la variazione sul trimestre precedente o le previsioni annuali",
    "spread": "il sito usa la media mensile; i titoli citano di solito il valore di un singolo giorno",
    "disoccupazione": "il sito usa il dato mensile destagionalizzato Eurostat (15-74 anni)",
    "disoccupazione_giovani": "il sito usa il dato Eurostat per i giovani sotto i 25 anni; alcuni titoli usano 15-24 o 15-29 anni",
    "occupazione": "il sito usa il tasso di occupazione 20-64 anni (Eurostat); Istat pubblica anche quello 15-64",
    "debito": "il sito usa il dato annuale definitivo; i titoli possono citare stime o dati trimestrali",
    "deficit": "il sito usa il dato annuale; i titoli possono citare obiettivi o previsioni del governo",
    "poverta": "il sito usa il rischio di povertà o esclusione sociale (Eurostat), diverso dalla povertà assoluta Istat",
    "affitti": "il sito usa la variazione annua dell'indice degli affitti pagati, non i prezzi dei nuovi contratti",
    "prezzi_case": "il sito usa la variazione annua dell'indice dei prezzi delle abitazioni",
}


def norm(s):
    s = unicodedata.normalize("NFKD", s.lower())
    s = "".join(c for c in s if not unicodedata.combining(c))
    return re.sub(r"[^a-z0-9%.,+\- ]+", " ", s)


def scarica(url, timeout=20):
    req = urllib.request.Request(url, headers={
        "User-Agent": "Mozilla/5.0 (compatible; BolognaItaliaUE-dati/1.0; +https://francescobaffe-cloud.github.io/bologna-in-dati/)",
        "Accept": "application/rss+xml, application/atom+xml, application/xml, text/xml, text/html;q=0.8"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read(3_000_000)


def _testo(el):
    if el is None:
        return ""
    t = "".join(el.itertext()) if len(el) else (el.text or "")
    t = re.sub(r"<[^>]+>", " ", html.unescape(t))
    return re.sub(r"\s+", " ", t).strip()


def _data(s):
    s = (s or "").strip()
    if not s:
        return None
    try:
        d = parsedate_to_datetime(s)
    except Exception:
        try:
            d = datetime.fromisoformat(s.replace("Z", "+00:00"))
        except Exception:
            return None
    if d.tzinfo is None:
        d = d.replace(tzinfo=timezone.utc)
    return d.astimezone(timezone.utc)


def leggi_feed(contenuto):
    """Restituisce [(titolo, link, data, sommario)] da un feed RSS 2.0, RSS 1.0 o Atom.
    Il sommario serve solo a cercare un numero: sul sito non viene ripubblicato."""
    radice = ET.fromstring(contenuto)
    out = []
    for el in radice.iter():
        tag = el.tag.split("}")[-1]
        if tag not in ("item", "entry"):
            continue
        titolo, link, data, somm = "", "", None, ""
        for f in el:
            t = f.tag.split("}")[-1]
            if t == "title":
                titolo = _testo(f)
            elif t in ("description", "summary") and not somm:
                somm = _testo(f)[:600]
            elif t == "link":
                link = (f.get("href") or f.text or "").strip() or link
            elif t in ("pubDate", "date", "published", "updated") and data is None:
                data = _data(f.text)
            elif t == "guid" and not link and (f.text or "").startswith("http"):
                link = f.text.strip()
        if titolo and link.startswith("http"):
            out.append((titolo, link, data, somm))
    return out


def scopri_feed(home):
    """Cerca nella home page i link ai feed (<link rel="alternate" type="application/rss+xml">)."""
    pagina = scarica(home).decode("utf-8", "replace")
    trovati = re.findall(r'<link[^>]+type="application/(?:rss|atom)\+xml"[^>]*>', pagina, re.I)
    urls = []
    for t in trovati:
        m = re.search(r'href="([^"]+)"', t)
        if m:
            u = html.unescape(m.group(1))
            urls.append(u if u.startswith("http") else home.rstrip("/") + "/" + u.lstrip("/"))
    return urls[:4]


def raccogli(testate=TESTATE, scarica_fn=None):
    """Legge tutti i feed. Restituisce (titoli, stato_per_testata)."""
    scarica_fn = scarica_fn or scarica
    titoli, stato = [], {}
    for nome, conf in testate.items():
        usati, errori, n = [], [], 0

        def prova(url):
            nonlocal n
            try:
                voci = leggi_feed(scarica_fn(url))
            except Exception as e:
                errori.append(f"{url}: {type(e).__name__} {str(e)[:80]}")
                return False
            if not voci:
                errori.append(f"{url}: nessun titolo")
                return False
            usati.append(url)
            n += len(voci)
            for t, l, d, sm in voci:
                titoli.append({"testata": nome, "titolo": t, "link": l, "data": d.isoformat() if d else None, "sommario": sm})
            return True

        for url in conf["feed"]:
            prova(url)
        if not usati and conf.get("home"):
            try:
                for url in scopri_feed(conf["home"]) if scarica_fn is scarica else []:
                    prova(url)
            except Exception as e:
                errori.append(f"ricerca nella home: {type(e).__name__} {str(e)[:80]}")
        stato[nome] = {"stato": "ok" if usati else "errore", "feed": usati, "titoli": n, "errori": errori[:6]}
    return titoli, stato


def _ultimi(serie, n=24):
    return [x for x in (serie or []) if x[1] is not None][-n:]


def valori_ufficiali(dati):
    """Per ogni indicatore confrontabile: ultimi valori Italia (con periodo), ultimo valore UE, unità."""
    out = {}
    for i in dati.get("indicatori", []):
        s = i.get("serie") or {}
        if not s.get("IT"):
            continue
        out[i["id"]] = {"it": _ultimi(s.get("IT")), "ue": _ultimi(s.get("EU27_2020"), 1), "unita": i.get("unita", ""),
                        "titolo": i.get("titolo", i["id"]), "fonte": i.get("dataset_usato") or i.get("dataset", "")}
    b = next((i for i in dati.get("indicatori", []) if i["id"] == "btp10"), None)
    if b and b.get("serie", {}).get("IT") and b["serie"].get("DE"):
        de = {p: v for p, v, *_ in b["serie"]["DE"] if v is not None}
        sp = [[p, round((v - de[p]) * 100)] for p, v, *_ in b["serie"]["IT"] if v is not None and p in de]
        out["spread"] = {"it": sp[-24:], "ue": [], "unita": "punti base", "titolo": "Spread BTP-Bund (media mensile)", "fonte": "irt_lt_mcby_m"}
    return out


def _num(s):
    return float(s.replace(",", "."))


def _numeri(testo_n, indicatore, unita, rx_tema=None):
    rx = PUNTI if indicatore == "spread" else PERC if "%" in unita else None
    if rx is None:
        return []
    if rx_tema is None:
        return rx.findall(testo_n)
    # nel sommario: solo i numeri vicini alla parola chiave del tema
    # nel sommario: per ogni parola chiave del tema, il primo numero subito dopo (entro 60 caratteri)
    out = []
    for m in re.finditer(rx_tema, testo_n):
        dopo = rx.search(testo_n[m.end(): m.end() + 60])
        if dopo:
            out.append(dopo.group(1))
    return list(dict.fromkeys(out))


def confronta(titolo_n, indicatore, uff, sommario_n="", rx_tema=None):
    """Confronto di UN numero (del titolo o, se manca, del sommario) con il dato ufficiale. Nessun verdetto."""
    if indicatore not in uff:
        return None
    v = uff[indicatore]
    tolleranza = 0.5 if indicatore == "spread" else 0.05
    nums, dove = _numeri(titolo_n, indicatore, v["unita"]), "titolo"
    if not nums and sommario_n and rx_tema:
        nums, dove = _numeri(sommario_n, indicatore, v["unita"], rx_tema), "sommario"
        titolo_n = titolo_n + " " + sommario_n
    if not nums and indicatore != "spread" and "%" not in v["unita"]:
        return None
    if len(nums) != 1:
        return None   # nessun numero, o più numeri: non si sa quale confrontare
    x = _num(nums[0])
    base = {"valore_titolo": x, "dove": dove, "indicatore": indicatore, "nome": v["titolo"], "unita": v["unita"],
            "ultimo": v["it"][-1][1], "periodo": v["it"][-1][0], "nota": NOTA_MISURA.get(indicatore, "")}
    if PREVISIONE.search(titolo_n):
        return dict(base, esito="non_confrontabile", motivo="sembra una previsione o un obiettivo, non un dato già misurato")
    if ALTRO_PAESE.search(titolo_n) and not EUROPA.search(titolo_n):
        return dict(base, esito="non_confrontabile", motivo="sembra riferito a un altro paese")
    if ALTRO_TERRITORIO.search(titolo_n):
        return dict(base, esito="non_confrontabile", motivo="sembra riferito a un territorio diverso dall'Italia intera")
    if EUROPA.search(titolo_n) and v["ue"]:
        u = v["ue"][-1]
        if abs(abs(x) - abs(u[1])) <= tolleranza:
            return dict(base, esito="coincide_ue", ultimo_ue=u[1], periodo_ue=u[0])
    # se il titolo cita un mese («a ottobre»), si confronta con il dato di quel mese
    m = re.search(r"\b(" + "|".join(MESI) + r")\b", titolo_n)
    if m and indicatore != "spread":
        mm = f"-{MESI.index(m.group(1)) + 1:02d}"
        del_mese = [x for x in v["it"] if x[0].endswith(mm)]
        if del_mese:
            p, val = del_mese[-1][0], del_mese[-1][1]
            if abs(abs(x) - abs(val)) <= tolleranza:
                return dict(base, esito="coincide" if p == v["it"][-1][0] else "dato_precedente", periodo_trovato=p)
            return dict(base, esito="diverso", periodo=p, ultimo=val)
    if abs(abs(x) - abs(v["it"][-1][1])) <= tolleranza:
        return dict(base, esito="coincide")
    for p, val, *_ in reversed(v["it"][:-1]):
        if abs(abs(x) - abs(val)) <= tolleranza:
            return dict(base, esito="dato_precedente", periodo_trovato=p)
    return dict(base, esito="diverso")


VIRGOLETTE = re.compile(r"[«“\"].{6,}[»”\"]")
NON_PERSONE = {"istat", "eurostat", "bce", "fed", "ue", "usa", "ocse", "fmi", "inps", "sciopero", "sanita", "manovra", "bologna",
               "roma", "milano", "italia", "europa", "governo", "borse", "borsa", "meteo", "calcio", "video", "foto", "diretta", "live"}


def chi_parla(titolo):
    m = re.match(r"^\s*([A-ZÀ-Ý][\w'’.\-]+(?: [A-ZÀ-Ý][\w'’.\-]+)?)(?:\s+[a-zà-ý][^:«“]{0,30})?\s*(?:,[^:]{0,30})?:\s", titolo)
    if m and norm(m.group(1)).split()[0] not in NON_PERSONE:
        return m.group(1).strip()
    m = re.search(r"([A-ZÀ-Ý][\w'’\-]+(?: [A-ZÀ-Ý][\w'’\-]+)?)\s*:\s*[«“\"]", titolo)
    return m.group(1) if m else None


def classifica(titolo, uff, sommario=""):
    n = " " + norm(titolo) + " "
    ns = " " + norm(sommario) + " " if sommario else ""
    temi = [k for k, _, rx, _, _ in TEMI if re.search(rx, n)]
    # il tema specifico assorbe quello generico
    if "disoccupazione_giovani" in temi and "disoccupazione" in temi:
        temi.remove("disoccupazione")
    if "inflazione_energia" in temi and "inflazione" in temi and not re.search(r"inflazion", n):
        temi.remove("inflazione")
    bologna = bool(TEMA_BOLOGNA.search(n))
    confronto = None
    ind = [(t, dict((k, i) for k, _, _, i, _ in TEMI)[t]) for t in temi]
    ind = [(t, i) for t, i in ind if i]
    if len(ind) == 1:
        rx = dict((k, r) for k, _, r, _, _ in TEMI)[ind[0][0]]
        confronto = confronta(n, ind[0][1], uff, ns, rx)
    extra = {"altro_paese": bool(ALTRO_PAESE.search(n)) and not EUROPA.search(n),
             "chi": chi_parla(titolo)}
    extra["dichiarazione"] = bool(extra["chi"]) or bool(VIRGOLETTE.search(titolo))
    return temi, bologna, confronto, extra


def _passo(p):
    return 12 if re.match(r"^\d{4}-\d{2}$", p) else 4 if "-Q" in p else 2 if "-S" in p else 1


def _fatto(dati, ident, nome, d=1, unita=None):
    i = next((x for x in dati.get("indicatori", []) if x["id"] == ident), None)
    s = [x for x in ((i or {}).get("serie") or {}).get("IT", []) if x[1] is not None]
    if not s:
        return None
    p, v = s[-1][0], s[-1][1]
    k = _passo(p)
    prima = s[-1 - k] if len(s) > k else None
    ue = [x for x in ((i or {}).get("serie") or {}).get("EU27_2020", []) if x[1] is not None]
    ue = ue[-1] if ue and ue[-1][0] == p else None
    return {"nome": nome, "valore": round(v, d + 2), "periodo": p, "unita": unita or i.get("unita", ""), "decimali": d,
            "prima": round(prima[1], d + 2) if prima else None, "periodo_prima": prima[0] if prima else None,
            "ue": round(ue[1], d + 2) if ue else None, "fonte": "Eurostat, " + (i.get("dataset_usato") or i.get("dataset", ""))}


CONTESTO = {
    "inflazione": [("inflazione", "Inflazione (variazione annua dei prezzi)", 1), ("inflazione_fondo", "Inflazione di fondo (senza energia e alimentari)", 1)],
    "inflazione_energia": [("inflazione_energia", "Prezzi dell'energia (variazione annua)", 1), ("prezzo_luce", "Prezzo della luce per le famiglie", 3), ("prezzo_gas", "Prezzo del gas per le famiglie", 3)],
    "disoccupazione": [("disoccupazione", "Tasso di disoccupazione", 1)],
    "disoccupazione_giovani": [("disoccupazione_giovani", "Disoccupazione giovanile (under 25)", 1)],
    "occupazione": [("occupazione", "Tasso di occupazione (20-64 anni)", 1)],
    "pil": [("pil_anno", "PIL, variazione sull'anno prima", 1), ("pil_trimestre", "PIL, variazione sul trimestre prima", 1)],
    "spread": [("btp10", "Rendimento del BTP a 10 anni", 2)],
    "debito": [("debito", "Debito pubblico", 1)],
    "deficit": [("deficit", "Deficit pubblico", 1)],
    "poverta": [("poverta", "A rischio di povertà o esclusione sociale", 1)],
    "natalita": [("natalita", "Natalità", 1)],
    "stipendi": [("stipendio_netto", "Stipendio netto di un lavoratore tipo", 0), ("inflazione", "Inflazione, per confronto", 1)],
    "affitti": [("affitti", "Affitti pagati (variazione annua)", 1), ("inflazione", "Inflazione, per confronto", 1)],
    "case": [("prezzi_case", "Prezzi delle abitazioni (variazione annua)", 1)],
    "sicurezza": [("omicidi", "Omicidi ogni 100.000 abitanti", 2)],
}


def contesto(dati, uff):
    """Per ogni tema, i dati ufficiali più recenti: valore, valore di un anno prima, media UE."""
    out = {}
    for tema, fatti in CONTESTO.items():
        righe = [f for f in (_fatto(dati, i, n, d) for i, n, d in fatti) if f]
        if tema == "spread" and uff.get("spread"):
            sp = uff["spread"]["it"]
            righe.insert(0, {"nome": "Spread BTP-Bund (media del mese)", "valore": sp[-1][1], "periodo": sp[-1][0], "unita": "punti base",
                             "decimali": 0, "prima": sp[-13][1] if len(sp) > 12 else None, "periodo_prima": sp[-13][0] if len(sp) > 12 else None,
                             "ue": None, "fonte": "Eurostat, irt_lt_mcby_m (BTP e Bund a 10 anni)"})
        if righe:
            out[tema] = righe
    return out


def aggiorna_radar(dati, precedente, adesso=None, raccogli_fn=raccogli):
    adesso = adesso or datetime.now(timezone.utc)
    uff = valori_ufficiali(dati)
    nuovi, stato = raccogli_fn()
    vecchi = {t["link"]: t for t in (precedente or {}).get("titoli", [])}
    limite = adesso - timedelta(days=GIORNI)
    for t in nuovi:
        temi, bologna, conf, extra = classifica(t["titolo"], uff, t.get("sommario", ""))
        citta = temi_citta(t["titolo"]) if (bologna or CRONACA_BOLOGNA.search(t["link"])) else []
        caldi = temi_nazionali(t["titolo"]) if not (bologna or CRONACA_BOLOGNA.search(t["link"])) else []
        if not temi and not citta and not caldi:
            continue
        if citta:
            extra["citta"] = citta
            bologna = True
        if caldi:
            extra["caldi"] = caldi
        link = t["link"].split("?utm")[0]
        if link in vecchi:
            vecchi[link]["testate"] = sorted(set(vecchi[link].get("testate", [vecchi[link]["testata"]]) + [t["testata"]]))
            continue
        vecchi[link] = {"testata": t["testata"], "titolo": t["titolo"][:300], "link": link,
                        "data": t["data"] or adesso.isoformat(), "visto": adesso.isoformat(),
                        "temi": temi, "bologna": bologna, "confronto": conf, **extra}
    # stesso titolo da feed diversi della stessa testata
    visti, tenuti = set(), []
    for t in sorted(vecchi.values(), key=lambda x: x["data"], reverse=True):
        chiave = (t["testata"], norm(t["titolo"]))
        d = _data(t["data"]) or adesso
        if chiave in visti or d < limite or d > adesso + timedelta(days=1):
            continue
        visti.add(chiave)
        tenuti.append(t)
    tenuti = tenuti[:MAX_TITOLI]
    # di cosa si parla: ultimi 7 giorni contro i 7 precedenti
    conta = {}
    for t in tenuti:
        d = _data(t["data"]) or adesso
        quale = "ultimi_7" if d >= adesso - timedelta(days=7) else "precedenti_7"
        for k in t["temi"]:
            conta.setdefault(k, {"ultimi_7": 0, "precedenti_7": 0})[quale] += 1
    nomi = {k: (nome, pag) for k, nome, _, _, pag in TEMI}
    return {
        "generato": adesso.isoformat(),
        "testate": stato,
        "temi": [{"id": k, "nome": nomi[k][0], "pagina": nomi[k][1], **c} for k, c in
                 sorted(conta.items(), key=lambda x: -x[1]["ultimi_7"])],
        "titoli": tenuti,
        "contesto": contesto(dati, uff),
        "regole": "Solo titolo, link e data degli articoli. Nessun verdetto automatico: il confronto con il dato ufficiale è una segnalazione da controllare.",
    }


def stampa_registro(r):
    ok = [n for n, s in r["testate"].items() if s["stato"] == "ok"]
    print(f"Radar: {len(ok)}/{len(r['testate'])} testate leggibili · {len(r['titoli'])} titoli pertinenti negli ultimi {GIORNI} giorni")
    for n, s in r["testate"].items():
        if s["stato"] == "ok":
            print(f"        {n}: ok, {s['titoli']} titoli da {len(s['feed'])} feed")
        else:
            print(f"        {n}: NON LEGGIBILE · " + " | ".join(s["errori"])[:600])
    conf = [t for t in r["titoli"] if t.get("confronto")]
    print(f"        titoli con un numero confrontato: {len(conf)}")


# ---------------------------------------------------------------------------------------------------------------------
# Testate europee e del mondo (prova, 18/12/2026): per ora in un file a parte, data/radar_estero.json, che il sito
# non usa ancora. L'area (Europa o Mondo) è fissata per testata, non indovinata dal titolo.
# «Accreditate» qui vuol dire: testate di accesso libero, con sito e feed pubblici (agenzie, servizi pubblici,
# quotidiani di riferimento). Prova del 18/12: Reuters e AP bloccano la lettura, ANSA Europa e CBC non rispondono,
# il feed NHK è in giapponese: sostituite con RFI (al posto di The Brussels Times, che non risponde), Sky News, CNN International, Africanews, The Japan Times.
TESTATE_ESTERE = {
    # Europa
    "Euronews (italiano)": {"area": "europa", "lingua": "it", "home": "https://it.euronews.com/", "feed": ["https://it.euronews.com/rss"]},
    "RFI (English)": {"area": "europa", "lingua": "en", "home": "https://www.rfi.fr/en/", "feed": ["https://www.rfi.fr/en/europe/rss", "https://www.rfi.fr/en/rss"]},
    "Eunews": {"area": "europa", "lingua": "it", "home": "https://www.eunews.it/", "feed": ["https://www.eunews.it/feed/"]},
    "Politico Europe": {"area": "europa", "lingua": "en", "home": "https://www.politico.eu/", "feed": ["https://www.politico.eu/feed/"]},
    "Euractiv": {"area": "europa", "lingua": "en", "home": "https://www.euractiv.com/", "feed": ["https://www.euractiv.com/feed/"]},
    "DW": {"area": "europa", "lingua": "en", "home": "https://www.dw.com/en/", "feed": ["https://rss.dw.com/rdf/rss-en-eu", "https://rss.dw.com/rdf/rss-en-all"]},
    "France 24": {"area": "europa", "lingua": "en", "home": "https://www.france24.com/en/", "feed": ["https://www.france24.com/en/europe/rss"]},
    "Le Monde (English)": {"area": "europa", "lingua": "en", "home": "https://www.lemonde.fr/en/", "feed": ["https://www.lemonde.fr/en/rss/une.xml"]},
    "El País (English)": {"area": "europa", "lingua": "en", "home": "https://english.elpais.com/", "feed": ["https://feeds.elpais.com/mrss-s/pages/ep/site/english.elpais.com/portada"]},
    "The Guardian (Europa)": {"area": "europa", "lingua": "en", "home": "https://www.theguardian.com/world/europe-news", "feed": ["https://www.theguardian.com/world/europe-news/rss"]},
    # Mondo
    "Sky News": {"area": "mondo", "lingua": "en", "home": "https://news.sky.com/world", "feed": ["https://feeds.skynews.com/feeds/rss/world.xml"]},
    "CNN International": {"area": "mondo", "lingua": "en", "home": "https://edition.cnn.com/world", "feed": ["http://rss.cnn.com/rss/edition_world.rss"]},
    "BBC World": {"area": "mondo", "lingua": "en", "home": "https://www.bbc.com/news/world", "feed": ["https://feeds.bbci.co.uk/news/world/rss.xml"]},
    "Al Jazeera English": {"area": "mondo", "lingua": "en", "home": "https://www.aljazeera.com/", "feed": ["https://www.aljazeera.com/xml/rss/all.xml"]},
    "NPR": {"area": "mondo", "lingua": "en", "home": "https://www.npr.org/sections/world/", "feed": ["https://feeds.npr.org/1004/rss.xml"]},
    "The Guardian (Mondo)": {"area": "mondo", "lingua": "en", "home": "https://www.theguardian.com/world", "feed": ["https://www.theguardian.com/world/rss"]},
    "The Japan Times": {"area": "mondo", "lingua": "en", "home": "https://www.japantimes.co.jp/", "feed": ["https://www.japantimes.co.jp/feed/"]},
    "ABC Australia": {"area": "mondo", "lingua": "en", "home": "https://www.abc.net.au/news/world", "feed": ["https://www.abc.net.au/news/feed/2942460/rss.xml", "https://www.abc.net.au/news/feed/51120/rss.xml"]},
    "Africanews": {"area": "mondo", "lingua": "en", "home": "https://www.africanews.com/", "feed": ["https://www.africanews.com/feed/rss"]},
    "The Hindu": {"area": "mondo", "lingua": "en", "home": "https://www.thehindu.com/news/international/", "feed": ["https://www.thehindu.com/news/international/feeder/default.rss"]},
}

# Parole chiave in inglese, ognuna con la sua traduzione (sul sito si vede «parola → traduzione» sotto il titolo).
# Temi caldi: stesse chiavi di NAZIONALI. Per argomento: stesse fermate della pagina Stampa (Società, Economia e casa,
# Trasporti, Ambiente).
CALDI_EN = {
    "armi": [(r"weapon", "armi"), (r"rearm", "riarmo"), (r"defen[cs]e", "difesa"), (r"militar", "militare"), (r"missile", "missili"),
             (r"\bnato\b", "NATO"), (r"\barmy\b", "esercito"), (r"\btroops?\b", "truppe"), (r"\bdrones?\b", "droni")],
    "energia": [(r"\benergy\b", "energia"), (r"\bgas\b", "gas"), (r"electricit", "elettricità"), (r"\boil\b", "petrolio"), (r"\bfuel", "carburante"),
                (r"nuclear", "nucleare"), (r"renewable", "rinnovabili"), (r"\bbills?\b", "bollette")],
    "ue": [(r"\beu\b", "UE"), (r"european commission", "Commissione europea"), (r"european parliament", "Parlamento europeo"),
           (r"brussels", "Bruxelles"), (r"strasbourg", "Strasburgo"), (r"von der leyen", "von der Leyen"), (r"european council", "Consiglio europeo"),
           (r"\bmeps?\b", "eurodeputati")],
    "manovra": [(r"\bbudget", "bilancio"), (r"\btax", "tasse"), (r"\bfiscal\b", "fiscale"), (r"\bvat\b", "IVA")],
    "prezzi": [(r"\bprices?\b", "prezzi"), (r"inflation", "inflazione"), (r"cost of living", "costo della vita")],
    "lavoro": [(r"\bwages?\b", "salari"), (r"salar", "stipendi"), (r"\bworkers?\b", "lavoratori"), (r"\bjobs?\b", "lavoro"),
               (r"unemploy", "disoccupazione"), (r"\bstrikes?\b", "sciopero")],
    "pensioni": [(r"pension", "pensioni"), (r"retirement", "pensionamento")],
    "sanita": [(r"\bhealth", "sanità"), (r"hospital", "ospedali"), (r"\bdoctors?\b", "medici"), (r"\bnhs\b", "sanità pubblica")],
    "migranti": [(r"migra", "migranti"), (r"asylum", "asilo"), (r"refugee", "rifugiati"), (r"deport", "rimpatri")],
    "bce": [(r"\becb\b", "BCE"), (r"interest rate", "tassi d'interesse"), (r"lagarde", "Lagarde"), (r"central bank", "banca centrale"),
            (r"\bfed\b", "Fed"), (r"mortgage", "mutui")],
}
ARGOMENTI_EN = {
    "societa": [(r"\byoung", "giovani"), (r"elderly", "anziani"), (r"student", "studenti"), (r"\bbirths?\b", "nascite"),
                (r"population", "popolazione"), (r"\bfamil", "famiglie"), (r"school", "scuola")],
    "economia": [(r"\brents?\b|\brental", "affitti"), (r"housing", "casa"), (r"\bjobs?\b", "lavoro"), (r"\bwages?\b", "salari"),
                 (r"touris", "turismo"), (r"\beconom", "economia"), (r"\bgdp\b", "PIL"), (r"recession", "recessione"),
                 (r"poverty", "povertà"), (r"\bprices?\b", "prezzi")],
    "trasporti": [(r"\btrains?\b", "treni"), (r"\brail", "ferrovia"), (r"airport", "aeroporto"), (r"\bflights?\b", "voli"),
                  (r"traffic", "traffico"), (r"\broads?\b", "strade"), (r"transport", "trasporti"), (r"airline", "compagnie aeree")],
    "ambiente": [(r"climate", "clima"), (r"pollution", "inquinamento"), (r"emission", "emissioni"), (r"flood", "alluvioni"),
                 (r"wildfire", "incendi"), (r"heatwave|heat wave", "ondata di calore"), (r"drought", "siccità"), (r"\bstorms?\b", "tempeste")],
}
# testate estere che scrivono in italiano: stesse parole delle fermate di Stampa (app.js, BO_M2)
ARGOMENTI_IT = {
    "societa": r"giovani|anzian|student|nascit|popolazione|famigli|scuol",
    "economia": r"affitt|\bcasa\b|lavor|stipend|turism|negoz|commerc|bilancio|bollett|reddit|povert|prezz",
    "trasporti": r"\btram\b|\bbus\b|autobus|traffic|parchegg|\bbici|stazione|\btren[io]\b|aeroporto|ferrovi|trasport",
    "ambiente": r"rifiut|smog|\baria\b|alber|alluvion|clima|maltempo|emission|inquinament|siccit",
}
MAX_ESTERO = {"europa": 400, "mondo": 400}
# L'area parte da dove ha sede la testata; il titolo passa all'altra area SOLO se nomina luoghi o persone
# di quell'area e nessuno dell'area della testata (es. Euronews su un raid USA nei Caraibi → Mondo).
FUORI_EUROPA = re.compile(r"\b(usa|u s|stati uniti|america\w*|trump|washington|cina|china|chinese|cinese|pechino|beijing|giappon\w*|japan\w*|"
                          r"india\w*|israel\w*|gaza|iran\w*|venezuel\w*|maduro|caraibi|caribbean|africa\w*|brasil\w*|brazil\w*|messico|mexic\w*|"
                          r"canad\w*|australia\w*|corea|korea\w*|pakistan\w*|siria|syria\w*|libano|leban\w*|sudan\w*|yemen|taiwan\w*|argentin\w*|"
                          r"nigeria\w*|congo|egitt\w*|egypt\w*|arabia|saudi|qatar|afghan\w*|myanmar|thailand\w*|indonesia\w*|philippin\w*|filippin\w*)\b")
IN_EUROPA = re.compile(r"\b(ue|eu|europ\w*|bruxelles|brussels|strasburgo|strasbourg|bce|ecb|lagarde|von der leyen|ucrain\w*|ukrain\w*|kiev|kyiv|"
                       r"russia\w*|mosca|moscow|putin|zelensk\w*|german\w*|francia|france|french|spagn\w*|spain|spanish|italia\w*|italy|italian|"
                       r"polon\w*|poland|polish|grecia|greece|greek|olanda|netherlands|dutch|belgi\w*|austria\w*|svezia|sweden|swedish|danimarca|denmark|"
                       r"finland\w*|irland\w*|ireland|irish|portogall\w*|portugal|ungheria|hungar\w*|orban|romania\w*|bulgaria\w*|croazia|croatia|"
                       r"cipro|cyprus|nato|macron|merz|meloni|sanchez|uk|britain|british|london|londra|starmer)\b")


def area_titolo(titolo, area_testata):
    n = " " + norm(titolo) + " "
    fuori, dentro = bool(FUORI_EUROPA.search(n)), bool(IN_EUROPA.search(n))
    if area_testata == "europa" and fuori and not dentro:
        return "mondo"
    if area_testata == "mondo" and dentro and not fuori:
        return "europa"
    return area_testata


def parole_en(titolo):
    """Per un titolo in inglese: (temi caldi, argomenti, [[parola trovata, traduzione], ...])."""
    n = " " + norm(titolo) + " "
    caldi, arg, parole = [], [], []
    for gruppo, dest in ((CALDI_EN, caldi), (ARGOMENTI_EN, arg)):
        for k, voci in gruppo.items():
            for rx, it in voci:
                m = re.search(rx, n)
                if m:
                    if k not in dest:
                        dest.append(k)
                    a, b = m.start(), m.end()          # la parola intera, non solo la radice cercata («militar» → «military»)
                    while a > 0 and n[a - 1].isalnum():
                        a -= 1
                    while b < len(n) and n[b].isalnum():
                        b += 1
                    p = [n[a:b].strip(), it]
                    if p not in parole:
                        parole.append(p)
    return caldi, arg, parole


def classifica_estero(titolo, lingua):
    if lingua == "en":
        return parole_en(titolo)
    n = " " + norm(titolo) + " "
    return temi_nazionali(titolo), [k for k, rx in ARGOMENTI_IT.items() if re.search(rx, n)], []


def aggiorna_estero(precedente, adesso=None, raccogli_fn=None):
    """Titoli delle testate europee e del mondo che nominano un tema caldo o un argomento di Stampa."""
    adesso = adesso or datetime.now(timezone.utc)
    nuovi, stato = (raccogli_fn or (lambda: raccogli(TESTATE_ESTERE)))()
    vecchi = {t["link"]: t for t in (precedente or {}).get("titoli", [])}
    limite = adesso - timedelta(days=GIORNI)
    for t in nuovi:
        conf = TESTATE_ESTERE.get(t["testata"], {})
        caldi, arg, parole = classifica_estero(t["titolo"], conf.get("lingua", "en"))
        if not caldi and not arg:
            continue
        link = t["link"].split("?utm")[0]
        if link in vecchi:      # stesso articolo in due feed (es. Guardian Europa e Mondo): vale la prima area
            continue
        vecchi[link] = {"testata": t["testata"], "area": area_titolo(t["titolo"], conf.get("area", "mondo")), "area_testata": conf.get("area", "mondo"),
                        "lingua": conf.get("lingua", "en"),
                        "titolo": t["titolo"][:300], "link": link, "data": t["data"] or adesso.isoformat(), "visto": adesso.isoformat(),
                        "caldi": caldi, "argomenti": arg, "parole": parole}
    visti, tenuti, per_area = set(), [], {}
    for t in sorted(vecchi.values(), key=lambda x: x["data"], reverse=True):
        chiave = (t["testata"], norm(t["titolo"]))
        d = _data(t["data"]) or adesso
        if chiave in visti or d < limite or d > adesso + timedelta(days=1):
            continue
        if per_area.get(t["area"], 0) >= MAX_ESTERO.get(t["area"], 400):
            continue
        visti.add(chiave)
        per_area[t["area"]] = per_area.get(t["area"], 0) + 1
        tenuti.append(t)
    return {"generato": adesso.isoformat(), "testate": stato, "titoli": tenuti,
            "regole": "Solo titolo, link e data. Area = sede della testata, salvo titoli che nominano solo luoghi dell'altra area. Titoli in lingua originale; per quelli in inglese, la parola trovata e la sua traduzione."}
