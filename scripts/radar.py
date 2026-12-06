"""
Radar delle testate: titoli di giornale che parlano di cose che il sito misura.

Ogni notte:
1. legge i feed RSS delle testate scelte (solo titolo, link e data: mai il testo degli articoli);
2. tiene i titoli che parlano di un tema che il sito misura (parole chiave);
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
    ("sicurezza", "Sicurezza e reati", r"omicid|femminicid|criminalit|\breati\b|rapin|furti|sicurezza urbana|spaccio", None, "italia.html#sicurezza"),
    ("comunali_bo", "Comunali di Bologna 2027", r"lepore|gualmini|favia|\bzanni\b|ugolini|comunali.{0,30}bologna|bologna.{0,30}comunali|palazzo d accursio", None, "elezioni.html"),
]
TEMA_BOLOGNA = re.compile(r"\bbologna\b|\bbolognes")
# Se il titolo è su questi, il numero non è confrontabile con il dato nazionale
ALTRO_TERRITORIO = re.compile(r"\b(bologna|emilia|romagna|lombardia|milano|roma\b|lazio|veneto|piemonte|toscana|campania|sicilia|puglia|"
                              r"sud\b|mezzogiorno|nord\b|regione|regioni|provinc|comune)\b")
ALTRO_PAESE = re.compile(r"\b(usa|stati uniti|america|germania|francia|spagna|regno unito|gran bretagna|cina|giappone|turchia|argentina|russia|"
                         r"svizzera|grecia|portogallo|olanda|bce|fed)\b")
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
    """Restituisce [(titolo, link, data)] da un feed RSS 2.0, RSS 1.0 o Atom."""
    radice = ET.fromstring(contenuto)
    out = []
    for el in radice.iter():
        tag = el.tag.split("}")[-1]
        if tag not in ("item", "entry"):
            continue
        titolo, link, data = "", "", None
        for f in el:
            t = f.tag.split("}")[-1]
            if t == "title":
                titolo = _testo(f)
            elif t == "link":
                link = (f.get("href") or f.text or "").strip() or link
            elif t in ("pubDate", "date", "published", "updated") and data is None:
                data = _data(f.text)
            elif t == "guid" and not link and (f.text or "").startswith("http"):
                link = f.text.strip()
        if titolo and link.startswith("http"):
            out.append((titolo, link, data))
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
            for t, l, d in voci:
                titoli.append({"testata": nome, "titolo": t, "link": l, "data": d.isoformat() if d else None})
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


def confronta(titolo_n, indicatore, uff):
    """Confronto di UN numero del titolo con il dato ufficiale. Nessun verdetto."""
    if indicatore not in uff:
        return None
    v = uff[indicatore]
    if indicatore == "spread":
        nums = PUNTI.findall(titolo_n)
        tolleranza = 0.5
    elif "%" in v["unita"]:
        nums = PERC.findall(titolo_n)
        tolleranza = 0.05
    else:
        return None
    if len(nums) != 1:
        return None if not nums else {"esito": "non_confrontabile", "motivo": "più numeri nel titolo"}
    x = _num(nums[0])
    base = {"valore_titolo": x, "indicatore": indicatore, "nome": v["titolo"], "unita": v["unita"],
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


def classifica(titolo, uff):
    n = " " + norm(titolo) + " "
    temi = [k for k, _, rx, _, _ in TEMI if re.search(rx, n)]
    # il tema specifico assorbe quello generico
    if "disoccupazione_giovani" in temi and "disoccupazione" in temi:
        temi.remove("disoccupazione")
    if "inflazione_energia" in temi and "inflazione" in temi and not re.search(r"inflazion", n):
        temi.remove("inflazione")
    bologna = bool(TEMA_BOLOGNA.search(n))
    confronto = None
    ind = [dict((k, i) for k, _, _, i, _ in TEMI)[t] for t in temi]
    ind = [i for i in ind if i]
    if len(ind) == 1:
        confronto = confronta(n, ind[0], uff)
    return temi, bologna, confronto


def aggiorna_radar(dati, precedente, adesso=None, raccogli_fn=raccogli):
    adesso = adesso or datetime.now(timezone.utc)
    uff = valori_ufficiali(dati)
    nuovi, stato = raccogli_fn()
    vecchi = {t["link"]: t for t in (precedente or {}).get("titoli", [])}
    limite = adesso - timedelta(days=GIORNI)
    for t in nuovi:
        temi, bologna, conf = classifica(t["titolo"], uff)
        if not temi:
            continue
        link = t["link"].split("?utm")[0]
        if link in vecchi:
            vecchi[link]["testate"] = sorted(set(vecchi[link].get("testate", [vecchi[link]["testata"]]) + [t["testata"]]))
            continue
        vecchi[link] = {"testata": t["testata"], "titolo": t["titolo"][:300], "link": link,
                        "data": t["data"] or adesso.isoformat(), "visto": adesso.isoformat(),
                        "temi": temi, "bologna": bologna, "confronto": conf}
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
