"""Test del lettore JSON-stat con una risposta FINTA costruita a mano
(i numeri qui sotto sono inventati e servono solo a provare il codice).
Uso:  python tests/test_aggiorna.py"""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "scripts"))
import aggiorna  # noqa: E402

FINTO = {
    "id": ["freq", "unit", "geo", "time"],
    "size": [1, 1, 2, 3],
    "dimension": {
        "freq": {"category": {"index": {"M": 0}}},
        "unit": {"category": {"index": {"RCH_A": 0}}},
        "geo": {"category": {"index": {"EU27_2020": 0, "IT": 1}}},
        "time": {"category": {"index": {"2026-08": 0, "2026-09": 1, "2026-10": 2}}},
    },
    # posizione = geo*3 + time
    "value": {"0": 1.0, "1": 2.0, "2": 3.0, "3": 10.0, "5": 30.0},
    "status": {"5": "p"},
}


def test_lettura():
    rec = aggiorna.leggi_jsonstat(FINTO)
    it = {r["time"]: (r["value"], r["status"]) for r in rec if r["geo"] == "IT"}
    eu = {r["time"]: r["value"] for r in rec if r["geo"] == "EU27_2020"}
    assert it == {"2026-08": (10.0, None), "2026-10": (30.0, "p")}, it
    assert eu == {"2026-08": 1.0, "2026-09": 2.0, "2026-10": 3.0}, eu


def test_lista_valori():
    js = dict(FINTO, value=[1.0, 2.0, 3.0, 10.0, None, 30.0], status={})
    rec = aggiorna.leggi_jsonstat(js)
    assert len(rec) == 5


def test_ordine_tempo():
    t = ["2026-10", "2025", "2026-Q3", "2026M02", "2019-01"]
    ordinati = sorted(t, key=aggiorna.chiave_tempo)
    assert ordinati == ["2019-01", "2025", "2026M02", "2026-Q3", "2026-10"], ordinati


def test_url():
    ind = aggiorna.INDICATORI[0]
    u = aggiorna.url_eurostat(ind["dataset"], ind["filtri"], ["IT", "EU27_2020"], da="2019-01")
    assert "prc_hicp_minr" in u and "geo=IT" in u and "geo=EU27_2020" in u and "sinceTimePeriod=2019-01" in u


def test_serie_ferma():
    from datetime import datetime, timezone
    oggi = datetime(2026, 12, 4, tzinfo=timezone.utc)
    assert aggiorna.serie_ferma("2025-12", oggi)          # mensile ferma da 12 mesi
    assert not aggiorna.serie_ferma("2026-10", oggi)
    assert not aggiorna.serie_ferma("2026-Q2", oggi)
    assert aggiorna.serie_ferma("2025-Q1", oggi)
    assert not aggiorna.serie_ferma("2024", oggi)          # annuale con 2 anni di ritardo: normale
    assert aggiorna.serie_ferma("2022", oggi)


def _finta_rete(risposte):
    """Sostituisce lo scarico con risposte finte, scelte in base al dataset nell'URL."""
    def finta(url, **kw):
        for chiave, js in risposte.items():
            if "/data/" + chiave + "?" in url:
                if isinstance(js, Exception):
                    raise js
                return js
        raise RuntimeError("HTTP Error 400")
    return finta


def _jsonstat(tempi_valori):
    tempi = [t for t, _ in tempi_valori]
    return {
        "id": ["geo", "time"], "size": [1, len(tempi)],
        "dimension": {"geo": {"category": {"index": {"IT": 0}}},
                      "time": {"category": {"index": {t: i for i, t in enumerate(tempi)}}}},
        "value": {str(i): v for i, (_, v) in enumerate(tempi_valori)},
    }


def test_alternativa_se_principale_ferma():
    originale = aggiorna.scarica_json
    try:
        aggiorna.scarica_json = _finta_rete({
            "vecchia": _jsonstat([("2025-11", 1.1), ("2025-12", 1.2)]),
            "nuova": _jsonstat([("2026-09", 4.0), ("2026-10", 5.0)]),
        })
        ind = {"id": "x", "dataset": "vecchia", "filtri": {}, "paesi": ["IT"],
               "alternative": [{"dataset": "nuova", "filtri": {}}]}
        r = aggiorna.scarica_indicatore(ind)
        assert r["dataset_usato"] == "nuova" and r["serie"]["IT"][-1][1] == 5.0, r
        assert not r.get("ferma")
        # se esiste solo la tabella ferma, il dato resta ma è segnato come fermo
        ind2 = {"id": "y", "dataset": "vecchia", "filtri": {}, "paesi": ["IT"]}
        r2 = aggiorna.scarica_indicatore(ind2)
        assert r2["ferma"] is True
    finally:
        aggiorna.scarica_json = originale


def test_risposta_ambigua_rifiutata():
    js = {
        "id": ["unit", "geo", "time"], "size": [2, 1, 1],
        "dimension": {"unit": {"category": {"index": {"A": 0, "B": 1}}},
                      "geo": {"category": {"index": {"IT": 0}}},
                      "time": {"category": {"index": {"2026": 0}}}},
        "value": {"0": 1.0, "1": 99.0},
    }
    originale = aggiorna.scarica_json
    try:
        aggiorna.scarica_json = _finta_rete({"amb": js})
        try:
            aggiorna.scarica_indicatore({"id": "z", "dataset": "amb", "filtri": {}, "paesi": ["IT"]})
            assert False, "doveva rifiutare"
        except RuntimeError as e:
            assert "ambigua" in str(e)
    finally:
        aggiorna.scarica_json = originale




# ---------------------------------------------------------------- Bologna (risposte finte)
import bologna
import analisi  # noqa: E402


def _rete_bologna(totale_ok=True):
    quartieri = {"Navile": 70000, "Porto-Saragozza": 70000, "Reno": 60000, "San Donato": 66000,
                 "Santo Stefano": 64000, "Savena": 60000}
    fattore = 1 if totale_ok else 10  # con 10 il totale diventa non plausibile
    def finta(url, **kw):
        if "/catalog/datasets?" in url:
            return {"results": [{"dataset_id": "pop-nuova", "metas": {"default": {"title": "Popolazione residente per quartiere"}},
                                 "fields": [{"name": "anno", "type": "int"}, {"name": "quartiere", "type": "text"},
                                            {"name": "eta", "type": "int"}, {"name": "residenti", "type": "int"}]}]}
        if "/records?" in url and "group_by=anno" in url:
            return {"results": [{"anno": 2023, "totale": 389000 * fattore}, {"anno": 2024, "totale": 390000 * fattore}]}
        if "/records?" in url and "group_by=quartiere" in url:
            return {"results": [{"quartiere": k, "totale": v * fattore} for k, v in quartieri.items()]}
        raise RuntimeError("HTTP Error 404")
    return finta


def test_popolazione_plausibile():
    r = bologna.popolazione(_rete_bologna(True))
    assert r["stato"] == "ok" and r["anno"] == "2024" and len(r["per_quartiere"]) == 6 and r["dataset"] == "pop-nuova", r


def test_confini_trovati_per_contenuto():
    quadrato = {"type": "Polygon", "coordinates": [[[11.3, 44.5], [11.31, 44.5], [11.31, 44.51], [11.3, 44.5]]]}
    def finta(url, **kw):
        if "/catalog/datasets?" in url:
            return {"results": [
                {"dataset_id": "scuole-di-quartiere", "metas": {"default": {"title": "Scuole", "records_count": 36}}, "fields": [{"name": "geo", "type": "geo_shape"}]},
                {"dataset_id": "confini-amministrativi", "metas": {"default": {"title": "Quartieri", "records_count": 6}}, "fields": [{"name": "geo", "type": "geo_shape"}]}]}
        if "confini-amministrativi/exports/geojson" in url:
            return {"features": [{"geometry": quadrato, "properties": {"nomequart": "Q%d" % i}} for i in range(6)]}
        raise RuntimeError("404")
    gj, info = bologna.confini_quartieri(finta)
    assert info["stato"] == "ok" and info["dataset"] == "confini-amministrativi" and len(gj["features"]) == 6, info


def test_popolazione_formato_largo_e_piu_recente():
    quartieri = {"Navile": 70000, "Porto-Saragozza": 70000, "Reno": 60000, "San Donato": 66000, "Santo Stefano": 64000, "Savena": 60000}
    def finta(url, **kw):
        if "/catalog/datasets?" in url:
            return {"results": [
                {"dataset_id": "vecchia-2019", "metas": {"default": {"title": "Quartieri statistiche"}},
                 "fields": [{"name": "anno", "type": "int"}, {"name": "quartiere", "type": "text"}, {"name": "residenti", "type": "int"}]},
                {"dataset_id": "020_pop", "metas": {"default": {"title": "Popolazione per quartiere"}},
                 "fields": [{"name": "quartiere", "type": "text"}, {"name": "eta", "type": "text"}, {"name": "2025", "type": "int"}]}]}
        if "vecchia-2019/records" in url and "group_by=anno" in url:
            return {"results": [{"anno": 2019, "totale": 390000}]}
        if "vecchia-2019/records" in url:
            return {"results": [{"quartiere": k, "totale": v} for k, v in quartieri.items()]}
        if "020_pop/records" in url and "group_by" not in url:
            return {"results": [{"y2025": 390000}]}
        if "020_pop/records" in url:
            chiave = "nome_q" if "nome_q" in url else "quartiere"   # il portale rispetta l'alias richiesto
            return {"results": [{chiave: k, "totale": v} for k, v in quartieri.items()]}
        raise RuntimeError("HTTP Error 404")
    r = bologna.popolazione(finta)
    assert r["stato"] == "ok" and r["dataset"] == "020_pop" and r["anno"] == "2025", (r.get("dataset"), r.get("anno"), r.get("note"))


def test_confini_da_aree_statistiche():
    quadrato = {"type": "Polygon", "coordinates": [[[11.3, 44.5], [11.31, 44.5], [11.31, 44.51], [11.3, 44.5]]]}
    def finta(url, **kw):
        if "/catalog/datasets?" in url:
            return {"results": [{"dataset_id": "aree-statistiche", "metas": {"default": {"title": "Aree statistiche", "records_count": 90}},
                                 "fields": [{"name": "geo", "type": "geo_shape"}]}]}
        if "aree-statistiche/exports/geojson" in url:
            return {"features": [{"geometry": quadrato, "properties": {"area_statistica": "A%d" % i, "quartiere": "Q%d" % (i % 6)}} for i in range(90)]}
        raise RuntimeError("404")
    gj, info = bologna.confini_quartieri(finta)
    assert info["stato"] == "ok" and info["tipo"] == "aree" and len(gj["features"]) == 90 and len(info["quartieri"]) == 6, info


def test_statistiche_zone():
    import urllib.parse as up
    # popolazione finta: 2 quartieri x 2 zone, eta 10/40/70, cittadinanza Italiana/Straniera
    righe = []
    for q, zone in (("Navile", ("Bolognina", "Lame")), ("Savena", ("Mazzini", "San Ruffillo"))):
        for z in zone:
            for e, n in (("10", 8000), ("40", 20000), ("70", 9500)):
                righe.append({"quartiere": q, "zona": z, "eta": e, "cittadinanza": "Italiana", "n": int(n * 0.85)})
                righe.append({"quartiere": q, "zona": z, "eta": e, "cittadinanza": "Straniera", "n": n - int(n * 0.85)})
    tot = sum(r["n"] for r in righe)
    def finta(url, **kw):
        par = dict(up.parse_qsl(url.split("?", 1)[1]))
        gb = [g.strip("`") for g in par.get("group_by", "").split(", ") if g]
        acc = {}
        for r in righe:
            k = tuple(r[g] for g in gb)
            acc[k] = acc.get(k, 0) + r["n"]
        alias = {"quartiere": "q", "zona": "z", "eta": "e", "cittadinanza": "c"}
        return [dict({alias[g]: k[i] for i, g in enumerate(gb)}, n=v) for k, v in acc.items()]
    pop = {"dataset": "d", "serie_totale": [["2025", tot]],
           "campi_usati": {"anno": "colonne 2025", "quartiere": "quartiere", "valore": "2025", "filtro": None},
           "_fields": [{"name": n, "type": "text"} for n in ("quartiere", "zona", "eta", "cittadinanza")]}
    note = []
    z = bologna.statistiche_zone(finta, pop, note)
    assert z and len(z["livelli"]["zone"]) == 4 and len(z["livelli"]["quartieri"]) == 2, (z, note)
    r = z["livelli"]["zone"][0]
    assert abs(r["stranieri"] - 15.0) < 0.2 and abs(r["over65"] - 100 * 9500 / 37500) < 0.2, r


def test_classi_eta():
    assert bologna._classe_eta("00_17") == (0, 17) and bologna._classe_eta("18 e oltre") == (18, 200)
    assert bologna._classe_eta("45") == (45, 45) and bologna._classe_eta("100+") == (100, 200)


def test_abitazioni():
    def finta(url, **kw):
        if url.endswith("/catalog/datasets/patrimonio-abitativo"):
            return {"fields": [{"name": n, "type": "text"} for n in ("nomequart", "uiu_abitaz", "data_ril", "zona_fiu")]}
        if "patrimonio-abitativo/exports/json" in url:
            return [{"nome_q": q, "n": 36000, "data": "2024-12-31"} for q in ("Navile", "Savena", "Reno", "Porto", "San Donato", "Santo Stefano")]
        raise RuntimeError("404")
    a = bologna.abitazioni(finta)
    assert a["stato"] == "ok" and a["totale"] == 216000 and a["data"] == "2024-12-31", a


def test_popolazione_non_plausibile_scartata():
    r = bologna.popolazione(_rete_bologna(False))
    assert r["stato"] == "non_disponibile", r


def _finta_variante_analisi(insufficienti=False):
    import random
    rnd = random.Random(7)
    paesi = analisi.UE27[: (10 if insufficienti else 27)]

    def prova(dataset, filtri, paesi_rich, da):
        serie = {}
        for i, p in enumerate(paesi):
            if dataset == "nrg_pc_204":
                s, prezzo = [], 0.15 + 0.01 * i
                for a in range(2007, 2026):
                    for h in ("1", "2"):
                        prezzo *= 1 + rnd.gauss(0.02, 0.05)
                        s.append((f"{a}-S{h}", round(prezzo, 4), None))
            elif dataset == "une_rt_a":
                s = [(str(a), round(7 + i * 0.2 + 2 * ((a % 7) - 3) / 3 + rnd.gauss(0, 0.5), 2), None) for a in range(1999, 2026)]
            elif dataset == "nama_10_gdp":
                s = [(str(a), round(rnd.gauss(1.8, 2), 2), None) for a in range(1999, 2026)]
            else:
                s = [(str(a), round(2.5 - 0.3 * ((a % 7) - 3) + rnd.gauss(0, 0.8), 2), None) for a in range(1999, 2026)]
            serie[p] = s
        return {"serie": serie, "dataset_usato": dataset, "filtri_usati": filtri, "da_usato": da}
    return prova


def test_analisi_con_dati_finti():
    import tempfile, csv as _csv
    with tempfile.TemporaryDirectory() as d:
        out = analisi.esegui(_finta_variante_analisi(), d)
        assert [a["id"] for a in out["analisi"]] == ["phillips", "okun", "energia"]
        for a in out["analisi"]:
            assert a["stato"] == "ok", a.get("motivo")
            princ = a["specifiche"][a["principale"]]["risultato"]
            assert princ["n"] >= analisi.MIN_N and princ["cluster"] == 27, princ
            assert princ["ic95"][0] < princ["coef"] < princ["ic95"][1]
            assert 0 <= princ["p"] <= 1 and a["punti"] and a["italia"]
            righe = list(_csv.reader(open(os.path.join(d, f"analisi_{a['id']}.csv"))))
            assert righe[0][:2] == ["paese", "anno"] and len(righe) > 100, righe[:2]


def test_analisi_dati_insufficienti():
    import tempfile
    with tempfile.TemporaryDirectory() as d:
        out = analisi.esegui(_finta_variante_analisi(insufficienti=True), d)
        assert all(a["stato"] == "dati_insufficienti" and "paesi" in a["motivo"] for a in out["analisi"])
        assert not os.listdir(d)


def _rete_elezioni(formato_largo=False, quartieri_ok=True):
    import elezioni as el
    qn = ["Borgo Panigale - Reno", "NAVILE", "Porto - Saragozza", "San Donato - San Vitale", "Santo Stefano", "Savena"]
    sezioni = list(range(1, 451))
    cand = {"LEPORE MATTEO": 0.62, "BATTISTINI FABIO": 0.30, "COLLOT MARTA": 0.08}

    def f(nome, tipo, label=None):
        return {"name": nome, "type": tipo, "label": label or nome}

    def finta(url, **kw):
        if url.endswith(el.DS_SINDACI):
            if formato_largo:
                return {"fields": [f("sezione", "int", "Sezione")] + [f(k.split()[0].lower(), "int", k) for k in cand] + [f("totale_validi", "int")]}
            return {"fields": [f("sezione", "int", "Sezione"), f("candidato", "text", "Candidato sindaco"), f("voti", "int", "Voti")]}
        if url.endswith(el.DS_SINDACI + "/exports/json"):
            if formato_largo:
                return [dict({"sezione": s, "totale_validi": 340}, **{k.split()[0].lower(): int(340 * p) for k, p in cand.items()}) for s in sezioni]
            return [{"sezione": s, "candidato": k, "voti": int(340 * p)} for s in sezioni for k, p in cand.items()] + [{"sezione": None, "candidato": "Totale", "voti": 999999}]
        if url.endswith(el.DS_LISTE):
            return {"fields": [f("sezione", "int"), f("lista", "text", "Lista"), f("voti", "int")]}
        if url.endswith(el.DS_LISTE + "/exports/json"):
            return [{"sezione": s, "lista": l, "voti": v} for s in sezioni for l, v in (("PD", 220), ("FDI", 70), ("LEGA", 40))]
        if url.endswith(el.DS_AFFLUENZA):
            return {"fields": [f("sezione", "int"), f("elettori", "int", "Elettori"), f("votanti_ore_12", "int"), f("votanti_ore_23", "int"), f("votanti_finali", "int", "Votanti ore 15")]}
        if url.endswith(el.DS_AFFLUENZA + "/exports/json"):
            return [{"sezione": s, "elettori": 680, "votanti_ore_12": 100, "votanti_ore_23": 240, "votanti_finali": 350} for s in sezioni]
        if url.endswith(el.DS_SEZIONI):
            return {"fields": [f("num_sezione", "int", "Numero sezione"), f("quartiere", "text", "Quartiere")]}
        if url.endswith(el.DS_SEZIONI + "/exports/json"):
            return [{"num_sezione": s, "quartiere": qn[s % 6] if quartieri_ok else "?"} for s in sezioni]
        if "/catalog/datasets?" in url:
            if "affluenza" in url:
                return {"results": [
                    {"dataset_id": el.DS_AFFLUENZA, "metas": {"default": {"title": "Elezioni amministrative 2021 - Affluenza"}}, "fields": []},
                    {"dataset_id": "elezioni-amministrative-2016-ballottaggio-affluenza", "metas": {"default": {"title": "Elezioni amministrative 2016 - Ballottaggio affluenza"}}, "fields": []},
                    {"dataset_id": "elezioni-amministrative-1999-affluenza-consiglio-comunale", "metas": {"default": {"title": "Elezioni amministrative 1999 - Affluenza (Consiglio Comunale)"}},
                     "fields": [f("sez", "int", "Sezione"), f("iscritti", "int"), f("votanti", "int")]}]}
            return {"results": []}
        if url.endswith("elezioni-amministrative-1999-affluenza-consiglio-comunale/exports/json"):
            return [{"sez": s, "iscritti": 700, "votanti": 520} for s in sezioni]
        raise RuntimeError("404 " + url)
    return finta


def test_elezioni_formato_lungo():
    import elezioni as el
    out = el.tutto(_rete_elezioni())
    c = out["comunali_2021"]
    assert c["stato"] == "ok", out["note"]
    assert c["sindaci"][0]["nome"] == "LEPORE MATTEO" and abs(c["sindaci"][0]["perc"] - 62) < 0.5, c["sindaci"]
    assert c["elettori"] == 450 * 680 and c["votanti"] == 450 * 350, c
    assert len(c["quartieri"]) == 6 and c["liste"][0]["nome"] == "PD", c.get("quartieri")
    assert [a["anno"] for a in out["affluenza_storica"]] == [1999, 2021], out["affluenza_storica"]


def test_elezioni_formato_largo_e_quartieri_mancanti():
    import elezioni as el
    out = el.tutto(_rete_elezioni(formato_largo=True, quartieri_ok=False))
    c = out["comunali_2021"]
    assert c["stato"] == "ok" and len(c["sindaci"]) == 3, (c, out["note"])
    assert "quartieri" not in c and c["affluenza"] > 50


def test_affluenza_divisa_per_sesso():
    import elezioni as el
    f = [{"name": n, "type": t, "label": n} for n, t in (("sezione", "int"), ("quartiere", "text"), ("elettori_maschi", "int"),
         ("elettrici_femmine", "int"), ("votanti_maschi", "int"), ("votanti_femmine", "int"), ("votanti", "int"))]
    righe = [{"sezione": s, "quartiere": "Navile", "elettori_maschi": 330, "elettrici_femmine": 370, "votanti_maschi": 200,
              "votanti_femmine": 250, "votanti": 450} for s in range(1, 451)]
    a = el.votanti_per_sezione(righe, f, [])
    assert a["1"] == (700, 450), a["1"]


def test_votanti_ricostruiti():
    import elezioni as el
    f = [{"name": n, "type": t, "label": n} for n, t in (("sezione", "int"), ("elettrici_femmine", "int"), ("elettori_maschi", "int"),
         ("elettori", "int"), ("voti_validi", "int"), ("voti_contestati", "int"), ("schede_bianche", "int"), ("schede_nulle", "int"))]
    righe = [{"sezione": 1, "elettrici_femmine": 400, "elettori_maschi": 300, "elettori": 700, "voti_validi": 450,
              "voti_contestati": 1, "schede_bianche": 10, "schede_nulle": 9}]
    note = []
    a = el.votanti_per_sezione(righe, f, note)
    assert a["1"] == (700, 470), (a, note)


def test_solo_sindaco_escluso():
    import elezioni as el
    f = [{"name": n, "type": "int", "label": n} for n in ("sezione", "lepore", "battistini", "solo_sindaco", "differenza")]
    righe = [{"sezione": 1, "lepore": 60, "battistini": 30, "solo_sindaco": 5, "differenza": 0}]
    tot, _, _ = el.voti_per_nome(righe, f, r"candidat", [], "sindaci")
    assert set(tot) == {"lepore", "battistini"}, tot


def test_elezioni_non_plausibili():
    import elezioni as el
    rete = _rete_elezioni()

    def poca(url, **kw):
        r = rete(url, **kw)
        if url.endswith(el.DS_SINDACI + "/exports/json"):
            return r[:30]
        return r
    out = el.tutto(poca)
    assert out["comunali_2021"]["stato"] == "non_disponibile", out



RSS_FINTO = """<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>T</title>
<item><title>Istat, inflazione al 5,6% a novembre</title><link>https://es.it/a1</link><pubDate>Sat, 05 Dec 2026 09:00:00 +0100</pubDate></item>
<item><title><![CDATA[Disoccupazione giovanile al 21,8%]]></title><link>https://es.it/a2</link><pubDate>Sat, 05 Dec 2026 10:00:00 +0100</pubDate></item>
<item><title>Spread a 180 punti, Btp in calo</title><link>https://es.it/a3</link><pubDate>Fri, 04 Dec 2026 10:00:00 +0100</pubDate></item>
<item><title>Inflazione, la Bce prevede il 3% nel 2027</title><link>https://es.it/a4</link><pubDate>Fri, 04 Dec 2026 10:00:00 +0100</pubDate></item>
<item><title>Calcio, il Bologna vince</title><link>https://es.it/a5</link></item>
<item><title>Lepore presenta il bilancio</title><link>https://es.it/a6</link><pubDate>Fri, 04 Dec 2026 10:00:00 +0100</pubDate></item>
<item><title>Inflazione al 4,1% a ottobre</title><link>https://es.it/a7</link><pubDate>Fri, 04 Dec 2026 10:00:00 +0100</pubDate></item>
<item><title>Inflazione al 9%</title><link>https://es.it/a8</link><pubDate>Fri, 04 Dec 2026 10:00:00 +0100</pubDate></item>
<item><title>Meloni: «Stipendi aumentati»</title><link>https://es.it/a10</link><pubDate>Sat, 05 Dec 2026 11:00:00 +0100</pubDate></item>
<item><title>Lavoro, cala la disoccupazione</title><description>Secondo l'Istat la disoccupazione scende al 6,5% a ottobre, mentre il Pil cresce dello 0,1%.</description><link>https://es.it/a11</link><pubDate>Sat, 05 Dec 2026 11:00:00 +0100</pubDate></item>
<item><title>Usa, calano gli occupati</title><link>https://es.it/a12</link><pubDate>Sat, 05 Dec 2026 11:00:00 +0100</pubDate></item>
<item><title>Vecchio titolo sul debito pubblico</title><link>https://es.it/a9</link><pubDate>Fri, 01 Nov 2026 10:00:00 +0100</pubDate></item>
</channel></rss>""".encode("utf-8")
ATOM_FINTO = b"""<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Affitti, nuovi aumenti</title>
<link href="https://es.it/b1"/><updated>2026-12-05T08:00:00Z</updated></entry></feed>"""


def _dati_radar():
    return {"indicatori": [
        {"id": "inflazione", "unita": "%", "titolo": "Inflazione", "serie": {"IT": [["2026-10", 4.1, None], ["2026-11", 5.6, None]], "EU27_2020": [["2026-11", 3.0, None]]}},
        {"id": "disoccupazione_giovani", "unita": "%", "titolo": "Disoccupazione giovanile", "serie": {"IT": [["2026-10", 21.8, None]]}},
        {"id": "affitti", "unita": "%", "titolo": "Affitti", "serie": {"IT": [["2026-10", 3.4, None]]}},
        {"id": "disoccupazione", "unita": "%", "titolo": "Disoccupazione", "serie": {"IT": [["2026-10", 6.5, None]]}},
        {"id": "occupazione", "unita": "%", "titolo": "Occupazione", "serie": {"IT": [["2026-Q2", 68.2, None]]}},
        {"id": "stipendio_netto", "unita": "euro l'anno", "titolo": "Stipendio", "serie": {"IT": [["2024", 26593, None], ["2025", 27787, None]]}},
        {"id": "btp10", "unita": "%", "titolo": "BTP", "serie": {"IT": [["2026-10", 4.68, None]], "DE": [["2026-10", 2.88, None]]}}]}


def test_radar_lettura_feed():
    import radar
    v = radar.leggi_feed(RSS_FINTO)
    assert len(v) == 12 and v[1][0] == "Disoccupazione giovanile al 21,8%" and v[0][2].year == 2026, v[:2]
    a = radar.leggi_feed(ATOM_FINTO)
    assert a[0][1] == "https://es.it/b1", a


def test_radar_confronti():
    import radar
    from datetime import datetime, timezone
    finto = {"A": {"feed": ["rss"]}, "B": {"feed": ["atom", "rotto"]}}

    def scarica(url):
        if url == "rotto":
            raise OSError("404")
        return RSS_FINTO if url == "rss" else ATOM_FINTO
    r = radar.aggiorna_radar(_dati_radar(), {}, adesso=datetime(2026, 12, 6, 6, tzinfo=timezone.utc),
                             raccogli_fn=lambda: radar.raccogli(finto, scarica))
    per = {t["link"]: t for t in r["titoli"]}
    assert per["https://es.it/a1"]["confronto"]["esito"] == "coincide"
    assert per["https://es.it/a2"]["temi"] == ["disoccupazione_giovani"] and per["https://es.it/a2"]["confronto"]["esito"] == "coincide"
    assert per["https://es.it/a3"]["confronto"]["esito"] == "coincide", per["https://es.it/a3"]["confronto"]   # 180 punti = (4,68-2,88)*100
    assert per["https://es.it/a4"]["confronto"]["esito"] == "non_confrontabile"
    assert "https://es.it/a5" not in per          # il Bologna calcio non è un tema
    assert per["https://es.it/a6"]["temi"] == ["comunali_bo"] and per["https://es.it/a6"]["confronto"] is None
    assert per["https://es.it/a7"]["confronto"]["esito"] == "dato_precedente" and per["https://es.it/a7"]["confronto"]["periodo_trovato"] == "2026-10"
    assert per["https://es.it/a8"]["confronto"]["esito"] == "diverso"
    assert "https://es.it/a9" not in per          # più vecchio di 14 giorni
    assert per["https://es.it/b1"]["temi"] == ["affitti"]
    assert per["https://es.it/a10"]["dichiarazione"] and per["https://es.it/a10"]["chi"] == "Meloni"
    c = per["https://es.it/a11"]["confronto"]
    assert c and c["dove"] == "sommario" and c["esito"] == "coincide", c
    assert per["https://es.it/a12"]["altro_paese"]
    assert r["contesto"]["stipendi"][0]["prima"] == 26593
    assert r["testate"]["A"]["stato"] == "ok" and r["testate"]["B"]["feed"] == ["atom"]



# ---------------------------------------------------------------- indicatori calcolati (rapporto e mix)
def _js_geo(per_geo):
    """per_geo: {geo: [(tempo, valore), ...]} con gli stessi tempi per tutti."""
    geos = list(per_geo)
    tempi = [t for t, _ in per_geo[geos[0]]]
    val = {}
    for gi, g in enumerate(geos):
        for ti, (_, v) in enumerate(per_geo[g]):
            if v is not None:
                val[str(gi * len(tempi) + ti)] = v
    return {"id": ["geo", "time"], "size": [len(geos), len(tempi)],
            "dimension": {"geo": {"category": {"index": {g: i for i, g in enumerate(geos)}}},
                          "time": {"category": {"index": {t: i for i, t in enumerate(tempi)}}}},
            "value": val}


def test_rapporto_e_mix():
    import datetime as _dt
    anno = str(_dt.date.today().year - 1)
    risposte = {
        "PPRD": _js_geo({"IT": [("2000", 30.0), (anno, 40.0)], "EU27_2020": [("2000", 500.0), (anno, 600.0)]}),
        "GAE&siec=TOTAL": _js_geo({"IT": [("2000", 150.0), (anno, 100.0)], "EU27_2020": [("2000", 1000.0), (anno, 1000.0)]}),
        "siec=G3000": _js_geo({"IT": [("2000", 50.0), (anno, 40.0)], "EU27_2020": [("2000", 200.0), (anno, 250.0)]}),
        "siec=O4000XBIO": _js_geo({"IT": [("2000", 75.0), (anno, 35.0)], "EU27_2020": [("2000", 400.0), (anno, 350.0)]}),
        "siec=RA000": _js_geo({"IT": [("2000", 15.0), (anno, 20.0)], "EU27_2020": [("2000", 100.0), (anno, 200.0)]}),
    }
    def finta(url, **kw):
        for k, js in risposte.items():
            if all(p in url for p in k.split("&")):
                return js
        raise RuntimeError("HTTP Error 400")
    originale = aggiorna.scarica_json
    try:
        aggiorna.scarica_json = finta
        r = aggiorna.scarica_indicatore({"id": "p", "tipo": "rapporto", "dataset": "nrg_bal_c", "filtri": {"siec": "TOTAL"},
                                         "numeratore": {"nrg_bal": "PPRD"}, "denominatore": {"nrg_bal": "GAE"}, "da": "2000"})
        assert r["serie"]["IT"] == [["2000", 20.0, None], [anno, 40.0, None]], r["serie"]
        assert r["serie"]["EU27_2020"][-1][1] == 60.0
        m = aggiorna.scarica_indicatore({"id": "m", "tipo": "mix", "dataset": "nrg_bal_c", "filtri": {"nrg_bal": "GAE"},
                                         "totale": {"siec": "TOTAL"}, "da": "2000", "componenti": [
                                             {"id": "gas", "etichetta": "Gas", "siec": "G3000", "fossile": True},
                                             {"id": "petrolio", "etichetta": "Petrolio", "siec": "O4000XBIO", "fossile": True},
                                             {"id": "rinn", "etichetta": "Rinnovabili", "siec": "RA000"},
                                             {"id": "nuc", "etichetta": "Nucleare", "siec": "N900H"}]})
        # quota fossili Italia: (40+35)/100 nell'ultimo anno, (50+75)/150 nel 2000
        assert m["serie"]["IT"][-1][1] == 75.0 and round(m["serie"]["IT"][0][1], 2) == 83.33, m["serie"]["IT"]
        assert m["mix"]["IT"][-1][1] == {"gas": 40.0, "petrolio": 35.0, "rinn": 20.0}
        assert any("Nucleare" in a for a in m["avvisi"])    # componente senza dati: detto, non inventato
    finally:
        aggiorna.scarica_json = originale


def test_regioni():
    import regioni
    def finta(url, **kw):
        if "geoLevel=nuts2" in url:
            regs = {f"IT{c}{n}": [("2023", 5.0 + i), ("2024", 6.0 + i)] for i, (c, n) in enumerate(
                [(c, n) for c in "CFGHI" for n in "12345"][:21])}
            regs["FR10"] = [("2023", 7.0), ("2024", 7.5)]          # altre nazioni: scartate
            return _js_geo(regs)
        return _js_geo({"IT": [("2023", 6.5), ("2024", 6.1)], "EU27_2020": [("2023", 6.0), ("2024", 5.9)]})
    r = regioni.scarica_indicatore(regioni.INDICATORI[0], finta, aggiorna.leggi_jsonstat)
    assert len(r["valori"]) == 21 and "FR10" not in r["valori"] and r["anno"] == "2024"
    assert r["italia"][-1] == ["2024", 6.1] and r["ue"][-1] == ["2024", 5.9]
    # troppe poche regioni: rifiutato
    def poche(url, **kw):
        return _js_geo({"ITC1": [("2024", 1.0)], "IT": [("2024", 1.0)]})
    try:
        regioni.scarica_indicatore(regioni.INDICATORI[0], poche, aggiorna.leggi_jsonstat)
        assert False
    except RuntimeError as e:
        assert "regioni" in str(e)
    gj = {"features": [{"properties": {"codice": "ITH2", "nome": "Provincia Autonoma di Trento"}},
                       {"properties": {"codice": "ITC2", "nome": "Valle d'Aosta/Vallée d'Aoste"}}]}
    assert regioni.nomi_puliti(gj) == {"ITH2": "Trento", "ITC2": "Valle d'Aosta"}

# ---- Bologna: schede delle 4 fermate (risposte FINTE, numeri inventati, forme come le API vere)
import bologna_schede  # noqa: E402


def _jsonstat_citta(valori):
    """valori: {città: {anno: valore}} -> risposta JSON-stat con dimensioni freq, indic_ur, cities, time."""
    citta = list(bologna_schede.CITTA)
    anni = sorted({a for v in valori.values() for a in v})
    val = {}
    for ci, c in enumerate(citta):
        for ti, a in enumerate(anni):
            if a in valori.get(c, {}):
                val[str(ci * len(anni) + ti)] = valori[c][a]
    return {"id": ["freq", "indic_ur", "cities", "time"], "size": [1, 1, len(citta), len(anni)],
            "dimension": {"freq": {"category": {"index": {"A": 0}}}, "indic_ur": {"category": {"index": {"X": 0}}},
                          "cities": {"category": {"index": {c: i for i, c in enumerate(citta)}}},
                          "time": {"category": {"index": {a: i for i, a in enumerate(anni)}}}}, "value": val}


def rete_bologna_finta(url, **k):
    if "eurostat" in url:
        if "DE1061I" in url:   # variazione dei residenti: Catania cambia confini nel 2024
            return _jsonstat_citta({c: {"2023": 0.1, "2024": (47.5 if c == "IT010C" else -0.2), "2025": (0.3 if c == "IT009C" else -0.1)} for c in bologna_schede.CITTA})
        return _jsonstat_citta({c: {"2023": 10.0 + i, "2024": 11.0 + i} for i, c in enumerate(bologna_schede.CITTA)})
    if "/aree-statistiche/" in url:
        return [{"codice_area_statistica": 39, "area_statistica": "AGUCCHI"}]
    if "redditi-per-area-statistica/exports" in url and "group_by" in url:
        return [{"year(anno_reddito)": 2023, "anno": None, "r": 900, "n": 30}, {"year(anno_reddito)": 2024, "anno": None, "r": 1000, "n": 40}]
    if "redditi-per-area-statistica" in url:
        return [{"anno_reddito": "2024", "area_statistica": "Agucchi", "reddito_medio_contribuente": 25000},
                {"anno_reddito": "2023", "area_statistica": "Agucchi", "reddito_medio_contribuente": 24000}]
    if "reddito-mediano" in url:
        return [{"anno": "2024", "area_statistica": "Agucchi", "reddito_imponibile_mediano_dei_contribuenti_residenti": 23000}]
    if "idise" in url:
        return [{"anno": "2023", "area_statistica": "AGUCCHI", "idise": None}, {"anno": "2021", "area_statistica": "AGUCCHI", "idise": 99.5}]
    if "/inflazione/" in url:
        return [{"data": "2026-10", "inflazione_bologna": 1.6, "inflazione_nazionale": 1.5}, {"data": "2025-10", "inflazione_bologna": 1.2, "inflazione_nazionale": 1.3}]
    if "tpl_validazioni_km" in url:
        return [{"periodo": f"{a}-{m:02d}", "validazioni_urbano_bologna": 10, "km_urbano_bologna": 2} for a in (2024, 2025) for m in range(1, 13)] + \
               [{"periodo": "2026-01", "validazioni_urbano_bologna": 10, "km_urbano_bologna": 2}]
    if "bike_noleggi" in url:
        return [{"periodo": f"{a}-{m:02d}", "numero_noleggi_muscolari_e_bike": 5} for a in (2024, 2025) for m in range(1, 13)]
    if "incidenti_new" in url:
        return [{"year(anno)": 2023, "anno": None, "i": 20, "f": 25, "m": 1}, {"year(anno)": 2024, "anno": None, "i": 19, "f": 24, "m": 2}]
    if "raccolta-differenziata" in url:
        return [{"anno": "2024", "raccolta_differenziata_incidenza_sulla_produzione_totale_rsu": 70.0, "raccolta_differenziata_navile": 75.0},
                {"anno": "2025", "raccolta_differenziata_incidenza_sulla_produzione_totale_rsu": 72.4, "raccolta_differenziata_navile": 77.4}]
    if "rifiuti-urbani" in url:
        return [{"anno": "2025", "kilogrami_per_abitante": 514.34}, {"anno": "2024", "kilogrami_per_abitante": 520.0}]
    if "temperature_bologna" in url:
        return [{"year(date)": 2025, "anno": None, "t": 15.52, "n": 365}, {"year(date)": 2024, "anno": None, "t": 15.1, "n": 366}, {"year(date)": 2026, "anno": None, "t": 16.7, "n": 340}]
    raise RuntimeError("url inatteso " + url)


def test_bologna_schede():
    r = bologna_schede.aggiorna(rete_bologna_finta, {})
    s = {x["id"]: x for x in r["schede"]}
    assert s["residenti"]["serie"] == [["2023", 18.0], ["2024", 19.0]]
    assert s["reddito_medio"]["serie"] == [["2023", 30], ["2024", 25]]
    assert s["validazioni_bus"]["serie"] == [["2024", 120], ["2025", 120]]          # il 2026 non è completo
    assert s["temperatura"]["serie"] == [["2024", 15.1], ["2025", 15.5]]
    assert s["inflazione"]["serie"][-1] == ["2026-10", 1.6] and s["inflazione"]["italia"][-1] == ["2026-10", 1.5]
    assert s["differenziata"]["per_quartiere"]["valori"] == {"Navile": 77.4}
    cl = s["stranieri"]["citta"]
    assert cl["valori"]["Milano"]["allargata"] and cl["n_mediana"] == 9 and cl["mediana"] == 17.0
    v = s["variazione_residenti"]["citta"]                                           # Catania: nessun salto nel 2025, resta
    assert "Catania" in v["valori"] and v["valori"]["Bologna"]["v"] == 0.3
    assert bologna_schede.salti_confine({"IT010C": [["2024", 47.5]]}) == {"IT010C": {"2024"}}
    a = r["aree_statistiche"]
    assert a["aree"]["39"]["reddito_medio"] == 25000 and a["aree"]["39"]["idise"] == 99.5 and a["info"]["idise"]["anno"] == "2021"
    # se il Comune non risponde, le sue schede restano quelle di ieri
    def rotta(url, **k):
        if "eurostat" in url:
            return rete_bologna_finta(url)
        raise RuntimeError("giù")
    r2 = bologna_schede.aggiorna(rotta, r)
    s2 = {x["id"]: x for x in r2["schede"]}
    assert s2["reddito_medio"]["stato"] == "non_aggiornato" and s2["residenti"]["stato"] == "ok"
    assert r2["aree_statistiche"]["aree"]["39"]["reddito_medio"] == 25000


if __name__ == "__main__":
    for nome, f in list(globals().items()):
        if nome.startswith("test_"):
            f()
            print("ok", nome)


def test_europa_serie_e_derivati():
    import europa
    serie = {"IT": [["2024", 1.0, None], ["2025", 2.0, "p"]], "DE": [["2023", 5.0, None], ["2025", 6.0, None]]}
    c = europa.compatta(serie)
    assert c["t"] == ["2023", "2024", "2025"] and c["geo"]["IT"] == [None, 1.0, 2.0] and c["geo"]["DE"] == [5.0, None, 6.0]
    m = europa.compatta({"IT": [["2025-10", 1.0], ["2024-12", 2.0], ["2025-02", 3.0]]})
    assert m["t"] == ["2024-12", "2025-02", "2025-10"]
    assert europa._ultimi(serie)["IT"] == ["2025", 2.0, "p", 1.0]

    chiamate = []
    def finto_derivato(d):
        chiamate.append(d["paesi"])
        return {"serie": {"IT": [["2023", 70.0, None], ["2024", 75.0, None]], "FR": [["2024", 45.0, None]]},
                "mix": {"IT": [["2023", {"gas": 40.0}], ["2024", {"gas": 41.0}]]}, "componenti": [{"id": "gas", "etichetta": "Gas"}],
                "dataset_usato": "nrg_bal_c", "filtri_usati": {}}
    st = {}
    out, note = europa.derivati(finto_derivato, [{"id": "mix_energia", "tipo": "mix"}],
                                [{"id": "mix_energia", "stato": "ok", "titolo": "Mix", "sezione": "Energia", "fonte": {"url": "u"}}], st)
    assert len(chiamate[0]) == 28 and chiamate[0][0] == "IT" and chiamate[0][-1] == "EU27_2020"
    assert out["mix_energia"]["valori"]["IT"] == ["2024", 75.0, None, 70.0]
    assert out["mix_energia"]["mix"]["IT"] == ["2024", {"gas": 41.0}]
    assert "BE" in out["mix_energia"]["mancanti"] and st["mix_energia"]["geo"]["FR"] == [None, 45.0]
    # un indicatore che per l'Italia non è riuscito non si calcola per gli altri paesi
    out2, _ = europa.derivati(finto_derivato, [{"id": "x", "tipo": "mix"}], [{"id": "x", "stato": "non_disponibile"}])
    assert out2 == {}


def test_politiche_csv_camera():
    """Formato del file della Camera: una riga per circoscrizione, quattro colonne per ogni lista e coalizione."""
    import politiche
    sig = [f"L{i}" for i in range(12)]
    intest = ["NUMERO   CIRCOSCRIZIONE", "SIGLA   CIRCOSCRIZIONE", "CIRCOSCRIZIONE", "ELETTORI   TOTALI", "VOTANTI", "VOTI   VALIDI",
              "COALIZIONE   L0-L1   (CIFRA ELETTORALE   CIRCOSCRIZIONALE)", "COALIZIONE   L0-L1   (VOTI VALIDI)"]
    for s_ in sig:
        intest += [f"{s_}   (CIFRA ELETTORALE   CIRCOSCRIZIONALE)", f"{s_}   (VOTI VALIDI)", f"{s_}   (VOTI CONTESTATI   E ASSEGNATI UCC)"]
        if s_ in ("L0", "L1"):
            intest.append(f"{s_}   (VOTI PRO QUOTA)")
    righe = [";".join(intest)]
    for n, circ in enumerate(("PIEMONTE 1", "LAZIO 1")):
        cifre = [(12 - i) * 200_000 for i in range(12)]
        r = [str(n + 1), "X", circ, "20000000", "13000000", str(sum(cifre)), str(cifre[0] + cifre[1]), "1"]
        for k, c in enumerate(cifre):
            r += [str(c), str(c - 5), "0"] + (["5"] if k < 2 else [])
        righe.append(";".join(r))
    pol, note = politiche.tutto(lambda url: "\n".join(righe))
    c = pol["camera"]
    assert c["stato"] == "ok", note
    assert c["circoscrizioni"] == 2 and c["liste"][0]["sigla"] == "L0" and c["liste"][0]["voti"] == 4_800_000
    assert c["coalizioni"][0]["nome"] == "L0-L1" and c["coalizioni"][0]["liste"] == ["L0", "L1"] and abs(sum(x["perc"] for x in c["liste"]) - 100) < 0.1
    # se le cifre delle liste non tornano con i voti validi, non si pubblica nulla
    righe[1] = righe[1].replace(";" + str(sum((12 - i) * 200_000 for i in range(12))) + ";", ";1000;", 1)
    pol2, _ = politiche.tutto(lambda url: "\n".join(righe))
    assert pol2["camera"]["stato"] == "non_disponibile" and "campione" in pol2["camera"]


def test_politiche_csv_non_plausibile():
    import politiche
    pol, note = politiche.tutto(lambda url: "LISTA;VOTI\nA;10\nB;5")
    assert pol["camera"]["stato"] == "non_disponibile"


def test_politiche_senato_pagina():
    """Pagina del Ministero: blocchi «CANDIDATI UNINOMINALI» seguiti dalle liste; le liste devono sommare il blocco."""
    import politiche
    def riga(n, v, p):
        return f'<tr><td><img alt="{n}"></td><td>{n}</td><td>{v:,}'.replace(",", ".") + f'</td><td>{p}</td><td></td></tr>'
    liste = [[("A", 7_000_000), ("B", 2_500_000)], [("C", 4_000_000)], [("D", 3_000_000), ("E", 500_000)], [("F", 2_000_000)]]
    tot = sum(v for g in liste for _, v in g)
    html = "<table>"
    for g in liste:
        s_ = sum(v for _, v in g)
        html += f"<tr><td>CANDIDATI UNINOMINALI</td><td>{s_:,}".replace(",", ".") + "</td><td>1,00</td><td>3</td></tr>"
        for n, v in g:
            html += riga(n, v, f"{100 * v / tot:.2f}".replace(".", ","))
    html += "</table>"
    politiche.VOTI_MIN, vecchio = 1_000_000, politiche.VOTI_MIN
    try:
        s = politiche.senato_2022(lambda url: html)
    finally:
        politiche.VOTI_MIN = vecchio
    assert s["stato"] == "ok" and s["liste"][0]["nome"] == "A" and s["coalizioni"][0]["liste"] == ["A", "B"]
    rotto = html.replace("2.500.000", "2.400.000", 1)
    import pytest
    with pytest.raises(ValueError):
        politiche.senato_2022(lambda url: rotto)


def test_radar_temi_citta_bologna():
    import radar
    from datetime import datetime, timezone
    assert radar.temi_citta("Linea rossa del tram, nuovi cantieri in via Marconi") == ["tram", "cantieri"]
    assert radar.temi_citta("Bologna-Inter 2-1, Orsolini decisivo") == []
    adesso = datetime(2026, 12, 16, 6, tzinfo=timezone.utc)
    nuovi = [{"testata": "il Resto del Carlino", "titolo": "Linea rossa del tram, nuovi cantieri in via Marconi", "link": "https://www.ilrestodelcarlino.it/bologna/cronaca/tram-1", "data": "2026-12-15T10:00:00+00:00"},
             {"testata": "il Resto del Carlino", "titolo": "Festa in piazza per i 100 anni della signora Rina", "link": "https://www.ilrestodelcarlino.it/bologna/cronaca/rina-2", "data": "2026-12-15T11:00:00+00:00"},
             {"testata": "ANSA", "titolo": "Cantieri sulla A1 a Firenze, code", "link": "https://www.ansa.it/toscana/x-3", "data": "2026-12-15T12:00:00+00:00"}]
    r = radar.aggiorna_radar(_dati_radar(), {}, adesso=adesso, raccogli_fn=lambda: (nuovi, {}))
    per = {x["link"]: x for x in r["titoli"]}
    assert per["https://www.ilrestodelcarlino.it/bologna/cronaca/tram-1"]["citta"] == ["tram", "cantieri"]
    assert per["https://www.ilrestodelcarlino.it/bologna/cronaca/tram-1"]["bologna"] is True
    assert "https://www.ilrestodelcarlino.it/bologna/cronaca/rina-2" not in per   # nessun tema caldo nominato
    assert "https://www.ansa.it/toscana/x-3" not in per                          # cantieri, ma non a Bologna


def test_radar_temi_caldi_nazionali():
    import radar
    from datetime import datetime, timezone
    assert radar.temi_nazionali("Bruxelles boccia la manovra") == ["ue", "manovra"]
    assert radar.temi_nazionali("Sanremo, ecco i cantanti in gara") == []
    adesso = datetime(2026, 12, 17, 6, tzinfo=timezone.utc)
    nuovi = [{"testata": "ANSA", "titolo": "Riarmo, la Nato chiede più spese militari", "link": "https://www.ansa.it/sito/x-1", "data": "2026-12-16T10:00:00+00:00"},
             {"testata": "ANSA", "titolo": "Sanremo, ecco i cantanti in gara", "link": "https://www.ansa.it/sito/x-2", "data": "2026-12-16T11:00:00+00:00"},
             {"testata": "il Resto del Carlino", "titolo": "Pensionato truffato in centro", "link": "https://www.ilrestodelcarlino.it/bologna/cronaca/p-3", "data": "2026-12-16T12:00:00+00:00"}]
    r = radar.aggiorna_radar(_dati_radar(), {}, adesso=adesso, raccogli_fn=lambda: (nuovi, {}))
    per = {x["link"]: x for x in r["titoli"]}
    assert per["https://www.ansa.it/sito/x-1"]["caldi"] == ["armi"]
    assert "https://www.ansa.it/sito/x-2" not in per                                  # nessun tema caldo nominato
    assert "https://www.ilrestodelcarlino.it/bologna/cronaca/p-3" not in per          # cronaca di Bologna: valgono solo i temi della città


def test_radar_estero_area_e_parole_inglesi():
    import radar
    from datetime import datetime, timezone
    c, a, p = radar.parole_en("EU agrees new defence budget as energy prices climb")
    assert c == ["armi", "energia", "ue", "manovra", "prezzi"] and "economia" in a
    assert ["defence", "difesa"] in p and ["eu", "UE"] in p
    adesso = datetime(2026, 12, 18, 6, tzinfo=timezone.utc)
    nuovi = [{"testata": "Politico Europe", "titolo": "Brussels unveils migration pact", "link": "https://www.politico.eu/a", "data": "2026-12-17T10:00:00+00:00"},
             {"testata": "BBC World", "titolo": "Celebrity wedding in Hollywood", "link": "https://www.bbc.com/b", "data": "2026-12-17T10:00:00+00:00"},
             {"testata": "The Guardian (Europa)", "titolo": "Floods hit Spain", "link": "https://www.theguardian.com/c", "data": "2026-12-17T09:00:00+00:00"},
             {"testata": "The Guardian (Mondo)", "titolo": "Floods hit Spain", "link": "https://www.theguardian.com/c", "data": "2026-12-17T09:00:00+00:00"},
             {"testata": "Eunews", "titolo": "Bruxelles, via libera al piano sui migranti", "link": "https://www.eunews.it/d", "data": "2026-12-17T08:00:00+00:00"}]
    r = radar.aggiorna_estero({}, adesso=adesso, raccogli_fn=lambda: (nuovi, {}))
    per = {x["link"]: x for x in r["titoli"]}
    assert per["https://www.politico.eu/a"]["area"] == "europa" and per["https://www.politico.eu/a"]["caldi"] == ["ue", "migranti"]
    assert "https://www.bbc.com/b" not in per                                      # nessun tema
    assert per["https://www.theguardian.com/c"]["area"] == "europa"                # stesso link in due feed: vale la prima area
    assert per["https://www.eunews.it/d"]["lingua"] == "it" and per["https://www.eunews.it/d"]["parole"] == []


def test_radar_estero_titolo_cambia_area():
    import radar
    assert radar.area_titolo("USA, raid militare nei Caraibi: 3 morti", "europa") == "mondo"
    assert radar.area_titolo("ECB raises rates amid Iran war", "europa") == "europa"      # nomina anche l'Europa: resta
    assert radar.area_titolo("Germany's coalition agrees pension reform", "mondo") == "europa"
    assert radar.area_titolo("Floods hit the coast", "mondo") == "mondo"


def test_btp30_legge_zip_banca_italia():
    import io, zipfile, btp30
    csvt = ('"DATA_OSS";"MFN_BMK.M.020.922.0.EUR.210";"MFN_BMK.M.020.922.0.EUR.230"\n'
            '"2026/10/31";"4.67973";"5.13126"\n"2026/09/30";"4.3622";"5.00993"\n"2026/08/31";"4.1";""\n')
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w") as z:
        z.writestr("20261211_101010-TIMESERIES-MULTICUBE.csv", csvt)
        z.writestr("BMK0100_LEGEND.csv", "x")
    assert btp30.leggi_zip(b.getvalue()) == [["2026-09", 5.01, None], ["2026-10", 5.13, None]]
