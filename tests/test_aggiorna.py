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
    u = aggiorna.url_eurostat(ind, ["IT", "EU27_2020"])
    assert "prc_hicp_manr" in u and "geo=IT" in u and "geo=EU27_2020" in u and "coicop=CP00" in u


if __name__ == "__main__":
    for nome, f in list(globals().items()):
        if nome.startswith("test_"):
            f()
            print("ok", nome)
