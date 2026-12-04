"""
Elezioni comunali di Bologna: dati ufficiali dal portale open data del Comune.

- Risultati 2021: voti ai candidati sindaco e alle liste (per sezione, sommati).
- Affluenza 2021 per quartiere (sezioni elettorali collegate al quartiere).
- Storico dell'affluenza alle comunali (primo turno), per gli anni pubblicati.

Come per gli altri dati del Comune, i nomi delle colonne non sono documentati:
il programma riconosce i campi dal nome/etichetta, fa i conti e li sottopone a
controlli di plausibilità. Se un controllo fallisce il dato NON viene pubblicato
e nel registro resta scritto il motivo.
"""

import re

from bologna import BASE, PORTALE, NUMERICI, campi, cerca, norm, RIGHE_TOTALE

DS_SINDACI = "elezioni-amministrative-2021-risultati-votazioni-candidati-sindaci"
DS_LISTE = "elezioni-amministrative-2021-voti-alle-liste-per-il-consiglio-comunale"
DS_AFFLUENZA = "elezioni-amministrative-2021-affluenza"
DS_SEZIONI = "elezioni-amministrative-2021-sezioni-elettorali"

# Controlli di plausibilità per il Comune di Bologna
ELETTORI_MIN, ELETTORI_MAX = 250_000, 420_000
VALIDI_MIN, VALIDI_MAX = 90_000, 300_000

QUARTIERI = [
    ("Borgo Panigale-Reno", ("borgo panigale", "reno")),
    ("Navile", ("navile",)),
    ("Porto-Saragozza", ("porto", "saragozza")),
    ("San Donato-San Vitale", ("san donato", "san vitale")),
    ("Santo Stefano", ("santo stefano",)),
    ("Savena", ("savena",)),
]

NON_CANDIDATI = re.compile(r"sezion|elettor|iscritt|votant|scheda|schede|bianc|null|contest|valid|totale|quartier|"
                           r"\banno\b|codice|\bcod\b|\bid\b|perc|\bore\b|orario|maschi|femmin|aventi|differenz|solo sindac|\bsolo\b", re.I)


def quartiere_canonico(v):
    n = norm(v)
    for nome, chiavi in QUARTIERI:
        if any(k in n for k in chiavi):
            return nome
    return None


def righe_tutte(scarica_json, ds):
    r = scarica_json(f"{BASE}/catalog/datasets/{ds}/exports/json", tentativi=2, attesa=5)
    if not isinstance(r, list):
        raise RuntimeError("risposta inattesa")
    return r


def _etichetta(f):
    return norm(f.get("label", "")) + " " + norm(f["name"])


def _num(v):
    if v is None or v == "":
        return None
    try:
        return float(str(v).replace(",", "."))
    except ValueError:
        return None


def _campo(fields, regex, tipi=None, escludi=None):
    for f in fields:
        l = _etichetta(f)
        if tipi and f.get("type") not in tipi:
            continue
        if escludi and re.search(escludi, l):
            continue
        if re.search(regex, l):
            return f["name"]
    return None


def _riga_totale(r, fields):
    for f in fields:
        v = r.get(f["name"])
        if f.get("type") == "text" and isinstance(v, str) and RIGHE_TOTALE.match(v.strip()):
            return True
    return False


def voti_per_nome(righe, fields, regex_nome, note, etichetta):
    """Somma dei voti per candidato o per lista. Riconosce due formati:
    - lungo: una colonna con il nome e una con i voti (una riga per sezione e nome);
    - largo: una colonna numerica per ciascun nome (una riga per sezione).
    Restituisce (totali {nome: voti}, per_sezione {sezione: {nome: voti}}, campo_sezione)."""
    sez = _campo(fields, r"sezion", escludi=r"quartier|indirizz|descr")
    righe = [r for r in righe if not _riga_totale(r, fields)]
    testo = [f for f in fields if f.get("type") == "text" and re.search(regex_nome, _etichetta(f))
             and not re.search(r"sezion|quartier|indirizz", _etichetta(f))]
    voti = _campo(fields, r"\bvoti\b", tipi=NUMERICI, escludi=r"preferenz|perc|valid|totale|null|bianc")
    tot, per_sez = {}, {}
    if testo and voti:
        cognome = next((f["name"] for f in testo if "cognome" in _etichetta(f)), None)
        nome = next((f["name"] for f in testo if re.search(r"\bnome\b", _etichetta(f)) and f["name"] != cognome), None)
        for r in righe:
            if cognome and nome:
                chi = f"{r.get(cognome) or ''} {r.get(nome) or ''}".strip()
            else:
                chi = str(r.get(testo[0]["name"]) or "").strip()
            v = _num(r.get(voti))
            if not chi or v is None:
                continue
            tot[chi] = tot.get(chi, 0) + v
            if sez:
                d = per_sez.setdefault(str(r.get(sez)), {})
                d[chi] = d.get(chi, 0) + v
        note.append(f"{etichetta}: formato lungo (nome «{testo[0]['name']}», voti «{voti}»)")
    else:
        colonne = [f for f in fields if f.get("type") in NUMERICI and not NON_CANDIDATI.search(_etichetta(f))]
        if len(colonne) < 2:
            raise RuntimeError(f"{etichetta}: colonne non riconosciute ({[f['name'] for f in fields]})")
        for r in righe:
            for f in colonne:
                v = _num(r.get(f["name"]))
                if v is None:
                    continue
                chi = f.get("label") or f["name"]
                tot[chi] = tot.get(chi, 0) + v
                if sez:
                    d = per_sez.setdefault(str(r.get(sez)), {})
                    d[chi] = d.get(chi, 0) + v
        note.append(f"{etichetta}: formato largo ({len(colonne)} colonne di voti)")
    tot = {k: int(round(v)) for k, v in tot.items() if v > 0}
    return tot, per_sez, sez


SESSO = re.compile(r"(^|_| )(maschi|maschile|femmine|femminile|m|f)(?=_| |$)", re.I)


def _gruppi(fields, regex, escludi=r"perc|%"):
    """Colonne numeriche che misurano la stessa cosa, eventualmente divise per sesso
    (es. elettori_maschi + elettrici_femmine): restituisce {gruppo: [colonne]}."""
    g = {}
    for f in fields:
        l = _etichetta(f)
        if f.get("type") not in NUMERICI or not re.search(regex, l) or re.search(escludi, l):
            continue
        chiave = SESSO.sub(" ", norm(f["name"]).replace(" ", "_")).replace("elettric", "elettor")
        chiave = re.sub(r"[_ ]+", " ", chiave).strip()
        g.setdefault(chiave, []).append(f["name"])
    # se nel gruppo c'è già il totale (colonna senza indicazione del sesso) si usa solo quello
    for k, cols in g.items():
        totali = [c for c in cols if not SESSO.search(norm(c).replace(" ", "_"))]
        if totali and len(totali) < len(cols):
            g[k] = totali[:1]
    return g


def votanti_per_sezione(righe, fields, note):
    """Affluenza: elettori e votanti finali per sezione.
    Se ci sono più rilevazioni (ore 12, 19, 23, chiusura) si prende quella con più votanti,
    cioè la chiusura dei seggi. Se elettori e votanti sono divisi per sesso, si sommano."""
    nomi = [f["name"] for f in fields]
    sez = _campo(fields, r"sezion", escludi=r"quartier|indirizz|descr")
    righe = [r for r in righe if not _riga_totale(r, fields)]

    def somma(r, cols):
        return sum(_num(r.get(c)) or 0 for c in cols)

    def migliore(gruppi):
        return max(gruppi.values(), key=lambda cols: sum(somma(r, cols) for r in righe)) if gruppi else None

    g_el = _gruppi(fields, r"elettor|elettric|iscritt|aventi")
    el_cols = migliore(g_el)
    if not el_cols:
        raise RuntimeError(f"affluenza: colonna degli elettori non trovata {nomi}")
    tempo = _campo(fields, r"\bora\b|orario|rilevaz|\bore\b", tipi=("text", "date", "datetime"))
    g_vo = _gruppi(fields, r"votant|\bore\b|affluen|rilev")
    g_vo = {k: v for k, v in g_vo.items() if not set(v) & set(el_cols)}
    if not g_vo:
        # Alcune tabelle (es. 2011) non hanno i votanti ma hanno le schede scrutinate:
        # votanti = voti validi + schede bianche + schede nulle + voti contestati.
        # Le «voti_nulli» NON si sommano: possono sovrapporsi alle schede nulle.
        parti = [_campo(fields, r) for r in (r"\bvoti validi\b", r"schede bianche", r"schede nulle")]
        if all(parti):
            cont = _campo(fields, r"contestat")
            g_vo = {"votanti ricostruiti": parti + ([cont] if cont else [])}
            note.append("votanti ricostruiti: " + " + ".join(g_vo["votanti ricostruiti"]))
        else:
            raise RuntimeError(f"affluenza: colonna dei votanti non trovata {nomi}")
    per_sez = {}
    if tempo and len(g_vo) == 1:
        cols = list(g_vo.values())[0]
        per_ora = {}
        for r in righe:
            per_ora.setdefault(r.get(tempo), []).append(r)
        finale = max(per_ora, key=lambda k: sum(somma(r, cols) for r in per_ora[k]))
        for r in per_ora[finale]:
            per_sez[str(r.get(sez))] = (somma(r, el_cols), somma(r, cols))
        note.append(f"affluenza: rilevazione finale «{finale}»")
    else:
        vo_cols = migliore(g_vo)
        for r in righe:
            e, v = somma(r, el_cols), somma(r, vo_cols)
            k = str(r.get(sez)) if sez else str(len(per_sez))
            pe, pv = per_sez.get(k, (0, 0))
            per_sez[k] = (max(pe, e), max(pv, v))
        note.append(f"affluenza: elettori {el_cols}, votanti {vo_cols}")
    return per_sez


def controlla_affluenza(elettori, votanti):
    if not (ELETTORI_MIN <= elettori <= ELETTORI_MAX):
        raise RuntimeError(f"elettori non plausibili: {elettori:.0f}")
    if not (0.25 <= votanti / elettori <= 0.95):
        raise RuntimeError(f"affluenza non plausibile: {votanti / elettori:.3f}")


def sezioni_quartiere(scarica_json, note, campi_ris, righe_ris):
    """Sezione elettorale -> quartiere: prima dalla tabella dei risultati, poi da quella delle sezioni."""
    q = _campo(campi_ris, r"quartier", tipi=("text",))
    s = _campo(campi_ris, r"sezion", escludi=r"quartier|indirizz|descr")
    if q and s:
        m = {str(r.get(s)): quartiere_canonico(r.get(q) or "") for r in righe_ris}
        if sum(1 for v in m.values() if v) > 0.8 * len(m):
            note.append("quartieri: dalla tabella dei risultati")
            return m
    for ds in [DS_SEZIONI] + [d["id"] for d in cerca(scarica_json, ["sezioni elettorali"]) if "2021" in d["id"]]:
        try:
            f = campi(scarica_json, ds)
            q, s = _campo(f, r"quartier", tipi=("text",)), _campo(f, r"sezion", escludi=r"quartier|indirizz|descr")
            if not (q and s):
                continue
            m = {str(r.get(s)): quartiere_canonico(r.get(q) or "") for r in righe_tutte(scarica_json, ds)}
            if sum(1 for v in m.values() if v) > 0.8 * len(m):
                note.append(f"quartieri: da {ds}")
                return m
        except Exception as e:
            note.append(f"quartieri: {ds} non utilizzabile ({str(e)[:120]})")
    note.append("quartieri: collegamento sezione-quartiere non trovato")
    return {}


def _ordina(tot):
    somma = sum(tot.values())
    return [{"nome": k, "voti": v, "perc": round(100 * v / somma, 2)} for k, v in sorted(tot.items(), key=lambda x: -x[1])], somma


def comunali_2021(scarica_json):
    note, out = [], {"anno": 2021, "data": "3-4 ottobre 2021", "fonti": []}
    f_s = campi(scarica_json, DS_SINDACI)
    r_s = righe_tutte(scarica_json, DS_SINDACI)
    tot_s, sez_s, _ = voti_per_nome(r_s, f_s, r"candidat|sindac|nominativ|cognome|\bnome\b|descriz", note, "sindaci")
    sindaci, validi = _ordina(tot_s)
    if not (VALIDI_MIN <= validi <= VALIDI_MAX) or not (2 <= len(sindaci) <= 25):
        raise RuntimeError(f"voti ai sindaci non plausibili: {validi} voti, {len(sindaci)} candidati")
    out.update(sindaci=sindaci, voti_validi_sindaco=validi)
    out["fonti"].append(PORTALE.format(DS_SINDACI))
    try:
        f_l = campi(scarica_json, DS_LISTE)
        tot_l, _, _ = voti_per_nome(righe_tutte(scarica_json, DS_LISTE), f_l, r"lista|denominaz|contrassegn|descriz", note, "liste")
        liste, validi_l = _ordina(tot_l)
        if VALIDI_MIN <= validi_l <= validi * 1.02 and len(liste) >= 2:
            out.update(liste=liste, voti_validi_liste=validi_l)
            out["fonti"].append(PORTALE.format(DS_LISTE))
        else:
            note.append(f"liste scartate: {validi_l} voti, {len(liste)} liste")
    except Exception as e:
        note.append(f"liste non disponibili: {str(e)[:200]}")
    # affluenza e quartieri
    try:
        f_a = campi(scarica_json, DS_AFFLUENZA)
        r_a = righe_tutte(scarica_json, DS_AFFLUENZA)
        aff = votanti_per_sezione(r_a, f_a, note)
        elettori = sum(e for e, _ in aff.values())
        votanti = sum(v for _, v in aff.values())
        controlla_affluenza(elettori, votanti)
        out.update(elettori=int(elettori), votanti=int(votanti), affluenza=round(100 * votanti / elettori, 2))
        out["fonti"].append(PORTALE.format(DS_AFFLUENZA))
        mappa = sezioni_quartiere(scarica_json, note, f_a, r_a)
        if not mappa:
            mappa = sezioni_quartiere(scarica_json, note, f_s, r_s)
        if mappa:
            q = {}
            for s, (e, v) in aff.items():
                nome = mappa.get(s)
                d = q.setdefault(nome or "non attribuite", {"elettori": 0, "votanti": 0, "sindaci": {}})
                d["elettori"] += e
                d["votanti"] += v
            for s, voti in sez_s.items():
                nome = mappa.get(s)
                d = q.setdefault(nome or "non attribuite", {"elettori": 0, "votanti": 0, "sindaci": {}})
                for k, v in voti.items():
                    d["sindaci"][k] = d["sindaci"].get(k, 0) + v
            righe_q = []
            for nome, _ in QUARTIERI:
                d = q.get(nome)
                if not d or not d["elettori"]:
                    continue
                tv = sum(d["sindaci"].values())
                righe_q.append({"quartiere": nome, "elettori": int(d["elettori"]), "votanti": int(d["votanti"]),
                                "affluenza": round(100 * d["votanti"] / d["elettori"], 2),
                                "sindaci": {k: round(100 * v / tv, 2) for k, v in d["sindaci"].items()} if tv else {}})
            attribuiti = sum(r["elettori"] for r in righe_q)
            if len(righe_q) == 6 and attribuiti > 0.9 * elettori:
                out["quartieri"] = righe_q
                na = q.get("non attribuite")
                if na and na["elettori"]:
                    out["quartieri_non_attribuiti"] = {"elettori": int(na["elettori"]), "votanti": int(na["votanti"])}
            else:
                note.append(f"quartieri scartati: {len(righe_q)} quartieri, {attribuiti:.0f} elettori attribuiti su {elettori:.0f}")
    except Exception as e:
        note.append(f"affluenza 2021 non disponibile: {str(e)[:200]}")
    out["stato"] = "ok"
    return out, note


ESCLUDI_STORICO = re.compile(r"ballottag|secondo turno|quartier|circoscriz|referend|europe|politic|regional|wifi|preferenz", re.I)


def affluenza_storica(scarica_json):
    note, anni = [], {}
    trovati = cerca(scarica_json, ["affluenza amministrative", "elezioni amministrative affluenza", "affluenza consiglio comunale"])
    for d in trovati:
        testo = f"{d['titolo']} {d['id']}"
        m = re.search(r"(19|20)\d\d", testo)
        if not m or "affluenz" not in testo.lower() or ESCLUDI_STORICO.search(testo):
            continue
        anno = int(m.group(0))
        try:
            fields = d["fields"] or campi(scarica_json, d["id"])
            nn = []
            aff = votanti_per_sezione(righe_tutte(scarica_json, d["id"]), fields, nn)
            e = sum(x for x, _ in aff.values())
            v = sum(y for _, y in aff.values())
            controlla_affluenza(e, v)
        except Exception as ex:
            msg = str(ex)
            if "elettori non trovata" in msg:
                msg = "la tabella non contiene il numero degli elettori, quindi l'affluenza non si può calcolare"
            note.append(f"{d['id']}: scartato ({msg[:700]})")
            continue
        prima = anni.get(anno)
        # se per lo stesso anno ci sono più tabelle si preferisce quella del Consiglio comunale
        if prima is None or "consiglio" in testo.lower():
            anni[anno] = {"anno": anno, "elettori": int(e), "votanti": int(v), "affluenza": round(100 * v / e, 2),
                          "fonte": PORTALE.format(d["id"]), "titolo": d["titolo"],
                          "ricostruito": any(x.startswith("votanti ricostruiti") for x in nn)}
    note.append(f"storico affluenza: anni {sorted(anni)}")
    return [anni[a] for a in sorted(anni)], note


def tutto(scarica_json):
    out, note = {}, []
    try:
        c, n = comunali_2021(scarica_json)
        out["comunali_2021"] = c
        note += n
    except Exception as e:
        out["comunali_2021"] = {"stato": "non_disponibile", "errore": str(e)[:300]}
        note.append(f"comunali 2021: {str(e)[:300]}")
    try:
        s, n = affluenza_storica(scarica_json)
        out["affluenza_storica"] = s
        note += n
    except Exception as e:
        out["affluenza_storica"] = []
        note.append(f"storico affluenza: {str(e)[:200]}")
    out["note"] = note
    return out
