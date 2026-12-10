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
    # l'intestazione è la prima riga che nomina una lista e dei voti
    for k, r in enumerate(righe[:10]):
        if _colonna(r, r"lista|contrassegno|descr") is not None and _colonna(r, r"voti", r"perc|%") is not None:
            return [c.strip() for c in r], righe[k + 1:]
    raise ValueError("intestazione non riconosciuta: " + " | ".join(righe[0][:12]) if righe else "file vuoto")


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


def camera_2022(scarica=scarica_testo):
    note = []
    testo = scarica(URL_CAMERA)
    intest, righe = leggi_csv(testo)
    note.append("politiche 2022: colonne del CSV Camera = " + " | ".join(intest))
    if righe:
        note.append("politiche 2022: prima riga = " + " | ".join(righe[0]))
    tot = voti_liste(intest, righe)
    somma = sum(tot.values())
    if len(tot) < 10:
        raise ValueError(f"solo {len(tot)} liste riconosciute")
    if not VOTI_MIN <= somma <= VOTI_MAX:
        raise ValueError(f"somma dei voti alle liste non plausibile: {int(somma)}")
    liste = sorted(({"nome": n, "voti": int(v), "perc": round(100 * v / somma, 2)} for n, v in tot.items()), key=lambda x: -x["voti"])
    if not 15 <= liste[0]["perc"] <= 40:
        raise ValueError(f"prima lista al {liste[0]['perc']}%: non plausibile")
    return {"stato": "ok", "data": "25 settembre 2022", "ramo": "Camera dei deputati, parte proporzionale",
            "voti_validi_liste": int(somma), "liste": liste,
            "fonti": [URL_CAMERA, PAGINA_CAMERA]}, note


def tutto(scarica=scarica_testo):
    try:
        c, note = camera_2022(scarica)
        return {"camera": c}, note
    except Exception as e:
        return {"camera": {"stato": "non_disponibile", "errore": str(e)[:300]}}, [f"politiche 2022: {str(e)[:300]}"]
