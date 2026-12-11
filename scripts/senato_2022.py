"""
Politiche 2022 (Senato e Camera): totali nazionali dei voti alle liste, calcolati una volta sola dal file open data ufficiale
del Ministero dell'Interno (Eligendo, «Senato_Italia_LivComune.csv»: Italia senza Valle d'Aosta e
Trentino-Alto Adige, una riga per comune, collegio uninominale e lista). Il risultato è un dato storico
che non cambia: si salva in data/senato_2022.json e il sito lo legge da lì.

Uso: python scripts/senato_2022.py percorso/Senato_Italia_LivComune.csv

Misura: VOTILISTA = voti dati alla lista (senza la quota dei voti dati solo al candidato uninominale,
che il Ministero aggiunge nelle sue pagine di riepilogo). Coalizioni: liste che sostengono lo stesso
candidato uninominale.
"""
import collections
import csv
import json
import sys
from pathlib import Path

PAGINA = "https://elezionistorico.interno.gov.it/index.php?tpel=S&dtel=25/09/2022&es0=S&tpa=I&lev0=0&levsut0=0&ms=S&tpe=A"
OPENDATA = "https://elezionistorico.interno.gov.it/eligendo/opendata.php"


def calcola(percorso, elettori_attesi=45_210_950, ramo="Senato della Repubblica",
            area="Italia, escluse Valle d'Aosta e Trentino-Alto Adige (collegi con regole proprie) ed estero",
            file="Senato_Italia_LivComune.csv", pagina=PAGINA):
    tot = collections.Counter()
    elettori = {}
    gruppi = collections.defaultdict(set)
    with open(percorso, encoding="latin-1") as h:
        for x in csv.DictReader(h, delimiter=";"):
            tot[x["DESCRLISTA"].strip()] += int(x["VOTILISTA"] or 0)
            elettori[(x["COMUNE"], x["COLLUNINOM"])] = int(x["ELETTORITOT"] or 0)
            gruppi[(x["COLLUNINOM"], x["COGNOME"], x["NOME"])].add(x["DESCRLISTA"].strip())
    somma = sum(tot.values())
    # controlli: totale plausibile, elettori come nel riepilogo del Ministero (45.210.950), prima lista plausibile
    assert 20_000_000 <= somma <= 40_000_000, somma
    el = sum(elettori.values())
    if elettori_attesi:
        assert abs(el - elettori_attesi) < 1000, el
    liste = [{"nome": n, "voti": v, "perc": round(100 * v / somma, 2)} for n, v in tot.most_common() if v > 0]
    assert 15 <= liste[0]["perc"] <= 40
    conta = collections.Counter(frozenset(s) for s in gruppi.values() if len(s) > 1)
    coal = []
    for insieme, n in conta.most_common():
        if n < 10:  # una coalizione ha candidati comuni in molti collegi
            continue
        v = sum(tot[x] for x in insieme)
        coal.append({"voti": v, "perc": round(100 * v / somma, 2), "collegi": n, "liste": sorted(insieme, key=lambda x: -tot[x])})
    return {"stato": "ok", "data": "25 settembre 2022", "ramo": ramo, "area": area,
            "misura": "voti alla lista, senza la quota dei voti dati solo al candidato uninominale",
            "elettori": el, "voti_liste": somma, "liste": liste, "coalizioni": coal,
            "fonti": [OPENDATA, pagina], "file": file}


PAGINA_CAMERA = "https://elezionistorico.interno.gov.it/index.php?tpel=C&dtel=25/09/2022&es0=S&tpa=I&lev0=0&levsut0=0&ms=S&tpe=A"

if __name__ == "__main__":
    # python scripts/senato_2022.py Senato_Italia_LivComune.csv            -> data/senato_2022.json
    # python scripts/senato_2022.py camera2022_Italia_LivComune.csv camera -> data/camera_2022_liste.json
    if len(sys.argv) > 2 and sys.argv[2] == "camera":
        out = calcola(sys.argv[1], elettori_attesi=None, ramo="Camera dei deputati",
                      area="Italia, esclusa la Valle d'Aosta (collegio uninominale unico) ed estero",
                      file="camera2022_Italia_LivComune.csv", pagina=PAGINA_CAMERA)
        nome = "camera_2022_liste.json"
    else:
        out = calcola(sys.argv[1])
        nome = "senato_2022.json"
    dest = Path(__file__).resolve().parent.parent / "data" / nome
    dest.write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
    print(dest, out["voti_liste"], [(x["nome"], x["perc"]) for x in out["liste"][:5]])
