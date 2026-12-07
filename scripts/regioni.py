"""
Mappa delle regioni italiane: alcuni dati Eurostat per regione (livello NUTS 2)
e i confini delle regioni dal servizio geografico di Eurostat (GISCO).

Regole come per il resto del sito:
- solo fonti pubbliche, ogni dato con tabella, filtri e periodo;
- se una tabella non risponde o la risposta è ambigua, nessun numero inventato:
  si tiene il file del giorno prima e lo si dice nel registro.

I dati regionali sono annuali e arrivano con uno o due anni di ritardo.
Nella mappa l'Italia ha 21 aree: le 19 regioni più le province autonome
di Bolzano e di Trento, che Eurostat conta separatamente.
"""

import re
import urllib.parse

API = "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/"
BROWSER = "https://ec.europa.eu/eurostat/databrowser/view/{}/default/table?lang=it"
GISCO = [
    "https://gisco-services.ec.europa.eu/distribution/v2/nuts/geojson/NUTS_RG_20M_2021_4326_LEVL_2.geojson",
    "https://gisco-services.ec.europa.eu/distribution/v2/nuts/geojson/NUTS_RG_10M_2021_4326_LEVL_2.geojson",
    "https://gisco-services.ec.europa.eu/distribution/v2/nuts/geojson/NUTS_RG_20M_2024_4326_LEVL_2.geojson",
    "https://gisco-services.ec.europa.eu/distribution/v2/nuts/geojson/NUTS_RG_20M_2016_4326_LEVL_2.geojson",
]
DA = "2000"

INDICATORI = [
    {
        "id": "disoccupazione",
        "titolo": "Disoccupazione",
        "dataset": "lfst_r_lfu3rt",
        "varianti": [
            {"sex": "T", "age": "Y15-74", "isced11": "TOTAL", "unit": "PC"},
            {"sex": "T", "age": "Y15-74", "unit": "PC"},
        ],
        "unita": "%",
        "decimali": 1,
        "frase": "persone che cercano lavoro senza trovarlo, su chi lavora o lo cerca (15-74 anni)",
        "come_leggerlo": "Tra le regioni italiane le differenze sono tra le più grandi d'Europa. Attenzione: chi smette di cercare lavoro esce dal conto, quindi una disoccupazione bassa non vuol dire per forza tanto lavoro. Per questo conviene guardarla insieme al tasso di occupazione.",
        "nota": "Indagine europea sulle forze di lavoro, media annua. Per le regioni piccole le stime hanno un margine d'errore maggiore.",
    },
    {
        "id": "occupazione",
        "titolo": "Tasso di occupazione 20-64 anni",
        "dataset": "lfst_r_lfe2emprtn",
        "varianti": [
            {"sex": "T", "age": "Y20-64", "unit": "PC"},
            {"sex": "T", "age": "Y20-64", "citizen": "TOTAL", "unit": "PC"},
        ],
        "alternative_dataset": "lfst_r_lfe2emprt",
        "unita": "%",
        "decimali": 1,
        "frase": "quota di persone tra 20 e 64 anni che lavorano",
        "come_leggerlo": "È il dato più pulito sul lavoro: non dipende da chi cerca o non cerca. L'obiettivo europeo per il 2030 è il 78%.",
        "nota": "Indagine europea sulle forze di lavoro, media annua, fascia 20-64 anni.",
    },
    {
        "id": "pil_abitante",
        "titolo": "PIL per abitante (UE = 100)",
        "dataset": "nama_10r_2gdp",
        "varianti": [
            {"unit": "PPS_HAB_EU27_2020"},
            {"unit": "PPS_EU27_2020_HAB"},
        ],
        "unita": "",
        "decimali": 0,
        "frase": "ricchezza prodotta per abitante, a parità di potere d'acquisto, con la media UE fatta 100",
        "come_leggerlo": "Sopra 100 vuol dire più della media UE, sotto 100 meno. Nelle regioni dove molti lavoratori arrivano da fuori (pendolari) il valore risulta più alto, perché il PIL si conta dove si lavora ma si divide per chi ci abita.",
        "nota": "Conti economici regionali, PIL in standard di potere d'acquisto per abitante, in percentuale della media UE a 27. Dati annuali pubblicati con circa due anni di ritardo.",
    },
]


def _url(dataset, filtri, extra):
    p = [("lang", "en")] + list(filtri.items()) + extra + [("sinceTimePeriod", DA)]
    return API + dataset + "?" + urllib.parse.urlencode(p)


def _serie(js, leggi_jsonstat, tieni):
    out = {}
    for rec in leggi_jsonstat(js):
        g, t = rec.get("geo"), rec.get("time")
        if not g or t is None or not tieni(g):
            continue
        out.setdefault(g, []).append([t, rec["value"], rec["status"]])
    for g in out:
        out[g].sort(key=lambda x: x[0])
        tempi = [x[0] for x in out[g]]
        if len(tempi) != len(set(tempi)):
            raise RuntimeError("risposta ambigua per " + g + ": servono filtri più precisi")
    return out


def scarica_indicatore(ind, scarica_json, leggi_jsonstat):
    errori = []
    dataset_possibili = [ind["dataset"]] + ([ind["alternative_dataset"]] if ind.get("alternative_dataset") else [])
    for ds in dataset_possibili:
        for f in ind["varianti"]:
            try:
                url = _url(ds, f, [("geoLevel", "nuts2")])
                reg = _serie(scarica_json(url), leggi_jsonstat, lambda g: g.startswith("IT") and len(g) == 4)
                if len(reg) < 15:
                    raise RuntimeError(f"solo {len(reg)} regioni italiane nella risposta")
                naz = _serie(scarica_json(_url(ds, f, [("geo", "IT"), ("geo", "EU27_2020")])), leggi_jsonstat,
                             lambda g: g in ("IT", "EU27_2020"))
                anni = sorted({x[0] for s in reg.values() for x in s})
                ultimo = anni[-1]
                coperte = [g for g, s in reg.items() if s[-1][0] == ultimo]
                return {
                    "id": ind["id"], "titolo": ind["titolo"], "unita": ind["unita"], "decimali": ind["decimali"],
                    "frase": ind["frase"], "come_leggerlo": ind["come_leggerlo"], "nota": ind["nota"],
                    "anno": ultimo, "da": anni[0],
                    "valori": {g: s[-1] for g, s in reg.items()},
                    "serie": {g: [[x[0], x[1]] for x in s] for g, s in reg.items()},
                    "italia": [[x[0], x[1]] for x in naz.get("IT", [])],
                    "ue": [[x[0], x[1]] for x in naz.get("EU27_2020", [])],
                    "regioni_ultimo_anno": len(coperte),
                    "fonte": {"nome": "Eurostat (dati regionali trasmessi dall'Istat)", "dataset": ds, "filtri": f,
                              "url": BROWSER.format(ds), "api_url": url},
                }
            except Exception as e:
                errori.append(f"{ds} {f}: {str(e)[:160]}")
    raise RuntimeError(" | ".join(errori))


def confini(scarica_json):
    note = []
    for url in GISCO:
        try:
            gj = scarica_json(url, tentativi=2)
            feats = [f for f in gj.get("features", []) if (f.get("properties") or {}).get("CNTR_CODE") == "IT"]
            if len(feats) < 15:
                note.append(f"{url}: solo {len(feats)} regioni italiane")
                continue
            for f in feats:
                p = f["properties"]
                f["properties"] = {"codice": p.get("NUTS_ID"), "nome": p.get("NAME_LATN") or p.get("NUTS_NAME")}
                f["geometry"]["coordinates"] = _arrotonda(f["geometry"]["coordinates"])
            return {"type": "FeatureCollection", "features": feats}, {"stato": "ok", "url": url, "note": note}
        except Exception as e:
            note.append(f"{url}: {str(e)[:150]}")
    return None, {"stato": "non_disponibile", "note": note}


def _arrotonda(c):
    if isinstance(c, (int, float)):
        return round(c, 3)
    return [_arrotonda(x) for x in c]


def tutto(scarica_json, leggi_jsonstat):
    out, note = [], []
    for ind in INDICATORI:
        try:
            r = scarica_indicatore(ind, scarica_json, leggi_jsonstat)
            out.append(r)
            note.append(f"OK      {ind['id']}: {r['anno']}, {len(r['valori'])} regioni ({r['fonte']['dataset']} {r['fonte']['filtri']})")
        except Exception as e:
            note.append(f"ERRORE  {ind['id']}: {e}")
    return out, note


def nomi_puliti(gj):
    """Nomi brevi per le etichette (es. 'Provincia Autonoma di Bolzano/Bozen' -> 'Bolzano')."""
    nomi = {}
    for f in (gj or {}).get("features", []):
        n = f["properties"]["nome"] or ""
        n = re.sub(r"^Provincia Autonoma di ", "", n)
        n = n.split("/")[0].strip()
        nomi[f["properties"]["codice"]] = n
    return nomi
