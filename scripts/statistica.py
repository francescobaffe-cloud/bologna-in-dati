"""
Piccolo motore di regressione in Python puro (nessuna installazione richiesta).

Stima: y = b * x (+ controlli) con
- «pooled»: tutti i dati insieme, con costante;
- «fe»: effetti fissi per unità (paese) = trasformazione within (si sottrae la media di ogni paese);
- «fe2»: effetti fissi per paese e per anno (within per paese + variabili indicatrici di anno,
  a loro volta trasformate within: equivale per il teorema di Frisch-Waugh-Lovell a includere
  sia le dummy di paese sia quelle di anno).

Errori standard robusti per cluster (paese), con la correzione per campioni piccoli
G/(G-1) * (N-1)/(N-K) usata da Stata; p-value e intervalli con t di Student a G-1 gradi di libertà.
K conta i regressori più la costante, non gli effetti fissi assorbiti (come xtreg, fe vce(cluster)).
"""

import math


# ------------------------------------------------------------------ algebra minima
def _trasposta(a):
    return [list(r) for r in zip(*a)]


def _prodotto(a, b):
    bt = _trasposta(b)
    return [[sum(x * y for x, y in zip(r, c)) for c in bt] for r in a]


def _inversa(m):
    n = len(m)
    a = [list(map(float, r)) + [1.0 if i == j else 0.0 for j in range(n)] for i, r in enumerate(m)]
    for c in range(n):
        p = max(range(c, n), key=lambda r: abs(a[r][c]))
        if abs(a[p][c]) < 1e-12:
            raise ValueError("matrice singolare (regressori collineari)")
        a[c], a[p] = a[p], a[c]
        piv = a[c][c]
        a[c] = [v / piv for v in a[c]]
        for r in range(n):
            if r != c and a[r][c] != 0:
                f = a[r][c]
                a[r] = [vr - f * vc for vr, vc in zip(a[r], a[c])]
    return [r[n:] for r in a]


# ------------------------------------------------------------------ distribuzione t di Student
def _betacf(a, b, x):
    mx, eps, fpmin = 300, 3e-14, 1e-300
    qab, qap, qam = a + b, a + 1, a - 1
    c, d = 1.0, 1 - qab * x / qap
    d = 1 / (d if abs(d) > fpmin else fpmin)
    h = d
    for m in range(1, mx + 1):
        m2 = 2 * m
        aa = m * (b - m) * x / ((qam + m2) * (a + m2))
        d = 1 + aa * d
        d = 1 / (d if abs(d) > fpmin else fpmin)
        c = 1 + aa / c
        c = c if abs(c) > fpmin else fpmin
        h *= d * c
        aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2))
        d = 1 + aa * d
        d = 1 / (d if abs(d) > fpmin else fpmin)
        c = 1 + aa / c
        c = c if abs(c) > fpmin else fpmin
        dl = d * c
        h *= dl
        if abs(dl - 1) < eps:
            break
    return h


def _ibeta(a, b, x):
    if x <= 0:
        return 0.0
    if x >= 1:
        return 1.0
    lb = math.lgamma(a + b) - math.lgamma(a) - math.lgamma(b) + a * math.log(x) + b * math.log(1 - x)
    if x < (a + 1) / (a + b + 2):
        return math.exp(lb) * _betacf(a, b, x) / a
    return 1 - math.exp(lb) * _betacf(b, a, 1 - x) / b


def p_t(t, df):
    """p-value a due code della t di Student."""
    return _ibeta(df / 2, 0.5, df / (df + t * t))


def t_critico(df, alfa=0.05):
    lo, hi = 0.0, 50.0
    for _ in range(100):
        m = (lo + hi) / 2
        if p_t(m, df) > alfa:
            lo = m
        else:
            hi = m
    return (lo + hi) / 2


# ------------------------------------------------------------------ stima
def _demean(valori, gruppi):
    somme, conti = {}, {}
    for v, g in zip(valori, gruppi):
        somme[g] = somme.get(g, 0.0) + v
        conti[g] = conti.get(g, 0) + 1
    return [v - somme[g] / conti[g] for v, g in zip(valori, gruppi)]


def regressione(righe, y, x, unita="paese", tempo="anno", modello="fe"):
    """righe: lista di dict. Restituisce coefficiente di x, errore standard cluster, t, p, IC 95%,
    R² (within per i modelli a effetti fissi), N, numero di cluster, periodo."""
    dati = [r for r in righe if r.get(y) is not None and r.get(x) is not None]
    n = len(dati)
    yy = [float(r[y]) for r in dati]
    xx = [float(r[x]) for r in dati]
    g = [r[unita] for r in dati]
    t = [r[tempo] for r in dati]
    colonne_nomi = [x]
    if modello == "pooled":
        X = [[1.0, v] for v in xx]
        Y = yy
        k = 2
        idx = 1
    else:
        Y = _demean(yy, g)
        colonne = [_demean(xx, g)]
        if modello == "fe2":
            anni = sorted(set(t))[1:]   # un anno di riferimento escluso
            for a in anni:
                d = [1.0 if ti == a else 0.0 for ti in t]
                colonne.append(_demean(d, g))
                colonne_nomi.append(f"anno {a}")
        X = [list(r) for r in zip(*colonne)]
        k = len(colonne) + 1          # + costante, come in xtreg
        idx = 0
    XtX = _prodotto(_trasposta(X), X)
    inv = _inversa(XtX)
    XtY = [[sum(r[j] * v for r, v in zip(X, Y))] for j in range(len(X[0]))]
    b = [r[0] for r in _prodotto(inv, XtY)]
    e = [v - sum(bj * xj for bj, xj in zip(b, r)) for v, r in zip(Y, X)]
    # varianza robusta per cluster
    cl = {}
    for ri, ei, gi in zip(X, e, g):
        s = cl.setdefault(gi, [0.0] * len(ri))
        for j, xv in enumerate(ri):
            s[j] += xv * ei
    meat = [[sum(s[i] * s[j] for s in cl.values()) for j in range(len(X[0]))] for i in range(len(X[0]))]
    G = len(cl)
    corr = (G / (G - 1)) * ((n - 1) / (n - k))
    V = _prodotto(_prodotto(inv, meat), inv)
    se = math.sqrt(max(V[idx][idx] * corr, 0.0))
    coef = b[idx]
    tt = coef / se if se > 0 else float("nan")
    df = G - 1
    p = p_t(abs(tt), df) if se > 0 else float("nan")
    tc = t_critico(df)
    ym = sum(Y) / n
    sst = sum((v - ym) ** 2 for v in Y) if modello == "pooled" else sum(v * v for v in Y)
    ssr = sum(v * v for v in e)
    r2 = 1 - ssr / sst if sst > 0 else float("nan")
    out = {"modello": modello, "coef": coef, "se": se, "t": tt, "p": p, "ic95": [coef - tc * se, coef + tc * se],
           "r2": r2, "n": n, "cluster": G, "periodo": [min(t), max(t)] if t else None}
    if modello == "pooled":
        out["costante"] = b[0]
    return out


def ols_semplice(righe, y, x):
    """Regressione semplice con errori standard classici (per una sola serie, es. l'Italia).
    Si usa solo come descrizione: con serie storiche gli errori possono essere correlati nel tempo."""
    dati = [r for r in righe if r.get(y) is not None and r.get(x) is not None]
    n = len(dati)
    if n < 8:
        return None
    xs = [float(r[x]) for r in dati]
    ys = [float(r[y]) for r in dati]
    mx, my = sum(xs) / n, sum(ys) / n
    sxx = sum((v - mx) ** 2 for v in xs)
    b = sum((a - mx) * (c - my) for a, c in zip(xs, ys)) / sxx
    a0 = my - b * mx
    e = [c - a0 - b * a for a, c in zip(xs, ys)]
    s2 = sum(v * v for v in e) / (n - 2)
    se = math.sqrt(s2 / sxx)
    tt = b / se
    r = sum((a - mx) * (c - my) for a, c in zip(xs, ys)) / math.sqrt(sxx * sum((c - my) ** 2 for c in ys))
    return {"coef": b, "costante": a0, "se": se, "t": tt, "p": p_t(abs(tt), n - 2), "n": n, "r": r,
            "periodo": [min(d["anno"] for d in dati), max(d["anno"] for d in dati)]}
