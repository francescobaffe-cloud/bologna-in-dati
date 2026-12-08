"""Schede della pagina Bologna (linea M2): serie storiche della città.

Due fonti pubbliche, scelte a mano (niente ricerca automatica per parole):
- Eurostat, statistiche delle città (Urban Audit): Bologna = IT009C, più le altre grandi città
  italiane per le classifiche. Milano, Napoli e Catania sono «greater city» (area allargata):
  compaiono con l'asterisco, non entrano nella mediana e si tolgono negli anni in cui
  i confini cambiano (variazione dei residenti oltre il 3% in un anno).
- Comune di Bologna, portale open data (API Opendatasoft v2.1): somme e medie per anno
  calcolate dal portale stesso.
Se una scheda non si scarica, resta quella del giorno prima (stato «non_aggiornato»).
"""
import re
import urllib.parse

import bologna

EUROSTAT = "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/"
DATABROWSER = "https://ec.europa.eu/eurostat/databrowser/view/{}/default/table?lang=it"
COMUNE = bologna.BASE + "/catalog/datasets/"
PORTALE = bologna.PORTALE

BO = "IT009C"
CITTA = {"IT001C": "Roma", "IT002C": "Milano", "IT003C": "Napoli", "IT004C": "Torino", "IT005C": "Palermo",
         "IT006C": "Genova", "IT007C": "Firenze", "IT008C": "Bari", "IT009C": "Bologna", "IT010C": "Catania",
         "IT011C": "Venezia", "IT012C": "Verona"}
ALLARGATE = {"IT002C", "IT003C", "IT010C"}

# id, sezione, titolo, tabella, indicatore, unità, decimali, classifica
URBAN = [
    ("residenti", "Popolazione", "Residenti", "urb_cpop1", "DE1001V", "abitanti", 0, False),
    ("variazione_residenti", "Popolazione", "Variazione dei residenti in un anno", "urb_cpopstr", "DE1061I", "%", 1, True),
    ("stranieri", "Popolazione", "Residenti stranieri", "urb_cpopcb", "DE2007I", "%", 1, True),
    ("eta_mediana", "Popolazione", "Età mediana", "urb_cpopstr", "DE1073V", "anni", 0, True),
    ("natalita", "Nascite e morti", "Nati ogni 1000 abitanti", "urb_cfermor", "SA2007I", "per 1000 abitanti", 1, True),
    ("mortalita", "Nascite e morti", "Morti ogni 1000 abitanti", "urb_cfermor", "SA2029I", "per 1000 abitanti", 1, True),
    ("disoccupazione", "Lavoro e prezzi", "Disoccupazione", "urb_clma", "EC1020I", "%", 1, True),
    ("posti_lavoro", "Lavoro e prezzi", "Posti di lavoro in città", "urb_clma", "EC2020V", "posti di lavoro", 0, False),
    ("pernottamenti", "Turismo", "Notti dei turisti", "urb_ctour", "CR2001V", "notti in un anno", 0, False),
    ("auto", "Auto e strade", "Auto ogni 1000 abitanti", "urb_ctran", "TT1057I", "auto", 0, True),
    ("morti_strade", "Auto e strade", "Morti sulle strade ogni 10.000 abitanti", "urb_ctran", "TT1060I", "per 10.000 abitanti", 2, True),
]


def jsonstat_serie(j):
    """Da una risposta JSON-stat di Eurostat con dimensioni (… cities, time): {città: [[anno, valore], …]}."""
    ids, sz = j["id"], j["size"]
    passo, s = [0] * len(ids), 1
    for k in range(len(ids) - 1, -1, -1):
        passo[k] = s
        s *= sz[k]
    ic, it = ids.index("cities"), ids.index("time")
    citta = j["dimension"]["cities"]["category"]["index"]
    tempi = j["dimension"]["time"]["category"]["index"]
    val = j.get("value", {})
    out = {}
    for c, ci in citta.items():
        righe = []
        for t, ti in sorted(tempi.items(), key=lambda x: x[1]):
            v = val.get(str(ci * passo[ic] + ti * passo[it]))
            if v is not None:
                righe.append([t, v])
        out[c] = righe
    return out


def _mediana(xs):
    xs = sorted(xs)
    n = len(xs)
    return xs[n // 2] if n % 2 else (xs[n // 2 - 1] + xs[n // 2]) / 2


def salti_confine(var_res):
    """Anni in cui una città «allargata» ha cambiato confini: variazione dei residenti oltre il 3%."""
    salti = {}
    for c, righe in var_res.items():
        salti[c] = {r[0] for r in righe if abs(r[1]) > 3}
    return salti


def classifica(serie_citta, anno, salti):
    """Valori dell'anno per tutte le città; le allargate solo se quell'anno non hanno cambiato confini."""
    valori = {}
    for c, righe in serie_citta.items():
        r = [x for x in righe if x[0] == anno]
        if not r or (c in ALLARGATE and anno in salti.get(c, set())):
            continue
        valori[CITTA.get(c, c)] = {"v": r[0][1], "allargata": c in ALLARGATE}
    misurate = [x["v"] for x in valori.values() if not x["allargata"]]
    return {"anno": anno, "valori": valori, "mediana": _mediana(misurate) if len(misurate) >= 3 else None,
            "n_mediana": len(misurate)}


def schede_eurostat(scarica_json):
    q = "&".join("cities=" + c for c in CITTA)
    risposte = {}
    for _id, _s, _t, tab, cod, *_ in URBAN + [("x", "", "", "urb_cpopstr", "DE1061I", "", 0, False)]:
        if (tab, cod) not in risposte:
            try:
                risposte[(tab, cod)] = jsonstat_serie(scarica_json(f"{EUROSTAT}{tab}?indic_ur={cod}&{q}", tentativi=2, attesa=5))
            except Exception as e:
                risposte[(tab, cod)] = e
    var = risposte[("urb_cpopstr", "DE1061I")]
    salti = salti_confine(var) if isinstance(var, dict) else {}
    out = []
    for id_, sez, tit, tab, cod, uni, dec, cl in URBAN:
        r = risposte[(tab, cod)]
        voce = {"id": id_, "sezione": sez, "titolo": tit, "unita": uni, "decimali": dec,
                "fonte": {"nome": "Eurostat, statistiche delle città (Urban Audit)", "tabella": tab, "codice": cod,
                          "url": DATABROWSER.format(tab), "api": f"{EUROSTAT}{tab}?indic_ur={cod}&cities={BO}"}}
        if isinstance(r, Exception) or len(r.get(BO, [])) < 2:
            voce.update({"stato": "errore", "errore": str(r)[:300] if isinstance(r, Exception) else "serie di Bologna vuota"})
        else:
            voce.update({"stato": "ok", "serie": r[BO]})
            if cl:
                voce["citta"] = classifica(r, r[BO][-1][0], salti)
        out.append(voce)
    return out


# ---------------------------------------------------------------- Comune di Bologna
def _anno(riga, chiave):
    """Il portale a volte restituisce il raggruppamento come «year(campo)» anche se gli si dà un alias."""
    v = riga.get(chiave)
    if v is None:
        v = next((x for k, x in riga.items() if k.startswith("year(")), None)
    return str(v)[:4] if v is not None else None


def _per_anno(scarica_json, ds, campo_anno, select, where=None):
    righe = bologna.aggrega(scarica_json, ds, f"year({campo_anno}) as anno, " + select, group_by=f"year({campo_anno})", where=where)
    return sorted((r for r in righe if _anno(r, "anno")), key=lambda r: _anno(r, "anno"))


def _voce(id_, sez, tit, uni, dec, ds, serie, **extra):
    v = {"id": id_, "sezione": sez, "titolo": tit, "unita": uni, "decimali": dec, "stato": "ok", "serie": serie,
         "fonte": {"nome": "Comune di Bologna, open data", "tabella": ds, "url": PORTALE.format(ds)}}
    v.update(extra)
    return v


def _mensili_in_anni(righe, campo):
    """Somma per anno dei valori mensili (periodo «AAAA-MM»), solo anni con 12 mesi."""
    g = {}
    for r in righe:
        p, v = str(r.get("periodo", ""))[:7], r.get(campo)
        if re.fullmatch(r"\d{4}-\d{2}", p) and v is not None:
            g.setdefault(p[:4], {})[p] = v
    return [[a, sum(m.values())] for a, m in sorted(g.items()) if len(m) == 12]


def _tutte(scarica_json, ds, select):
    par = urllib.parse.urlencode({"select": select})
    return scarica_json(f"{COMUNE}{ds}/exports/json?{par}", tentativi=2, attesa=5)


def schede_comune(scarica_json):
    out, err = [], {}

    def prova(nome, f):
        try:
            r = f()
            if r:
                out.extend(r if isinstance(r, list) else [r])
            else:
                err[nome] = "nessun dato"
        except Exception as e:
            err[nome] = str(e)[:300]

    def redditi():
        r = _per_anno(scarica_json, "redditi-per-area-statistica", "anno_reddito",
                      "sum(reddito_imponibile_ai_fini_irpef) as r, sum(n_contribuenti) as n")
        s = [[_anno(x, "anno"), round(x["r"] / x["n"])] for x in r if x.get("n")]
        return _voce("reddito_medio", "Redditi", "Reddito medio per contribuente", "euro", 0, "redditi-per-area-statistica", s,
                     nota="Reddito imponibile Irpef diviso per il numero di contribuenti, somma di tutte le aree statistiche (calcolo del sito). Anno = anno dei redditi.") if len(s) > 1 else None

    def inflazione():
        r = _tutte(scarica_json, "inflazione", "data,inflazione_bologna,inflazione_nazionale")
        r = sorted((x for x in r if x.get("inflazione_bologna") is not None), key=lambda x: str(x["data"]))
        s = [[str(x["data"])[:7], x["inflazione_bologna"]] for x in r]
        it = [[str(x["data"])[:7], x["inflazione_nazionale"]] for x in r if x.get("inflazione_nazionale") is not None]
        return _voce("inflazione", "Lavoro e prezzi", "Inflazione a Bologna", "%", 1, "inflazione", s, italia=it) if len(s) > 1 else None

    def trasporto():
        r = _tutte(scarica_json, "tpl_validazioni_km", "periodo,validazioni_urbano_bologna,km_urbano_bologna")
        s = _mensili_in_anni(r, "validazioni_urbano_bologna")
        k = _mensili_in_anni(r, "km_urbano_bologna")
        v = []
        if len(s) > 1:
            v.append(_voce("validazioni_bus", "Trasporto pubblico", "Viaggi sui bus urbani", "validazioni in un anno", 0, "tpl_validazioni_km", s,
                           nota="Somma delle validazioni mensili della rete urbana di Bologna; solo anni con tutti i 12 mesi."))
        if len(k) > 1:
            v.append(_voce("km_bus", "Trasporto pubblico", "Chilometri percorsi dai bus urbani", "km in un anno", 0, "tpl_validazioni_km", k,
                           nota="Somma dei km mensili della rete urbana di Bologna; solo anni con tutti i 12 mesi."))
        b = _mensili_in_anni(_tutte(scarica_json, "bike_noleggi", "periodo,numero_noleggi_muscolari_e_bike"), "numero_noleggi_muscolari_e_bike")
        if len(b) > 1:
            v.append(_voce("bike_sharing", "Trasporto pubblico", "Noleggi del bike sharing", "noleggi in un anno", 0, "bike_noleggi", b,
                           nota="Somma dei noleggi mensili (bici muscolari ed elettriche); solo anni con tutti i 12 mesi."))
        return v

    def incidenti():
        r = _per_anno(scarica_json, "incidenti_new", "anno", "sum(n_incident) as i, sum(totale_fer) as f, sum(totale_mor) as m")
        v = []
        for k, id_, tit, uni in (("i", "incidenti", "Incidenti stradali", "incidenti in un anno"), ("f", "feriti_strade", "Feriti negli incidenti", "feriti in un anno")):
            s = [[_anno(x, "anno"), x[k]] for x in r if x.get(k) is not None]
            if len(s) > 1:
                v.append(_voce(id_, "Auto e strade", tit, uni, 0, "incidenti_new", s, nota="Somma delle zone della città calcolata dal portale del Comune."))
        return v

    def rifiuti():
        v = []
        r = _tutte(scarica_json, "indicatori-raccolta-differenziata", "*")
        r = sorted((x for x in r if x.get("raccolta_differenziata_incidenza_sulla_produzione_totale_rsu") is not None), key=lambda x: str(x["anno"]))
        s = [[str(x["anno"])[:4], x["raccolta_differenziata_incidenza_sulla_produzione_totale_rsu"]] for x in r]
        if len(s) > 1:
            ult = r[-1]
            q = {k.replace("raccolta_differenziata_", "").replace("_", " ").title(): ult[k] for k in ult
                 if k.startswith("raccolta_differenziata_") and k != "raccolta_differenziata_incidenza_sulla_produzione_totale_rsu" and ult[k] is not None}
            v.append(_voce("differenziata", "Rifiuti", "Raccolta differenziata", "%", 1, "indicatori-raccolta-differenziata", s,
                           per_quartiere={"anno": s[-1][0], "valori": q}))
        r = _tutte(scarica_json, "indicatori-rifiuti-urbani", "anno,kilogrami_per_abitante")
        s = sorted([[str(x["anno"])[:4], round(x["kilogrami_per_abitante"], 1)] for x in r if x.get("kilogrami_per_abitante") is not None])
        if len(s) > 1:
            v.append(_voce("rifiuti_abitante", "Rifiuti", "Rifiuti urbani per abitante", "kg in un anno", 0, "indicatori-rifiuti-urbani", s))
        return v

    def clima():
        r = _per_anno(scarica_json, "temperature_bologna", "date", "avg(avg) as t, count(*) as n")
        s = [[_anno(x, "anno"), round(x["t"], 1)] for x in r if x.get("n", 0) >= 365 and x.get("t") is not None]
        return _voce("temperatura", "Clima", "Temperatura media dell'anno", "°C", 1, "temperature_bologna", s,
                     nota="Media delle temperature medie giornaliere pubblicate dal Comune; solo anni con tutti i giorni.") if len(s) > 1 else None

    prova("redditi", redditi)
    prova("inflazione", inflazione)
    prova("trasporto", trasporto)
    prova("incidenti", incidenti)
    prova("rifiuti", rifiuti)
    prova("clima", clima)
    return out, err


def aree_statistiche(scarica_json):
    """Ultimo anno per area statistica: reddito medio, reddito mediano, IDISE (per la mappa).
    Le tabelle danno il nome dell'area; la mappa usa il codice: si collegano con la tabella delle aree statistiche."""
    aree, info = {}, {}
    codici = {bologna.norm(r["area_statistica"]): str(r["codice_area_statistica"])
              for r in _tutte(scarica_json, "aree-statistiche", "codice_area_statistica,area_statistica")
              if r.get("area_statistica") and r.get("codice_area_statistica") is not None}

    def ultimo(ds, campo_anno, campi):
        righe = [r for r in _tutte(scarica_json, ds, f"{campo_anno},area_statistica," + ",".join(campi)) if r.get(campi[0]) is not None]
        anni = sorted({str(r.get(campo_anno))[:4] for r in righe if r.get(campo_anno)})
        a = anni[-1]
        return a, [r for r in righe if str(r.get(campo_anno))[:4] == a]

    for ds, ca, campo, chiave in (("redditi-per-area-statistica", "anno_reddito", "reddito_medio_contribuente", "reddito_medio"),
                                  ("reddito-mediano-per-area-statistica", "anno", "reddito_imponibile_mediano_dei_contribuenti_residenti", "reddito_mediano"),
                                  ("idise-2021-per-area-statistica", "anno", "idise", "idise")):
        try:
            a, righe = ultimo(ds, ca, [campo])
            n, fuori = 0, []
            for r in righe:
                cod = codici.get(bologna.norm(r.get("area_statistica") or ""))
                if cod is None:
                    fuori.append(r.get("area_statistica"))
                    continue
                aree.setdefault(cod, {"nome": r["area_statistica"]})[chiave] = r[campo]
                n += 1
            info[chiave] = {"anno": a, "aree": n, "non_collegate": fuori, "url": PORTALE.format(ds)}
        except Exception as e:
            info[chiave] = {"errore": str(e)[:300]}
    return {"aree": aree, "info": info}


def aggiorna(scarica_json, precedente):
    """Tutte le schede; quelle che non si scaricano restano come il giorno prima."""
    vecchie = {s["id"]: s for s in (precedente or {}).get("schede", [])}
    nuove = schede_eurostat(scarica_json)
    comune, err = schede_comune(scarica_json)
    nuove += comune
    finali, visti = [], set()
    for s in nuove:
        visti.add(s["id"])
        if s.get("stato") != "ok":
            if s["id"] in vecchie and vecchie[s["id"]].get("serie"):
                v = dict(vecchie[s["id"]])
                v["stato"] = "non_aggiornato"
                finali.append(v)
            continue
        finali.append(s)
    for id_, v in vecchie.items():              # schede del Comune che oggi non sono arrivate
        if id_ not in visti and v.get("serie"):
            v = dict(v)
            v["stato"] = "non_aggiornato"
            finali.append(v)
    try:
        aree = aree_statistiche(scarica_json)
        if not aree["aree"]:
            raise RuntimeError("nessuna area")
    except Exception:
        aree = (precedente or {}).get("aree_statistiche") or {"aree": {}, "info": {}}
    return {"schede": finali, "errori_comune": err, "aree_statistiche": aree}
