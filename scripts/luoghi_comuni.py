"""
Luoghi comuni messi alla prova dei dati.

Il verdetto e la spiegazione li scrive una persona (data/manuale.json, chiave "luoghi_comuni").
Qui si fanno solo i CONTI, ogni notte, con i dati appena scaricati:
- i numeri citati nel testo (segnaposto tipo {it_valore}) si aggiornano da soli;
- per ogni scheda c'è un controllo della «premessa» su cui poggia il verdetto:
  se i nuovi dati la smentiscono, la scheda viene segnata «verdetto da rivedere»
  invece di continuare a mostrare un verdetto che potrebbe non essere più vero.
"""

NOMI = {"AT": "Austria", "BE": "Belgio", "BG": "Bulgaria", "CY": "Cipro", "CZ": "Cechia", "DE": "Germania", "DK": "Danimarca",
        "EE": "Estonia", "EL": "Grecia", "ES": "Spagna", "FI": "Finlandia", "FR": "Francia", "HR": "Croazia", "HU": "Ungheria",
        "IE": "Irlanda", "IT": "Italia", "LT": "Lituania", "LU": "Lussemburgo", "LV": "Lettonia", "MT": "Malta", "NL": "Paesi Bassi",
        "PL": "Polonia", "PT": "Portogallo", "RO": "Romania", "SE": "Svezia", "SI": "Slovenia", "SK": "Slovacchia"}


def it(x, d=1):
    s = f"{x:,.{d}f}"
    return s.replace(",", "X").replace(".", ",").replace("X", ".")


def _indicatore(dati, ident):
    for i in dati.get("indicatori", []):
        if i.get("id") == ident:
            return i
    raise KeyError(f"indicatore {ident} assente")


def debito_ue(dati):
    e = dati["europa"]["debito"]
    righe = sorted(((v[1], c, v[0]) for c, v in e["valori"].items() if c in NOMI and v and v[1] is not None), reverse=True)
    if len(righe) < 20:
        raise ValueError(f"solo {len(righe)} paesi")
    pos = next(i for i, r in enumerate(righe, 1) if r[1] == "IT")
    primo = righe[0]
    it_val = next(r for r in righe if r[1] == "IT")
    return {
        "valori": {"it_valore": it(it_val[0]), "it_pos": str(pos), "n_paesi": str(len(righe)), "primo_nome": NOMI[primo[1]],
                   "primo_valore": it(primo[0]), "anno": it_val[2]},
        "premessa": pos != 1,
        "grafico": {"tipo": "barre", "unita": "% del PIL", "evidenzia": "Italia",
                    "barre": [[NOMI[c], round(v, 1)] for v, c, _ in righe[:10]]},
        "fonte": "Eurostat, gov_10dd_edpt1 (debito pubblico in % del PIL)",
    }


def _media_annua(serie, anno):
    v = [x[1] for x in serie if x[0].startswith(anno) and x[1] is not None]
    return sum(v) / len(v) if len(v) == 12 else None


def stipendi_reali(dati):
    st = _indicatore(dati, "stipendio_netto")["serie"]["IT"]
    ip = _indicatore(dati, "indice_prezzi")["serie"]["IT"]
    righe = []
    for anno, val, *_ in st:
        p = _media_annua(ip, anno)
        if val is not None and p is not None:
            righe.append((anno, val, p))
    if len(righe) < 8:
        raise ValueError("serie troppo corta")
    p_fin = righe[-1][2]
    reali = [(a, v, v * p_fin / p) for a, v, p in righe]
    a0, n0, r0 = reali[0]
    a1, n1, r1 = reali[-1]
    var = 100 * (r1 / r0 - 1)
    return {
        "valori": {"anno0": a0, "anno1": a1, "nominale0": it(n0, 0), "nominale1": it(n1, 0), "reale0": it(r0, 0),
                   "reale1": it(r1, 0), "var_reale": it(var), "var_nominale": it(100 * (n1 / n0 - 1)),
                   "min_reale": it(min(r for *_, r in reali), 0), "max_reale": it(max(r for *_, r in reali), 0)},
        "premessa": abs(var) < 10,
        "grafico": {"tipo": "linee", "unita": "euro l'anno", "linee": [
            {"nome": f"Stipendio netto a prezzi {a1}", "punti": [[a, round(r)] for a, _, r in reali]},
            {"nome": "Stipendio netto in euro dell'epoca", "punti": [[a, round(v)] for a, v, _ in reali]}]},
        "fonte": "Eurostat, earn_nt_netft (lavoratore single senza figli, 100% del salario medio) e prc_hicp_minr (indice dei prezzi)",
    }


def affitti_vs_prezzi(dati):
    af = {x[0]: x[1] for x in _indicatore(dati, "affitti")["serie"]["IT"]}
    pr = {x[0]: x[1] for x in _indicatore(dati, "inflazione")["serie"]["IT"]}
    anni = sorted({int(k[:4]) for k in af if k.endswith("-12") and k in pr})
    if len(anni) < 3:
        raise ValueError("pochi anni completi")
    a0, a1 = anni[0], anni[-1]
    ca = cp = 100.0
    linee_a, linee_p = [[str(a0), 100.0]], [[str(a0), 100.0]]
    for y in range(a0 + 1, a1 + 1):
        ca *= 1 + af[f"{y}-12"] / 100
        cp *= 1 + pr[f"{y}-12"] / 100
        linee_a.append([str(y), round(ca, 1)])
        linee_p.append([str(y), round(cp, 1)])
    return {
        "valori": {"anno0": str(a0), "anno1": str(a1), "affitti_var": it(ca - 100), "prezzi_var": it(cp - 100)},
        "premessa": ca < cp,
        "grafico": {"tipo": "linee", "unita": f"indice, dicembre {a0} = 100", "linee": [
            {"nome": "Affitti pagati (Italia)", "punti": linee_a}, {"nome": "Tutti i prezzi (Italia)", "punti": linee_p}]},
        "fonte": "Eurostat, prc_hicp_minr: affitti effettivi (CP041) e indice generale; variazioni da dicembre a dicembre",
    }


CALCOLI = {"debito_ue": debito_ue, "stipendi_reali": stipendi_reali, "affitti_vs_prezzi": affitti_vs_prezzi}


def calcola(dati):
    out = {}
    for k, f in CALCOLI.items():
        try:
            out[k] = dict(f(dati), stato="ok")
        except Exception as e:
            out[k] = {"stato": "non_disponibile", "errore": str(e)[:200]}
        print(f"Luogo comune {k}: {out[k]['stato']}" + (f" · premessa {'ok' if out[k].get('premessa') else 'DA RIVEDERE'}" if out[k]['stato'] == 'ok' else f" ({out[k]['errore']})"))
    return out
