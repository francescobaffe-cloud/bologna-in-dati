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
    {
        "id": "disoccupazione_giovani",
        "titolo": "Disoccupazione giovanile (15-24 anni)",
        "dataset": "lfst_r_lfu3rt",
        "varianti": [
            {"sex": "T", "age": "Y15-24", "isced11": "TOTAL", "unit": "PC"},
            {"sex": "T", "age": "Y15-24", "unit": "PC"},
        ],
        "unita": "%",
        "decimali": 1,
        "frase": "giovani tra 15 e 24 anni che cercano lavoro senza trovarlo, su quelli che lavorano o lo cercano",
        "come_leggerlo": "Chi studia e non cerca lavoro non entra nel calcolo: non vuol dire che quella quota di tutti i giovani sia disoccupata.",
        "nota": "Indagine europea sulle forze di lavoro, media annua. Nelle regioni piccole le stime sui giovani sono meno precise: Eurostat le segnala.",
    },
    {
        "id": "occupazione_donne",
        "titolo": "Occupazione femminile 20-64 anni",
        "dataset": "lfst_r_lfe2emprtn",
        "varianti": [
            {"sex": "F", "age": "Y20-64", "unit": "PC"},
            {"sex": "F", "age": "Y20-64", "citizen": "TOTAL", "unit": "PC"},
        ],
        "alternative_dataset": "lfst_r_lfe2emprt",
        "unita": "%",
        "decimali": 1,
        "frase": "quota di donne tra 20 e 64 anni che lavorano",
        "come_leggerlo": "Confrontalo con il tasso di occupazione totale: la differenza misura quanto le donne lavorano meno della media della regione.",
        "nota": "Indagine europea sulle forze di lavoro, media annua, donne tra 20 e 64 anni.",
    },
    {
        "id": "neet",
        "titolo": "Giovani che non studiano e non lavorano (NEET)",
        "dataset": "edat_lfse_22",
        "varianti": [
            {"sex": "T", "age": "Y15-29", "unit": "PC"},
            {"sex": "T", "age": "Y15-29", "training": "NO_FE_NO_NFE", "wstatus": "NEMP", "unit": "PC"},
        ],
        "unita": "%",
        "decimali": 1,
        "frase": "giovani tra 15 e 29 anni che non lavorano e non sono in istruzione o formazione",
        "come_leggerlo": "L'obiettivo europeo per il 2030 è scendere sotto il 9%.",
        "nota": "Indagine europea sulle forze di lavoro, media annua, fascia 15-29 anni.",
    },
    {
        "id": "abbandono_scolastico",
        "titolo": "Abbandono scolastico precoce",
        "dataset": "edat_lfse_16",
        "varianti": [
            {"sex": "T", "unit": "PC"},
            {"sex": "T", "age": "Y18-24", "unit": "PC"},
            {"sex": "T", "wstatus": "POP", "unit": "PC"},
        ],
        "unita": "%",
        "decimali": 1,
        "frase": "giovani tra 18 e 24 anni con al massimo la licenza media e non più in istruzione o formazione",
        "come_leggerlo": "L'obiettivo europeo per il 2030 è scendere sotto il 9%. Nelle regioni piccole il dato oscilla molto da un anno all'altro.",
        "nota": "Indagine europea sulle forze di lavoro, media annua, fascia 18-24 anni.",
    },
    {
        "id": "laureati",
        "titolo": "Laureati tra 25 e 34 anni",
        "dataset": "edat_lfse_04",
        "varianti": [
            {"sex": "T", "age": "Y25-34", "isced11": "ED5-8", "unit": "PC"},
            {"sex": "T", "age": "Y25-64", "isced11": "ED5-8", "unit": "PC"},
        ],
        "unita": "%",
        "decimali": 1,
        "frase": "quota di persone che hanno un titolo terziario (laurea, ITS o superiore)",
        "come_leggerlo": "L'obiettivo europeo per il 2030 è il 45% tra i 25 e i 34 anni. Conta dove la persona vive, non dove ha studiato.",
        "nota": "Indagine europea sulle forze di lavoro, media annua; titoli di livello ISCED 5-8.",
    },
    {
        "id": "poverta",
        "titolo": "Rischio di povertà o esclusione sociale",
        "dataset": "ilc_peps11n",
        "varianti": [
            {"unit": "PC"},
            {"unit": "PC", "age": "TOTAL", "sex": "T"},
        ],
        "unita": "%",
        "decimali": 1,
        "frase": "persone a rischio di povertà, in grave deprivazione o in famiglie con pochissimo lavoro",
        "come_leggerlo": "È lo stesso indicatore europeo della pagina Italia, calcolato per regione. Il reddito si riferisce all'anno prima dell'indagine.",
        "nota": "Indagine europea sui redditi e le condizioni di vita (EU-SILC), dati regionali.",
    },
    {
        "id": "speranza_vita",
        "titolo": "Speranza di vita alla nascita",
        "dataset": "demo_r_mlifexp",
        "varianti": [
            {"sex": "T", "age": "Y_LT1", "unit": "YR"},
            {"sex": "T", "age": "Y_LT1"},
        ],
        "unita": "anni",
        "decimali": 1,
        "frase": "anni che vivrebbe in media un neonato con i rischi di morte di quell'anno nella regione",
        "come_leggerlo": "È una misura della mortalità di quell'anno, non una previsione: un anno con molti decessi la abbassa. Confronta la regione con l'Italia e la media UE nel grafico.",
        "nota": "Statistiche demografiche Eurostat, tavole di mortalità regionali.",
    },
    {
        "id": "reddito_famiglie",
        "titolo": "Reddito disponibile delle famiglie per abitante",
        "dataset": "nama_10r_2hhinc",
        "varianti": [
            {"unit": "PPS_EU27_2020_HAB", "na_item": "B6N", "direct": "BAL"},
            {"unit": "PPS_EU27_2020_HAB", "na_item": "B6N"},
            {"unit": "EUR_HAB", "na_item": "B6N", "direct": "BAL"},
        ],
        "unita": "PPS per abitante",
        "decimali": 0,
        "frase": "reddito netto delle famiglie (dopo tasse e trasferimenti) diviso per gli abitanti, a parità di potere d'acquisto",
        "come_leggerlo": "A differenza del PIL per abitante conta il reddito di chi vive nella regione, ovunque lavori. È una media: non dice come il reddito è distribuito.",
        "nota": "Conti economici regionali, reddito disponibile netto delle famiglie in standard di potere d'acquisto (PPS) per abitante.",
    },
    {
        "id": "disoccupazione_lunga",
        "titolo": "Disoccupazione di lunga durata",
        "dataset": "lfst_r_lfu2ltu",
        "varianti": [
            {
                "sex": "T",
                "age": "Y15-74",
                "isced11": "TOTAL",
                "unit": "PC_ACT"
            },
            {
                "sex": "T",
                "age": "Y15-74",
                "unit": "PC_ACT"
            }
        ],
        "unita": "%",
        "decimali": 1,
        "frase": "persone che cercano lavoro da almeno 12 mesi, sul totale di chi lavora o lo cerca",
        "come_leggerlo": "È la parte più difficile della disoccupazione: chi resta a lungo senza lavoro ha più difficoltà a rientrare.",
        "nota": "Indagine europea sulle forze di lavoro, media annua, 15-74 anni."
    },
    {
        "id": "formazione_adulti",
        "titolo": "Adulti in formazione",
        "dataset": "trng_lfse_04",
        "varianti": [
            {
                "sex": "T",
                "age": "Y25-64",
                "unit": "PC"
            }
        ],
        "unita": "%",
        "decimali": 1,
        "frase": "persone tra 25 e 64 anni che hanno seguito un corso o un'attività di formazione nelle ultime 4 settimane",
        "come_leggerlo": "Misura l'apprendimento durante la vita adulta, non i titoli di studio.",
        "nota": "Indagine europea sulle forze di lavoro, periodo di riferimento: le 4 settimane prima dell'intervista."
    },
    {
        "id": "ricerca_sviluppo",
        "titolo": "Spesa in ricerca e sviluppo",
        "dataset": "rd_e_gerdreg",
        "varianti": [
            {
                "sectperf": "TOTAL",
                "unit": "PC_GDP"
            }
        ],
        "unita": "% del PIL",
        "decimali": 2,
        "frase": "spesa in ricerca e sviluppo di imprese, enti pubblici, università e non profit, in rapporto al PIL della regione",
        "come_leggerlo": "L'obiettivo europeo di lungo periodo è il 3% del PIL. Conta dove si fa la ricerca, non chi la paga.",
        "nota": "Statistiche su ricerca e sviluppo, dati regionali; alcuni anni possono mancare."
    },
    {
        "id": "popolazione",
        "titolo": "Popolazione residente",
        "dataset": "demo_r_gind3",
        "varianti": [
            {
                "indic_de": "JAN"
            }
        ],
        "totale": True,
        "unita": "abitanti",
        "decimali": 0,
        "frase": "persone residenti al 1° gennaio",
        "come_leggerlo": "È un totale: dice quante persone vivono nella regione, non come si vive. Per confrontare regioni grandi e piccole servono i dati per abitante.",
        "nota": "Statistiche demografiche Eurostat, popolazione al 1° gennaio (indicatore JAN). Senza confronto con Italia e media UE, perché è un totale."
    },
    {
        "id": "densita",
        "titolo": "Densità di popolazione",
        "dataset": "demo_r_d3dens",
        "varianti": [
            {
                "unit": "PER_KM2"
            }
        ],
        "unita": "abitanti per km²",
        "decimali": 0,
        "frase": "abitanti per chilometro quadrato",
        "come_leggerlo": "Dipende molto dalla geografia: le regioni con molte montagne hanno densità più basse.",
        "nota": "Statistiche demografiche Eurostat, popolazione media e superficie della regione."
    },
    {
        "id": "natalita",
        "titolo": "Natalità",
        "dataset": "demo_r_gind3",
        "varianti": [
            {
                "indic_de": "GBIRTHRT"
            }
        ],
        "unita": "nati ogni 1.000 abitanti",
        "decimali": 1,
        "frase": "bambini nati vivi in un anno ogni 1.000 abitanti",
        "come_leggerlo": "È un tasso grezzo: dipende anche da quante persone sono nell'età per avere figli.",
        "nota": "Statistiche demografiche Eurostat, indicatori regionali."
    },
    {
        "id": "medici",
        "titolo": "Medici",
        "dataset": "hlth_rs_physreg",
        "varianti": [
            {
                "unit": "P_HTHAB"
            },
            {
                "unit": "P_HTHAB",
                "isco08": "OC221"
            }
        ],
        "unita": "ogni 100.000 abitanti",
        "decimali": 0,
        "frase": "medici ogni 100.000 abitanti",
        "come_leggerlo": "Conta i medici dove lavorano; non dice come sono distribuiti tra ospedali e medicina di base.",
        "nota": "Statistiche sulle risorse sanitarie, dati regionali trasmessi dall'Istat."
    },
    {
        "id": "banda_larga",
        "titolo": "Famiglie con banda larga",
        "dataset": "isoc_r_broad_h",
        "varianti": [
            {
                "unit": "PC_HH"
            },
            {
                "unit": "PC_HH",
                "indic_is": "H_BROAD"
            }
        ],
        "unita": "%",
        "decimali": 0,
        "frase": "famiglie con un accesso a internet a banda larga",
        "come_leggerlo": "Misura l'accesso da casa, non la velocità della connessione. Eurostat ha smesso di aggiornare questa tabella regionale: l'ultimo anno è il 2021. Per un dato più recente vedi «Famiglie con internet a casa».",
        "nota": "Indagine europea sull'uso delle tecnologie digitali nelle famiglie, dati regionali. Tabella non più aggiornata dalla fonte (ultimo anno 2021)."
    },
    {
        "id": "internet_casa",
        "titolo": "Famiglie con internet a casa",
        "dataset": "isoc_r_iacc_h",
        "varianti": [
            {
                "unit": "PC_HH"
            }
        ],
        "unita": "%",
        "decimali": 0,
        "frase": "famiglie con accesso a internet da casa",
        "come_leggerlo": "Conta le famiglie che possono collegarsi a internet da casa, con qualsiasi tipo di connessione: è una misura diversa dalla banda larga e non va confrontata con quella.",
        "nota": "Indagine europea sull'uso delle tecnologie digitali nelle famiglie, dati regionali."
    },
    {
        "id": "auto",
        "titolo": "Auto per abitante",
        "dataset": "tran_r_vehst",
        "varianti": [
            {
                "vehicle": "CAR",
                "unit": "P_THAB"
            }
        ],
        "unita": "ogni 1.000 abitanti",
        "decimali": 0,
        "frase": "automobili immatricolate ogni 1.000 abitanti",
        "come_leggerlo": "Attenzione: le auto si contano dove sono immatricolate, e le flotte di noleggio possono alzare molto il dato di alcune aree.",
        "nota": "Statistiche Eurostat sui veicoli registrati, dati regionali."
    },
    {
        "id": "morti_strada",
        "titolo": "Morti in incidenti stradali",
        "dataset": "tran_r_acci",
        "varianti": [
            {
                "victim": "KIL",
                "unit": "P_MHAB"
            }
        ],
        "unita": "ogni milione di abitanti",
        "decimali": 0,
        "frase": "persone morte entro 30 giorni da un incidente stradale, ogni milione di abitanti",
        "come_leggerlo": "Nelle regioni piccole il dato cambia molto da un anno all'altro.",
        "nota": "Statistiche Eurostat sugli incidenti stradali, dati regionali."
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
                # un totale (es. popolazione) non si confronta con il totale nazionale o europeo
                naz = {} if ind.get("totale") else _serie(scarica_json(_url(ds, f, [("geo", "IT"), ("geo", "EU27_2020")])), leggi_jsonstat,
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
