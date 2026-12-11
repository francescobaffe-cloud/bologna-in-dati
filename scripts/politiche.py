"""
Elezioni politiche del 25 settembre 2022: voti alle liste per la Camera (parte proporzionale),
dal riepilogo nazionale pubblicato dalla Camera dei deputati (dati del Ministero dell'Interno).

Il formato del CSV non è documentato: il programma riconosce le colonne dal nome, somma le
circoscrizioni e fa controlli di plausibilità. Se un controllo fallisce il dato NON viene
pubblicato e nel registro resta scritto il motivo (più l'intestazione del file, per sistemarlo).
"""

import csv
import io
import re
import time
import urllib.request

URL_CAMERA = "https://documenti.camera.it/leg19/risultatiElettorali2022/UGE/VotiListe/ItaliaVotiListeCIRC.csv"
PAGINA_CAMERA = "https://www.camera.it/deputati/elezioni/risultati-19-relazioni-csv-excel"
UA = {"User-Agent": "bologna-in-dati (sito personale di dati pubblici)"}

# Controlli di plausibilità (Camera 2022, territorio nazionale)
VOTI_MIN, VOTI_MAX = 20_000_000, 40_000_000


def scarica_testo(url, tentativi=3, attesa=10, timeout=120):
    errore = None
    for i in range(tentativi):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout) as r:
                b = r.read()
            for cod in ("utf-8-sig", "cp1252", "latin-1"):
                try:
                    return b.decode(cod)
                except UnicodeDecodeError:
                    continue
        except Exception as e:  # rete, timeout, HTTP 4xx/5xx
            errore = e
            if i < tentativi - 1:
                time.sleep(attesa)
    raise RuntimeError(f"{type(errore).__name__}: {errore}")


def _num(v):
    s = str(v or "").strip().replace(".", "").replace(" ", "")
    if not s or not re.fullmatch(r"-?\d+(,\d+)?", s):
        return None
    return float(s.replace(",", "."))


def _colonna(intest, regex, escludi=None):
    for i, h in enumerate(intest):
        if re.search(regex, h, re.I) and not (escludi and re.search(escludi, h, re.I)):
            return i
    return None


def leggi_csv(testo):
    """Ritorna (intestazione, righe). Riconosce il separatore e salta le righe vuote in testa."""
    righe_testo = [r for r in testo.splitlines() if r.strip()]
    sep = ";" if righe_testo and righe_testo[0].count(";") >= righe_testo[0].count(",") else ","
    righe = list(csv.reader(io.StringIO("\n".join(righe_testo)), delimiter=sep))
    # l'intestazione è la prima riga che nomina una lista e dei voti (formato lungo: una riga per lista)
    # oppure la circoscrizione e i voti validi (formato largo: una colonna per lista)
    for k, r in enumerate(righe[:10]):
        r = [re.sub(r"\s+", " ", c).strip() for c in r]
        if _colonna(r, r"lista|contrassegno|descr") is not None and _colonna(r, r"voti", r"perc|%") is not None:
            return r, righe[k + 1:]
        if _colonna(r, r"circoscrizione") is not None and _colonna(r, r"^voti validi$") is not None:
            return r, righe[k + 1:]
    raise ValueError("intestazione non riconosciuta: " + " | ".join(righe[0]) if righe else "file vuoto")


# colonne del formato largo che NON sono liste
NON_LISTA = r"numero|sigla|circoscrizion|sezion|elettori|votanti|validi|bianc|null|contestat|non assegnat|%|perc"


def voti_liste_largo(intest, righe):
    """Formato largo: una riga per circoscrizione, una colonna di voti per ogni lista.
    Controllo: in ogni circoscrizione la somma delle liste non supera i voti validi e ne vale almeno il 90%."""
    c_circ = _colonna(intest, r"^circoscrizione$") or _colonna(intest, r"circoscrizione", r"numero|sigla")
    c_validi = _colonna(intest, r"^voti validi$")
    liste = [i for i, h in enumerate(intest) if h and not re.search(NON_LISTA, h, re.I)]
    if len(liste) < 10:
        raise ValueError("formato largo: meno di 10 colonne lista in: " + " | ".join(intest))
    tot, n = {}, 0
    for r in righe:
        if len(r) <= max(liste + [c_validi]):
            continue
        nome_c = r[c_circ].strip() if c_circ is not None else ""
        validi = _num(r[c_validi])
        if not nome_c or validi is None or re.search(r"totale|^italia$", nome_c, re.I):
            continue
        voti = {intest[i]: (_num(r[i]) or 0) for i in liste}
        somma = sum(voti.values())
        if not 0.9 * validi <= somma <= 1.005 * validi:
            raise ValueError(f"formato largo: in {nome_c} le liste sommano {int(somma)} su {int(validi)} voti validi")
        for k, v in voti.items():
            tot[k] = tot.get(k, 0) + v
        n += 1
    return {k: v for k, v in tot.items() if v > 0}, n


def voti_liste(intest, righe):
    c_lista = _colonna(intest, r"^(desc\w*\s*)?lista$|desc\w*lista|contrassegno|^lista", r"cod|num|id\b")
    c_voti = _colonna(intest, r"^voti(\s*lista)?$|voti.*lista|^voti", r"perc|%|cand|uninom|valid|null|bianc")
    if c_lista is None or c_voti is None:
        raise ValueError("colonne lista/voti non trovate in: " + " | ".join(intest))
    tot = {}
    for r in righe:
        if len(r) <= max(c_lista, c_voti):
            continue
        nome = r[c_lista].strip()
        v = _num(r[c_voti])
        if not nome or v is None or re.search(r"totale|^tot\b", nome, re.I):
            continue
        tot[nome] = tot.get(nome, 0) + v
    return tot


# sigle del file della Camera -> nome della lista (solo quelle certe; le altre restano con la sigla)
NOMI_LISTE = {
    "FDI": "Fratelli d'Italia", "LEGA": "Lega", "FI": "Forza Italia", "NOI MODERATI": "Noi Moderati",
    "PD-IDP": "Partito Democratico – Italia Democratica e Progressista", "ALL-VER-SIN": "Alleanza Verdi e Sinistra",
    "+EUROPA": "+Europa", "IMP CIV-CD": "Impegno Civico – Centro Democratico", "M5S": "Movimento 5 Stelle",
    "AZ-IV": "Azione – Italia Viva", "ITALEXIT": "Italexit per l'Italia", "UPDM": "Unione Popolare con de Magistris",
    "ISP": "Italia Sovrana e Popolare", "SCN": "Sud chiama Nord", "VITA": "Vita", "SVP-PATT": "SVP – PATT",
    "NDCE": "Noi di Centro – Europeisti", "PCI": "Partito Comunista Italiano",
}
CIFRA = re.compile(r"^(.*?)\s*\(CIFRA ELETTORALE CIRCOSCRIZIONALE\)$", re.I)


def cifre_camera(intest, righe):
    """File della Camera (formato largo): per ogni lista e coalizione la colonna «(CIFRA ELETTORALE CIRCOSCRIZIONALE)»
    = voti validi + voti contestati assegnati + voti pro quota dei soli candidati uninominali.
    Si sommano le circoscrizioni. Controllo: in ogni circoscrizione le cifre delle liste sommano i voti validi (±1%)."""
    c_circ = _colonna(intest, r"^circoscrizione$")
    c_validi = _colonna(intest, r"^voti validi$")
    c_el = _colonna(intest, r"^elettori totali$")
    c_vot = _colonna(intest, r"^votanti$")
    liste, coal = {}, {}
    for i, h in enumerate(intest):
        m = CIFRA.match(h)
        if m:
            nome = m.group(1).strip()
            (coal if nome.upper().startswith("COALIZIONE") else liste)[i] = re.sub(r"^COALIZIONE\s*", "", nome, flags=re.I)
    if c_circ is None or c_validi is None or len(liste) < 10:
        raise ValueError("colonne della Camera non trovate in: " + " | ".join(intest[:30]))
    tl, tc, tot = {}, {}, {"elettori": 0, "votanti": 0, "voti_validi": 0}
    n = 0
    for r in righe:
        if len(r) <= max(liste):
            continue
        circ = r[c_circ].strip()
        validi = _num(r[c_validi])
        if not circ or validi is None or re.search(r"totale|^italia$", circ, re.I):
            continue
        somma = 0
        for i, nome in liste.items():
            v = _num(r[i]) or 0
            tl[nome] = tl.get(nome, 0) + v
            somma += v
        if not 0.99 * validi <= somma <= 1.01 * validi:
            raise ValueError(f"in {circ} le cifre delle liste sommano {int(somma)} su {int(validi)} voti validi")
        for i, nome in coal.items():
            tc[nome] = tc.get(nome, 0) + (_num(r[i]) or 0)
        tot["voti_validi"] += validi
        tot["elettori"] += _num(r[c_el]) or 0 if c_el is not None else 0
        tot["votanti"] += _num(r[c_vot]) or 0 if c_vot is not None else 0
        n += 1
    return tl, tc, tot, n


def camera_2022(scarica=scarica_testo):
    note = []
    testo = scarica(URL_CAMERA)
    intest, righe = leggi_csv(testo)
    note.append("politiche 2022: colonne del CSV Camera = " + " | ".join(intest[:20]) + " …")
    tl, tc, tot, n = cifre_camera(intest, righe)
    somma = sum(tl.values())
    if not VOTI_MIN <= somma <= VOTI_MAX:
        raise ValueError(f"somma delle cifre elettorali non plausibile: {int(somma)}")
    liste = sorted(({"sigla": k, "nome": NOMI_LISTE.get(k.upper(), k), "voti": int(v), "perc": round(100 * v / somma, 2)}
                    for k, v in tl.items() if v > 0), key=lambda x: -x["voti"])
    if not 15 <= liste[0]["perc"] <= 40:
        raise ValueError(f"prima lista al {liste[0]['perc']}%: non plausibile")
    coalizioni = sorted(({"nome": k, "voti": int(v), "perc": round(100 * v / somma, 2)} for k, v in tc.items() if v > 0), key=lambda x: -x["voti"])
    note.append(f"politiche 2022: Camera, {n} circoscrizioni, {len(liste)} liste, prima {liste[0]['sigla']} {liste[0]['perc']}%")
    return {"stato": "ok", "data": "25 settembre 2022", "ramo": "Camera dei deputati, parte proporzionale",
            "misura": "cifra elettorale (voti alla lista più la quota dei voti dati solo al candidato uninominale)",
            "circoscrizioni": n, "elettori": int(tot["elettori"]), "votanti": int(tot["votanti"]),
            "voti_validi": int(tot["voti_validi"]), "cifra_totale_liste": int(somma),
            "liste": liste, "coalizioni": coalizioni, "fonti": [URL_CAMERA, PAGINA_CAMERA]}, note


def tutto(scarica=scarica_testo):
    letto = {}

    def scarica_e_tieni(url):
        letto["testo"] = scarica(url)
        return letto["testo"]
    try:
        c, note = camera_2022(scarica_e_tieni)
        return {"camera": c}, note
    except Exception as e:
        out = {"stato": "non_disponibile", "errore": str(e)[:300]}
        # se il file è arrivato ma non è stato capito, se ne tengono le prime righe per sistemare il lettore
        if letto.get("testo"):
            out["campione"] = "\n".join(letto["testo"].splitlines()[:30])[:6000]
        return {"camera": out}, [f"politiche 2022: {str(e)[:3000]}"]
