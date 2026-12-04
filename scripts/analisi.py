"""
Analisi già pronte sui 27 paesi UE: curva di Phillips, legge di Okun, energia e inflazione.

Regole (scritte anche sul sito):
- si usano solo coppie paese-anno con entrambi i valori presenti;
- un'analisi si pubblica solo con almeno 100 osservazioni e 20 paesi;
- si riportano più specificazioni (pooled, effetti fissi paese, effetti fissi paese e anno)
  con errori standard robusti per paese; il testo parla di associazione, mai di causa.
Ogni analisi produce un CSV e ha un file .do per replicarla in Stata.
"""

import csv
import os

import statistica as st

UE27 = ["IT", "AT", "BE", "BG", "CY", "CZ", "DE", "DK", "EE", "EL", "ES", "FI", "FR", "HR", "HU", "IE",
        "LT", "LU", "LV", "MT", "NL", "PL", "PT", "RO", "SE", "SI", "SK"]
MIN_N, MIN_G = 100, 20

SERIE = {
    "inflazione": [("prc_hicp_ainr", {"coicop18": "TOTAL", "unit": "RCH_A_AVG"}),
                   ("prc_hicp_ainr", {"coicop18": "CP00", "unit": "RCH_A_AVG"}),
                   ("prc_hicp_aind", {"coicop": "CP00", "unit": "RCH_A_AVG"})],
    "disoccupazione": [("une_rt_a", {"age": "Y15-74", "unit": "PC_ACT", "sex": "T"})],
    "pil": [("nama_10_gdp", {"na_item": "B1GQ", "unit": "CLV_PCH_PRE"})],
    "prezzo_luce": [("nrg_pc_204", {"product": "6000", "nrg_cons": "KWH2500-4999", "tax": "I_TAX", "currency": "EUR", "unit": "KWH"}),
                    ("nrg_pc_204", {"nrg_cons": "KWH2500-4999", "tax": "I_TAX", "currency": "EUR"})],
}

ANALISI = [
    {
        "id": "phillips",
        "titolo": "Curva di Phillips: inflazione e disoccupazione",
        "domanda": "Nei paesi e negli anni in cui la disoccupazione è più alta, l'inflazione tende a essere più bassa?",
        "x": "disoccupazione", "y": "inflazione",
        "x_label": "Tasso di disoccupazione (%)", "y_label": "Inflazione media annua (%)",
        "da": 2000,
        "specifiche": [
            ("pooled", "inflazione", "disoccupazione", "Tutti i dati insieme (OLS con costante)"),
            ("fe", "inflazione", "disoccupazione", "Effetti fissi per paese: ogni paese confrontato con sé stesso nel tempo"),
            ("fe2", "inflazione", "disoccupazione", "Effetti fissi per paese e per anno: tolti anche gli shock comuni a tutti i paesi"),
            ("fe", "d_inflazione", "disoccupazione", "Versione «accelerazionista»: variazione dell'inflazione rispetto all'anno prima, effetti fissi per paese"),
        ],
        "principale": 1,
        "avvertenze": [
            "Un'associazione non dimostra che la disoccupazione «causi» l'inflazione o viceversa: entrambe rispondono a shock comuni (energia, politica monetaria, crisi).",
            "Nell'area euro la politica monetaria è unica: le differenze tra paesi riflettono soprattutto fattori nazionali.",
            "La relazione può essere cambiata nel tempo; una stima su tutto il periodo è una media.",
        ],
    },
    {
        "id": "okun",
        "titolo": "Legge di Okun: crescita e disoccupazione",
        "domanda": "Quando il PIL cresce di più, la disoccupazione scende di più?",
        "x": "pil", "y": "d_disoccupazione",
        "x_label": "Crescita del PIL reale (%)", "y_label": "Variazione della disoccupazione (punti)",
        "da": 2000,
        "specifiche": [
            ("pooled", "d_disoccupazione", "pil", "Tutti i dati insieme (OLS con costante)"),
            ("fe", "d_disoccupazione", "pil", "Effetti fissi per paese"),
            ("fe2", "d_disoccupazione", "pil", "Effetti fissi per paese e per anno"),
        ],
        "principale": 1,
        "avvertenze": [
            "Il coefficiente dipende dalle istituzioni del mercato del lavoro (contratti, cassa integrazione, orari): un valore medio può nascondere paesi molto diversi.",
            "Nel 2020 la cassa integrazione e gli strumenti simili hanno tenuto bassa la disoccupazione nonostante il crollo del PIL: anni eccezionali pesano sulla stima.",
        ],
    },
    {
        "id": "energia",
        "titolo": "Energia e inflazione",
        "domanda": "Nei paesi dove il prezzo dell'elettricità per le famiglie è salito di più, l'inflazione è stata più alta?",
        "x": "var_prezzo_luce", "y": "inflazione",
        "x_label": "Variazione annua del prezzo dell'elettricità per le famiglie (%)", "y_label": "Inflazione media annua (%)",
        "da": 2009,
        "specifiche": [
            ("pooled", "inflazione", "var_prezzo_luce", "Tutti i dati insieme (OLS con costante)"),
            ("fe", "inflazione", "var_prezzo_luce", "Effetti fissi per paese"),
            ("fe2", "inflazione", "var_prezzo_luce", "Effetti fissi per paese e per anno: si confrontano i paesi dentro lo stesso anno"),
        ],
        "principale": 2,
        "avvertenze": [
            "L'elettricità entra direttamente nel paniere dell'inflazione: una parte dell'associazione è «meccanica» e non dice nulla degli effetti indiretti.",
            "Il prezzo dell'elettricità è una media semestrale per famiglie con consumi medi; molti paesi nel 2022-2023 hanno introdotto tetti e sussidi che cambiano il prezzo pagato.",
            "Il gas e i carburanti, non inclusi qui, possono spiegare parte delle differenze tra paesi.",
        ],
    },
]


def scarica_serie(prova_variante, chiave, da):
    errori = []
    for dataset, filtri in SERIE[chiave]:
        try:
            r = prova_variante(dataset, filtri, UE27, str(da) if chiave != "prezzo_luce" else f"{da - 1}-S1")
            return r, None
        except Exception as e:
            errori.append(f"{dataset} {filtri}: {str(e)[:150]}")
    return None, errori


def costruisci_righe(prova_variante, note):
    serie = {}
    for k in SERIE:
        r, err = scarica_serie(prova_variante, k, 1999)
        if r is None:
            note.append(f"{k}: non disponibile ({err})")
            continue
        serie[k] = r
        note.append(f"{k}: {r['dataset_usato']} {r['filtri_usati']}")
    righe = {}

    def metti(paese, anno, nome, val):
        righe.setdefault((paese, anno), {"paese": paese, "anno": anno})[nome] = val

    for k in ("inflazione", "disoccupazione", "pil"):
        for paese, s in serie.get(k, {}).get("serie", {}).items():
            for t, v, _ in s:
                if len(t) == 4:
                    metti(paese, int(t), k, v)
    # prezzo elettricità: media dei due semestri, poi variazione annua
    for paese, s in serie.get("prezzo_luce", {}).get("serie", {}).items():
        sem = {}
        for t, v, _ in s:
            if "S" in t and v is not None:
                a, h = t.replace("-", "").split("S")
                sem.setdefault(int(a), {})[h] = v
        medie = {a: (d["1"] + d["2"]) / 2 for a, d in sem.items() if "1" in d and "2" in d}
        for a, m in medie.items():
            if a - 1 in medie and medie[a - 1] > 0:
                metti(paese, a, "var_prezzo_luce", 100 * (m / medie[a - 1] - 1))
                metti(paese, a, "prezzo_luce", m)
    # variazioni annue
    for (paese, anno), r in list(righe.items()):
        prima = righe.get((paese, anno - 1), {})
        if r.get("inflazione") is not None and prima.get("inflazione") is not None:
            r["d_inflazione"] = r["inflazione"] - prima["inflazione"]
        if r.get("disoccupazione") is not None and prima.get("disoccupazione") is not None:
            r["d_disoccupazione"] = r["disoccupazione"] - prima["disoccupazione"]
    return sorted(righe.values(), key=lambda r: (r["paese"], r["anno"]))


def esegui(prova_variante, cartella_dati):
    note = []
    righe = costruisci_righe(prova_variante, note)
    risultati = []
    for a in ANALISI:
        sel = [r for r in righe if r["anno"] >= a["da"]]
        voce = {k: a[k] for k in ("id", "titolo", "domanda", "x", "y", "x_label", "y_label", "principale", "avvertenze")}
        voce["csv"] = f"data/analisi_{a['id']}.csv"
        voce["do"] = f"analisi/{a['id']}.do"
        voce["specifiche"] = []
        completi = [r for r in sel if r.get(a["x"]) is not None and r.get(a["y"]) is not None]
        G = len({r["paese"] for r in completi})
        if len(completi) < MIN_N or G < MIN_G:
            voce["stato"] = "dati_insufficienti"
            voce["motivo"] = f"{len(completi)} osservazioni complete da {G} paesi (servono almeno {MIN_N} e {MIN_G})"
            risultati.append(voce)
            print(f"Analisi {a['id']}: dati insufficienti ({voce['motivo']})")
            continue
        for modello, y, x, descr in a["specifiche"]:
            try:
                r = st.regressione(sel, y, x, modello=modello)
                voce["specifiche"].append({"modello": modello, "y": y, "x": x, "descrizione": descr, "risultato": r})
            except Exception as e:
                voce["specifiche"].append({"modello": modello, "y": y, "x": x, "descrizione": descr, "errore": str(e)})
        voce["italia"] = st.ols_semplice([r for r in sel if r["paese"] == "IT"], a["y"], a["x"])
        voce["punti"] = [[r["paese"], r["anno"], round(r[a["x"]], 3), round(r[a["y"]], 3)] for r in completi]
        voce["stato"] = "ok"
        p = voce["specifiche"][a["principale"]].get("risultato", {})
        print(f"Analisi {a['id']}: N={p.get('n')} paesi={p.get('cluster')} coef={p.get('coef', float('nan')):.3f} "
              f"se={p.get('se', float('nan')):.3f} p={p.get('p', float('nan')):.3f}")
        # CSV per Stata
        colonne = ["paese", "anno", a["x"], a["y"]] + [c for c in ("d_inflazione",) if c not in (a["x"], a["y"]) and a["id"] == "phillips"]
        with open(os.path.join(cartella_dati, f"analisi_{a['id']}.csv"), "w", newline="", encoding="utf-8") as f:
            w = csv.writer(f)
            w.writerow(colonne)
            for r in sel:
                if any(r.get(c) is not None for c in colonne[2:]):
                    w.writerow([r.get(c, "") if r.get(c) is not None else "" for c in colonne])
        risultati.append(voce)
    for n in note:
        print("        " + n)
    return {"analisi": risultati, "note": note, "regole": {"min_osservazioni": MIN_N, "min_paesi": MIN_G}}
