"""
Scarica i dati dalle fonti pubbliche e scrive data/indicatori.json.

Regole:
- Si usa solo la libreria standard di Python: nessuna installazione.
- Se una fonte non risponde o cambia formato, NON si inventa nulla:
  si tiene l'ultimo dato buono già salvato e lo si segna come "non aggiornato".
- Ogni indicatore porta con sé fonte, codice della tabella e link.

Uso:  python scripts/aggiorna.py
"""

import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone

sys.path.insert(0, os.path.dirname(__file__))
from indicatori import INDICATORI, PAESI  # noqa: E402
import bologna  # noqa: E402
import bologna_schede  # noqa: E402
import europa  # noqa: E402
import analisi  # noqa: E402
import elezioni  # noqa: E402
import politiche  # noqa: E402
import radar  # noqa: E402
import regioni  # noqa: E402

RADICE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FILE_DATI = os.path.join(RADICE, "data", "indicatori.json")
FILE_MANUALE = os.path.join(RADICE, "data", "manuale.json")
FILE_CATALOGO = os.path.join(RADICE, "data", "catalogo_bologna.json")
FILE_QUARTIERI = os.path.join(RADICE, "data", "quartieri.geojson")
FILE_EUROPA = os.path.join(RADICE, "data", "europa.geojson")
FILE_EUROPA_SERIE = os.path.join(RADICE, "data", "europa_serie.json")
FILE_ANALISI = os.path.join(RADICE, "data", "analisi.json")
FILE_ELEZIONI = os.path.join(RADICE, "data", "elezioni.json")
FILE_RADAR = os.path.join(RADICE, "data", "radar.json")
FILE_REGIONI = os.path.join(RADICE, "data", "regioni.json")
FILE_CONFINI_REGIONI = os.path.join(RADICE, "data", "italia_regioni.geojson")

EUROSTAT_API = "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/"
EUROSTAT_BROWSER = "https://ec.europa.eu/eurostat/databrowser/view/{}/default/table?lang=it"
BOLOGNA_CATALOGO = "https://opendata.comune.bologna.it/api/explore/v2.1/catalog/datasets"

UA = {"User-Agent": "bologna-in-dati (progetto personale, dati pubblici)"}


def scarica_json(url, tentativi=3, attesa=10, timeout=120):
    """GET con qualche tentativo: le API pubbliche a volte sono lente."""
    ultimo_errore = None
    for i in range(tentativi):
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return json.loads(r.read().decode("utf-8"))
        except Exception as e:  # rete, timeout, JSON non valido, HTTP 4xx/5xx
            ultimo_errore = e
            if i < tentativi - 1:
                time.sleep(attesa)
    raise RuntimeError(f"{type(ultimo_errore).__name__}: {ultimo_errore}")


# ---------------------------------------------------------------- JSON-stat

def leggi_jsonstat(js):
    """Converte una risposta JSON-stat 2.0 (Eurostat) in una lista di record
    {dimensione: codice, ..., 'value': numero, 'status': flag o None}."""
    ids = js["id"]
    dimensioni = js["size"]
    codici = []
    for d in ids:
        indice = js["dimension"][d]["category"]["index"]
        if isinstance(indice, list):
            codici.append(indice)
        else:
            lista = [None] * len(indice)
            for codice, pos in indice.items():
                lista[pos] = codice
            codici.append(lista)

    valori = js.get("value", {})
    if isinstance(valori, list):
        valori = {str(i): v for i, v in enumerate(valori) if v is not None}
    stati = js.get("status", {})
    if isinstance(stati, list):
        stati = {str(i): s for i, s in enumerate(stati) if s}

    record = []
    for chiave, valore in valori.items():
        if valore is None:
            continue
        n = int(chiave)
        coord = []
        for dim in reversed(dimensioni):
            coord.append(n % dim)
            n //= dim
        coord.reverse()
        rec = {d: codici[i][coord[i]] for i, d in enumerate(ids)}
        rec["value"] = valore
        rec["status"] = stati.get(chiave)
        record.append(rec)
    return record


def chiave_tempo(t):
    """Ordina periodi come '2026-10', '2026M10', '2026-Q3', '2026Q3', '2025'."""
    sem = re.match(r"^(\d{4})-?S(\d)$", t)
    if sem:
        return (int(sem.group(1)), int(sem.group(2)) * 6)
    m = re.match(r"^(\d{4})(?:[-M]?(\d{1,2})|-?Q(\d))?$", t)
    if not m:
        return (0, 0)
    anno = int(m.group(1))
    if m.group(2):
        return (anno, int(m.group(2)))
    if m.group(3):
        return (anno, int(m.group(3)) * 3)
    return (anno, 12)


def url_eurostat(dataset, filtri, paesi, da=None, ultimi=None):
    parametri = [("lang", "en")]
    for k, v in filtri.items():
        parametri.append((k, v))
    for p in paesi:
        parametri.append(("geo", p))
    if da:
        parametri.append(("sinceTimePeriod", da))
    if ultimi:
        parametri.append(("lastTimePeriod", ultimi))
    return EUROSTAT_API + dataset + "?" + urllib.parse.urlencode(parametri)


def serie_ferma(ultimo_periodo, oggi=None):
    """True se l'ultimo dato è troppo vecchio per la sua frequenza:
    mensile > 5 mesi, trimestrale > 9 mesi, annuale > 3 anni.
    Serve a scoprire tabelle dismesse che restano online ma non si aggiornano."""
    oggi = oggi or datetime.now(timezone.utc)
    anno, mese = chiave_tempo(ultimo_periodo)
    mesi_fa = (oggi.year - anno) * 12 + (oggi.month - mese)
    if re.search(r"Q\d$", ultimo_periodo):
        return mesi_fa > 9
    if re.search(r"S\d$", ultimo_periodo):
        return mesi_fa > 15
    if re.match(r"^\d{4}$", ultimo_periodo):
        return oggi.year - anno > 3
    return mesi_fa > 5


def diagnostica(dataset, paesi):
    """Se nessuna variante funziona, scarica l'ultimo periodo senza filtri e
    annota quali dimensioni e codici offre la tabella: serve per correggere i filtri."""
    try:
        js = scarica_json(url_eurostat(dataset, {}, paesi[:1], ultimi=1), tentativi=1)
        return {d: list(js["dimension"][d]["category"]["index"])[:60]
                for d in js["id"] if d not in ("geo", "time")}
    except Exception as e:
        return {"errore": str(e)[:200]}


def prova_variante(dataset, filtri, paesi, da):
    url = url_eurostat(dataset, filtri, paesi, da=da)
    js = scarica_json(url)
    record = leggi_jsonstat(js)

    serie = {}
    for rec in record:
        geo = rec.get("geo")
        tempo = rec.get("time")
        if geo not in paesi or tempo is None:
            continue
        serie.setdefault(geo, []).append([tempo, rec["value"], rec["status"]])
    for geo in serie:
        serie[geo].sort(key=lambda x: chiave_tempo(x[0]))
        tempi = [r[0] for r in serie[geo]]
        if len(tempi) != len(set(tempi)):
            # più valori per lo stesso periodo: i filtri non bastano a
            # individuare una sola serie. Meglio nessun dato che uno sbagliato.
            raise RuntimeError("risposta ambigua: più serie per " + geo +
                               " (servono filtri più precisi)")

    if not serie.get(paesi[0]):
        raise RuntimeError("la risposta non contiene dati per " + paesi[0] +
                           " (filtri o codici forse cambiati)")
    return {"serie": serie, "api_url": url, "aggiornato_fonte": js.get("updated"),
            "dataset_usato": dataset, "filtri_usati": filtri, "da_usato": da}


def _per_periodo(serie_geo):
    return {t: v for t, v, _ in serie_geo}


def scarica_derivato(ind):
    """Indicatori calcolati dal sito su più serie della stessa tabella Eurostat:
    - "rapporto": numeratore / denominatore × 100;
    - "mix": quota di ogni componente sul totale (energia per prodotto).
    Si usano solo i periodi in cui ci sono entrambe le serie: niente valori stimati."""
    paesi = ind.get("paesi", PAESI)
    base, da, ds = ind["filtri"], ind.get("da"), ind["dataset"]
    avvisi, url = [], None
    if ind["tipo"] == "rapporto":
        num = prova_variante(ds, dict(base, **ind["numeratore"]), paesi, da)
        den = prova_variante(ds, dict(base, **ind["denominatore"]), paesi, da)
        url = num["api_url"]
        serie = {}
        for geo in paesi:
            n, d = _per_periodo(num["serie"].get(geo, [])), _per_periodo(den["serie"].get(geo, []))
            comuni = sorted((t for t in n if t in d and d[t]), key=chiave_tempo)
            if comuni:
                serie[geo] = [[t, round(n[t] / d[t] * 100, 2), None] for t in comuni]
        aggiornato = num.get("aggiornato_fonte")
        extra = {}
    else:  # mix
        tot = prova_variante(ds, dict(base, **ind["totale"]), paesi, da)
        url, aggiornato = tot["api_url"], tot.get("aggiornato_fonte")
        quote = {geo: {} for geo in paesi}          # geo -> periodo -> {componente: quota}
        for c in ind["componenti"]:
            try:
                r = prova_variante(ds, dict(base, siec=c["siec"]), paesi, da)
            except Exception as e:
                avvisi.append(f"{c['etichetta']}: nessun dato ({str(e)[:120]})")
                continue
            for geo in paesi:
                t_tot = _per_periodo(tot["serie"].get(geo, []))
                for t, v, _ in r["serie"].get(geo, []):
                    if t_tot.get(t):
                        quote[geo].setdefault(t, {})[c["id"]] = round(v / t_tot[t] * 100, 2)
        fossili = [c["id"] for c in ind["componenti"] if c.get("fossile")]
        serie, mix = {}, {}
        for geo in paesi:
            periodi = sorted(quote[geo], key=chiave_tempo)
            righe = []
            for t in periodi:
                q = quote[geo][t]
                if all(f in q for f in fossili):
                    righe.append([t, round(sum(q[f] for f in fossili), 2), None])
            if righe:
                serie[geo] = righe
            mix[geo] = [[t, quote[geo][t]] for t in periodi]
        extra = {"mix": mix, "componenti": [{"id": c["id"], "etichetta": c["etichetta"]} for c in ind["componenti"]]}
    if not serie.get(paesi[0]):
        raise RuntimeError("calcolo non riuscito: mancano i dati per " + paesi[0])
    ultimo = serie[paesi[0]][-1][0]
    risultato = {"serie": serie, "api_url": url, "aggiornato_fonte": aggiornato,
                 "dataset_usato": ds, "filtri_usati": base, "da_usato": da, "derivato": True}
    risultato.update(extra)
    if serie_ferma(ultimo):
        risultato["ferma"] = True
    if avvisi:
        risultato["avvisi"] = avvisi
    return risultato


def scarica_indicatore(ind):
    """Prova la fonte principale e poi le alternative, in ordine.
    Vince la prima che risponde con una serie non ferma."""
    if ind.get("tipo") in ("rapporto", "mix"):
        return scarica_derivato(ind)
    paesi = ind.get("paesi", PAESI)
    varianti = [{"dataset": ind["dataset"], "filtri": ind["filtri"], "da": ind.get("da")}]
    varianti += ind.get("alternative", [])
    errori, ripiego = [], None
    for v in varianti:
        try:
            r = prova_variante(v["dataset"], v["filtri"], paesi, v.get("da", ind.get("da")))
        except Exception as e:
            errori.append(f"{v['dataset']} {v['filtri']}: {e}")
            continue
        ultimo = r["serie"][paesi[0]][-1][0]
        if serie_ferma(ultimo):
            errori.append(f"{v['dataset']}: serie ferma a {ultimo}")
            ripiego = ripiego or r
            continue
        risultato = r
        break
    else:
        if ripiego:
            ripiego["ferma"] = True
            ripiego["avvisi"] = errori
            risultato = ripiego
        else:
            err = RuntimeError(" | ".join(errori))
            err.diagnostica = diagnostica(ind["dataset"], paesi)
            raise err
    if errori and "avvisi" not in risultato:
        risultato["avvisi"] = errori
    serie = risultato["serie"]
    if ind.get("scala"):   # es. milioni di euro -> miliardi
        for geo in serie:
            serie[geo] = [[r[0], round(r[1] * ind["scala"], 1) if r[1] is not None else None] + list(r[2:]) for r in serie[geo]]

    if ind.get("spread"):
        s = ind["spread"]
        a = {t: v for t, v, _ in serie.get(s["a"], [])}
        b = {t: v for t, v, _ in serie.get(s["b"], [])}
        comuni = sorted(set(a) & set(b), key=chiave_tempo)
        risultato["spread"] = [[t, round((a[t] - b[t]) * 100)] for t in comuni]
    return risultato


# ---------------------------------------------------------------- main

def carica(percorso, predefinito):
    try:
        with open(percorso, encoding="utf-8") as f:
            return json.load(f)
    except (FileNotFoundError, json.JSONDecodeError):
        return predefinito


def main():
    adesso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    precedente = carica(FILE_DATI, {})
    vecchi = {i["id"]: i for i in precedente.get("indicatori", [])}

    usciti = []
    ok = 0
    for ind in INDICATORI:
        voce = {k: v for k, v in ind.items() if k not in ("filtri", "da", "alternative", "assoluto", "totale", "componenti", "numeratore", "denominatore")}
        try:
            r = scarica_indicatore(ind)
            voce.update(r)
            voce["fonte"] = {
                "nome": "Eurostat (dati trasmessi dall'Istat per l'Italia)",
                "dataset": r["dataset_usato"],
                "filtri": r["filtri_usati"],
                "url": EUROSTAT_BROWSER.format(r["dataset_usato"]),
            }
            voce["scaricato"] = adesso
            if ind.get("assoluto"):
                a = ind["assoluto"]
                try:
                    ra = prova_variante(a["dataset"], a["filtri"], ["IT"], ind.get("da"))
                    sa = ra["serie"]["IT"]
                    t_a, v_a = sa[-1][0], sa[-1][1]
                    prima = next((x[1] for x in sa if chiave_tempo(x[0]) == (chiave_tempo(t_a)[0] - 1, chiave_tempo(t_a)[1])), None)
                    voce["assoluto"] = {"periodo": t_a, "valore": v_a * a["fattore"], "anno_prima": prima * a["fattore"] if prima is not None else None,
                                        "etichetta": a["etichetta"], "dataset": a["dataset"], "filtri": a["filtri"], "fattore": a["fattore"],
                                        "cosa": a.get("cosa"), "cosa_neg": a.get("cosa_neg")}
                except Exception as e:
                    voce["assoluto"] = None
                    print(f"        {ind['id']}: numero assoluto non disponibile ({str(e)[:150]})")
            if r.get("ferma"):
                voce["stato"] = "ferma"
                print(f"FERMA   {ind['id']}: ultimo dato {r['serie'][ind.get('paesi', PAESI)[0]][-1][0]}")
            else:
                voce["stato"] = "ok"
                ok += 1
                print(f"OK      {ind['id']}  ({r['dataset_usato']})")
        except Exception as e:
            voce["fonte"] = {
                "nome": "Eurostat (dati trasmessi dall'Istat per l'Italia)",
                "dataset": ind["dataset"],
                "filtri": ind["filtri"],
                "url": EUROSTAT_BROWSER.format(ind["dataset"]),
            }
            vecchio = vecchi.get(ind["id"])
            if vecchio and vecchio.get("serie") and vecchio.get("stato") in ("ok", "non_aggiornato"):
                voce.update({k: vecchio[k] for k in
                             ("serie", "spread", "api_url", "aggiornato_fonte", "scaricato")
                             if k in vecchio})
                voce["stato"] = "non_aggiornato"
            else:
                voce["stato"] = "non_disponibile"
            voce["errore"] = str(e)[:600]
            if getattr(e, "diagnostica", None):
                voce["diagnostica"] = e.diagnostica
            print(f"ERRORE  {ind['id']}: {e}")
            if getattr(e, "diagnostica", None):
                print(f"        codici disponibili nella tabella: {json.dumps(e.diagnostica)[:1500]}")
        usciti.append(voce)

    # ---- Bologna dal portale open data del Comune
    pop = bologna.popolazione(scarica_json)
    print(f"Bologna popolazione: {pop['stato']}" + (f" ({pop['anno']}, dataset {pop['dataset']})" if pop["stato"] == "ok" else ""))
    for n in pop.get("note", []):
        print("        " + n[:800])
    if pop["stato"] != "ok":
        vecchio = precedente.get("bologna", {}).get("popolazione")
        if vecchio and vecchio.get("stato") in ("ok", "non_aggiornato") and vecchio.get("per_quartiere"):
            pop = dict(vecchio, stato="non_aggiornato", note=pop.get("note", []))
    abit = bologna.abitazioni(scarica_json)
    print(f"Bologna abitazioni: {abit['stato']}" + (f" ({abit['totale']} abitazioni, dati {abit.get('data')})" if abit["stato"] == "ok" else ""))
    for n in abit.get("note", []):
        print("        " + n)
    if abit["stato"] != "ok":
        va = precedente.get("bologna", {}).get("abitazioni")
        if va and va.get("per_quartiere"):
            abit = dict(va, stato="non_aggiornato")
    gj, info_q = bologna.confini_quartieri(scarica_json)
    print(f"Bologna confini quartieri: {info_q['stato']}" + (f" ({info_q['dataset']})" if info_q["stato"] == "ok" else ""))
    for n in info_q.get("note", []):
        print("        " + n[:800])
    # Non sostituire una mappa con le zone con una più povera (solo i 6 quartieri)
    if gj and os.path.exists(FILE_QUARTIERI) and not any(f["properties"].get("zona") for f in gj["features"]):
        try:
            with open(FILE_QUARTIERI, encoding="utf-8") as f:
                vecchia = json.load(f)
            if any(x["properties"].get("zona") for x in vecchia.get("features", [])):
                info_q.setdefault("note", []).append("la nuova mappa non ha le zone: tengo quella precedente, che le ha")
                gj = None
        except Exception:
            pass
    if gj:
        rapporto = bologna.collega_zone(gj, pop)
        info_q["collegamento"] = rapporto
        print(f"        zone nella tabella dei residenti: {rapporto['zone_tabella']}")
        print(f"        zone nella mappa: {rapporto['zone_mappa']}")
        print(f"        zone della mappa senza dati: {rapporto['zone_mappa_senza_dati']}")
        print(f"        zone della tabella senza forma: {rapporto['zone_tabella_senza_forma']}")
        print(f"        quartieri della mappa senza dati: {rapporto['quartieri_mappa_senza_dati']}")
        with open(FILE_QUARTIERI, "w", encoding="utf-8") as f:
            json.dump(gj, f, ensure_ascii=False)
    elif os.path.exists(FILE_QUARTIERI):
        vq = precedente.get("bologna", {}).get("quartieri") or {}
        info_q = dict(vq, stato="non_aggiornato", note=info_q.get("note", []))

    # ---- Europa: tutti i paesi UE
    ass_def = {i["id"]: i["assoluto"] for i in INDICATORI if i.get("assoluto")}
    storiche = {}
    ue, note_ue = europa.confronto(prova_variante, usciti, ass_def, storiche)
    try:
        der, note_der = europa.derivati(scarica_derivato, [i for i in INDICATORI if i.get("tipo") in ("rapporto", "mix")], usciti, storiche)
        ue.update(der)
        note_ue += note_der
    except Exception as e:
        note_ue.append(f"indicatori calcolati: {str(e)[:200]}")
    print(f"Europa: {len(ue)} indicatori confrontati con i 27 paesi")
    for n in note_ue:
        print("        " + n)
    if not ue:
        ue = precedente.get("europa", {})
    # serie storiche di tutti i paesi, in un file a parte (si carica solo nella pagina Europa, in modalità esperto)
    if storiche:
        vecchie = carica(FILE_EUROPA_SERIE, {}).get("indicatori", {})
        for k, v in vecchie.items():
            storiche.setdefault(k, v)              # se oggi un indicatore non risponde, resta quello del giorno prima
        with open(FILE_EUROPA_SERIE, "w", encoding="utf-8") as f:
            json.dump({"generato": adesso, "indicatori": storiche}, f, ensure_ascii=False, separators=(",", ":"))
        print(f"Europa serie storiche: {len(storiche)} indicatori")
    gj_ue, info_ue = europa.confini(scarica_json)
    print(f"Europa confini: {info_ue['stato']}")
    for n in info_ue.get("note", []):
        print("        " + n)
    if gj_ue:
        with open(FILE_EUROPA, "w", encoding="utf-8") as f:
            json.dump(gj_ue, f, ensure_ascii=False, separators=(",", ":"))

    # ---- Regioni italiane (mappa)
    try:
        ind_reg, note_reg = regioni.tutto(scarica_json, leggi_jsonstat)
        for n in note_reg:
            print("Regioni  " + n[:900])
        gj_reg, info_reg = regioni.confini(scarica_json)
        print(f"Regioni confini: {info_reg['stato']}" + (f" ({info_reg.get('url')})" if gj_reg else ""))
        for n in info_reg.get("note", []):
            print("        " + n)
        vecchio = carica(FILE_REGIONI, {})
        if gj_reg:
            with open(FILE_CONFINI_REGIONI, "w", encoding="utf-8") as f:
                json.dump(gj_reg, f, ensure_ascii=False, separators=(",", ":"))
        nomi = regioni.nomi_puliti(gj_reg) if gj_reg else vecchio.get("nomi", {})
        # un indicatore che oggi non risponde: si tiene quello del giorno prima, segnato
        vecchi_reg = {x["id"]: x for x in vecchio.get("indicatori", [])}
        nuovi_id = {x["id"] for x in ind_reg}
        for vid, v in vecchi_reg.items():
            if vid not in nuovi_id:
                ind_reg.append(dict(v, stato="non_aggiornato"))
        if gj_reg:
            codici_mappa = set(nomi)
            for x in ind_reg:
                senza = sorted(codici_mappa - set(x["valori"]))
                if senza:
                    print(f"        {x['id']}: regioni della mappa senza dato: {senza}")
        if ind_reg or not os.path.exists(FILE_REGIONI):
            with open(FILE_REGIONI, "w", encoding="utf-8") as f:
                json.dump({"generato": adesso, "indicatori": ind_reg, "nomi": nomi,
                           "confini": info_reg if gj_reg else vecchio.get("confini", info_reg)}, f, ensure_ascii=False)
    except Exception as e:
        print(f"Regioni: errore ({e}); restano i dati del giorno prima")

    # ---- Analisi (Phillips, Okun, energia)
    try:
        an = analisi.esegui(prova_variante, os.path.dirname(FILE_DATI))
        an["generato"] = adesso
        with open(FILE_ANALISI, "w", encoding="utf-8") as f:
            json.dump(an, f, ensure_ascii=False, indent=1)
    except Exception as e:
        print(f"Analisi: errore ({e}); restano quelle del giorno prima")

    # ---- Elezioni comunali (risultati 2021, affluenza per quartiere, storico affluenza)
    try:
        el = elezioni.tutto(scarica_json)
        vecchio = carica(FILE_ELEZIONI, {})
        if el["comunali_2021"].get("stato") != "ok" and vecchio.get("comunali_2021", {}).get("stato") == "ok":
            el["comunali_2021"] = vecchio["comunali_2021"]
            el["note"].append("comunali 2021: tenuti i dati del giorno prima")
        if not el["affluenza_storica"] and vecchio.get("affluenza_storica"):
            el["affluenza_storica"] = vecchio["affluenza_storica"]
        # politiche 2022 (Camera): se oggi non va, si tengono i dati del giorno prima
        pol, npol = politiche.tutto()
        if pol["camera"].get("stato") != "ok" and vecchio.get("politiche_2022", {}).get("camera", {}).get("stato") == "ok":
            pol["camera"] = vecchio["politiche_2022"]["camera"]
            npol.append("politiche 2022: Camera, tenuti i dati del giorno prima")
        el["politiche_2022"] = pol
        npol.append("politiche 2022: Senato " + str(pol.get("senato", {}).get("stato")) + ", link trovati: " + str(len(pol.get("senato", {}).get("link_trovati", []))))
        el["note"] += npol
        pc = pol.get("camera", {})
        print(f"Politiche 2022 Camera: {pc.get('stato')} · liste {len(pc.get('liste', []))} · cifra totale {pc.get('cifra_totale_liste')}")
        for x in pc.get("liste", [])[:5]:
            print(f"        {x['nome']}: {x['voti']} ({x['perc']}%)")
        el["generato"] = adesso
        c = el["comunali_2021"]
        print(f"Elezioni 2021: {c.get('stato')} · sindaci {len(c.get('sindaci', []))} · liste {len(c.get('liste', []))} · "
              f"affluenza {c.get('affluenza')} · quartieri {len(c.get('quartieri', []))} · "
              f"storico {[a['anno'] for a in el['affluenza_storica']]}")
        for s in c.get("sindaci", [])[:4]:
            print(f"        {s['nome']}: {s['voti']} ({s['perc']}%)")
        for n in el["note"]:
            print("        " + n)
        with open(FILE_ELEZIONI, "w", encoding="utf-8") as f:
            json.dump(el, f, ensure_ascii=False, indent=1)
    except Exception as e:
        print(f"Elezioni: errore ({e}); restano i dati del giorno prima")

    # ---- Bologna: schede delle 4 fermate (Eurostat città + Comune)
    try:
        schede_bo = bologna_schede.aggiorna(scarica_json, precedente.get("bologna", {}))
        for s in schede_bo["schede"]:
            print(("OK      " if s.get("stato") == "ok" else "VECCHIO ") + f"Bologna {s['id']}: {len(s.get('serie', []))} dati")
        for k, e in schede_bo["errori_comune"].items():
            print(f"ERRORE  Bologna {k}: {e}")
    except Exception as e:
        print(f"ERRORE  Bologna schede: {e}; restano quelle del giorno prima")
        vb = precedente.get("bologna", {})
        schede_bo = {"schede": vb.get("schede", []), "aree_statistiche": vb.get("aree_statistiche", {})}

    dati = {
        "generato": adesso,
        "europa": ue,
        "europa_confini": info_ue,
        "indicatori": usciti,
        "bologna": {"popolazione": pop, "quartieri": info_q, "abitazioni": abit,
                    "schede": schede_bo["schede"], "aree_statistiche": schede_bo.get("aree_statistiche", {})},
        "manuale": carica(FILE_MANUALE, {}),
        "riepilogo": {"ok": ok, "totale": len(INDICATORI)},
    }

    # ---- Tassi e BCE: dati della Banca centrale europea, stesso formato degli indicatori
    try:
        import bce
        voci_bce, log_bce = bce.indicatori(adesso)
        dati["indicatori"] += voci_bce
        print("Tassi e BCE: " + " | ".join(log_bce))
    except Exception as e:
        print(f"Tassi e BCE: errore ({e})")

    # ---- BTP a 30 anni: Banca d'Italia (BDS, tavola BMK0100), registro in data/btp30.json
    try:
        import btp30
        voci_btp, riga_btp = btp30.aggiorna(adesso, os.path.join(RADICE, "data", "btp30.json"))
        if not voci_btp and vecchi.get("btp30"):   # la fonte non risponde: si tiene il dato di ieri
            voci_btp = [dict(vecchi["btp30"], stato="non_aggiornato")]
        dati["indicatori"] += voci_btp
        print("BTP 30 anni: " + riga_btp)
    except Exception as e:
        print(f"BTP 30 anni: errore ({e})")

    # ---- Radar delle testate (titoli e link, nessun verdetto automatico)
    try:
        r = radar.aggiorna_radar(dati, carica(FILE_RADAR, {}))
        radar.stampa_registro(r)
        if any(x["stato"] == "ok" for x in r["testate"].values()) or not os.path.exists(FILE_RADAR):
            with open(FILE_RADAR, "w", encoding="utf-8") as f:
                json.dump(r, f, ensure_ascii=False, indent=1)
        else:
            print("        nessuna testata leggibile: tengo il radar del giorno prima")
    except Exception as e:
        print(f"Radar: errore ({e}); resta quello del giorno prima")
    # ---- Testate europee e del mondo (prova: file a parte, il sito non lo usa ancora)
    try:
        file_estero = os.path.join(RADICE, "data", "radar_estero.json")
        re_ = radar.aggiorna_estero(carica(file_estero, {}))
        ok_e = [n for n, s in re_["testate"].items() if s["stato"] == "ok"]
        print(f"Radar estero: {len(ok_e)}/{len(re_['testate'])} testate leggibili · {len(re_['titoli'])} titoli")
        for n, s in re_["testate"].items():
            print(f"        {n}: " + (f"ok, {s['titoli']} titoli" if s["stato"] == "ok" else "NON LEGGIBILE · " + " | ".join(s["errori"])[:300]))
        if ok_e or not os.path.exists(file_estero):
            with open(file_estero, "w", encoding="utf-8") as f:
                json.dump(re_, f, ensure_ascii=False, indent=1)
    except Exception as e:
        print(f"Radar estero: errore ({e})")
    os.makedirs(os.path.dirname(FILE_DATI), exist_ok=True)
    with open(FILE_DATI, "w", encoding="utf-8") as f:
        json.dump(dati, f, ensure_ascii=False, indent=1)

    with open(FILE_CATALOGO, "w", encoding="utf-8") as f:
        parole = ["quartieri", "popolazione", "incidenti", "nati", "redditi", "affitti", "abitazioni",
                  "canoni", "casa", "edilizia", "rifiuti", "aria", "turismo", "elezioni", "bilancio", "PNRR"]
        json.dump({"generato": adesso, "risultati": bologna.catalogo(scarica_json, parole)},
                  f, ensure_ascii=False, indent=1)

    print(f"\nIndicatori aggiornati: {ok}/{len(INDICATORI)}")
    # Non si fa fallire il workflow per una singola fonte giù: il sito
    # mostra comunque gli ultimi dati buoni, segnati come non aggiornati.


if __name__ == "__main__":
    main()
