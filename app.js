/* Bologna, Italia e UE: un po' di dati — legge data/indicatori.json e disegna le schede. */
(function () {
  "use strict";

  var MESI = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio",
    "agosto", "settembre", "ottobre", "novembre", "dicembre"];
  var TRIM = ["I", "II", "III", "IV"];
  var NOMI_PAESI = { IT: "Italia", EU27_2020: "Media UE", DE: "Germania", BO: "Bologna" };
  var COLORI = { IT: "var(--verde)", EU27_2020: "var(--ue-blu)", DE: "var(--grigio)", BO: "var(--rosso)" };
  var STATI = { p: "provvisorio", e: "stimato", b: "discontinuità nella serie", d: "definizione diversa", u: "bassa affidabilità", c: "riservato" };
  var ORDINE_SEZIONI = ["Prezzi", "Redditi e bollette", "Casa", "Tassi e BCE", "Crescita", "Lavoro", "Conti pubblici e finanza", "Armi e difesa", "Manovra e tasse", "Pensioni", "Sanità", "Società", "Sicurezza", "Trasporti", "Energia", "Ambiente"];

  function statoTesto(f) { return String(f).split("").map(function (c) { return STATI[c] || c; }).join(", "); }
  // Frase che dice per quali territori il dato è stimato, provvisorio o poco affidabile (segni della fonte)
  function notaStati(valori, nome, chi) {
    var g = {};
    Object.keys(valori || {}).forEach(function (c) { var f = valori[c] && valori[c][2]; if (f) String(f).split("").forEach(function (x) { if (STATI[x]) (g[x] = g[x] || []).push(nome(c)); }); });
    var parti = ["e", "p", "u", "b", "d"].filter(function (x) { return g[x]; }).map(function (x) { var l = g[x]; return "dato " + STATI[x] + " per " + (l.length <= 6 ? l.join(", ") : l.length + " " + (chi || "territori")); });
    return parti.length ? "Segnalato dalla fonte: " + parti.join("; ") + "." : "";
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function slug(s) { return s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); }

  function numero(v, dec) {
    if (v == null || isNaN(v)) return "n.d.";
    return Number(v).toLocaleString("it-IT", { minimumFractionDigits: dec, maximumFractionDigits: dec });
  }

  function numeroGrande(v) {
    if (v == null || isNaN(v)) return "n.d.";
    var a = Math.abs(v);
    if (a >= 1e9) return numero(v / 1e9, a >= 1e11 ? 0 : 1) + " miliardi";
    if (a >= 1e6) return numero(v / 1e6, 2) + " milioni";
    return numero(Math.round(v), 0);
  }
  function simile(a, b) {
    if (!a || !b) return false;
    if (a === b || a.indexOf(b) === 0 || b.indexOf(a) === 0) return true;
    var ta = a.split("-").filter(function (t) { return t.length > 3 && ["quartiere", "zona", "area"].indexOf(t) < 0; });
    var tb = b.split("-");
    return ta.some(function (t) { return tb.indexOf(t) >= 0; });
  }

  // "2026-10" | "2026M10" | "2026-Q3" | "2026Q3" | "2025"
  function scomponi(t) {
    var sm = /^(\d{4})-?S(\d)$/.exec(t);
    if (sm) return { anno: +sm[1], mese: null, trim: null, sem: +sm[2] };
    var m = /^(\d{4})(?:[-M]?(\d{1,2})|-?Q(\d))?$/.exec(t);
    if (!m) return null;
    return { anno: +m[1], mese: m[2] ? +m[2] : null, trim: m[3] ? +m[3] : null };
  }
  function suffisso(unita) {
    if (unita === "%") return "%";
    if (/€ per kWh/.test(unita || "")) return " €/kWh";
    if (/^euro/.test(unita || "")) return " €";
    return "";
  }
  function euro(v) { return v.toLocaleString("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: v >= 1000 ? 0 : 2 }); }
  function periodo(t) {
    var p = scomponi(t);
    if (!p) return t;
    if (p.sem) return p.sem + "° semestre " + p.anno;
    if (p.mese) return MESI[p.mese - 1] + " " + p.anno;
    if (p.trim) return TRIM[p.trim - 1] + " trimestre " + p.anno;
    return String(p.anno);
  }
  function annoPrima(t) {
    var p = scomponi(t);
    if (!p) return null;
    return t.replace(String(p.anno), String(p.anno - 1));
  }
  function trova(serie, t) {
    if (!serie) return null;
    for (var i = 0; i < serie.length; i++) if (serie[i][0] === t) return serie[i];
    return null;
  }

  // ---------------------------------------------------------- grafico SVG
  function grafico(ind) {
    var paesi = Object.keys(ind.serie || {});
    if (!paesi.length) return "";
    var it = ind.principale && ind.serie[ind.principale] ? ind.principale : paesi.indexOf("IT") >= 0 ? "IT" : paesi[0];
    var tempi = (ind.serie[it] || []).map(function (r) { return r[0]; });
    if (tempi.length < 2) return "";
    var W = 320, H = 120, ml = 34, mr = 6, mt = 8, mb = 20;
    var tutti = [];
    paesi.forEach(function (p) { ind.serie[p].forEach(function (r) { if (tempi.indexOf(r[0]) >= 0) tutti.push(r[1]); }); });
    var min = Math.min.apply(null, tutti), max = Math.max.apply(null, tutti);
    ml = Math.max(34, 6 * numero(max, ind.decimali > 1 ? 1 : ind.decimali).length + 8);
    if (min > 0 && min / (max || 1) < 0.5) min = 0;
    if (max === min) { max += 1; min -= 1; }
    var pad = (max - min) * 0.08; min -= pad; max += pad;
    var x = function (i) { return ml + (W - ml - mr) * i / (tempi.length - 1); };
    var y = function (v) { return mt + (H - mt - mb) * (1 - (v - min) / (max - min)); };
    var linee = "";
    paesi.forEach(function (p) {
      var pts = [];
      ind.serie[p].forEach(function (r) { var i = tempi.indexOf(r[0]); if (i >= 0) pts.push(x(i).toFixed(1) + "," + y(r[1]).toFixed(1)); });
      var principale = p === it;
      var col = COLORI[p] || (principale ? "#B5651D" : "var(--grigio)");
      if (principale && pts.length > 1) {
        var base = (H - mb).toFixed(1);
        linee += '<polygon style="fill:' + col + '" fill-opacity="0.09" points="' + pts[0].split(",")[0] + "," + base + " " + pts.join(" ") + " " + pts[pts.length - 1].split(",")[0] + "," + base + '"/>';
      }
      linee += '<polyline fill="none" style="stroke:' + col + '" stroke-width="' + (principale ? 2.4 : 1.8) + '"' +
        (principale ? "" : ' stroke-dasharray="5 3"') + ' points="' + pts.join(" ") + '"/>';
      if (p === "EU27_2020" && pts.length) { var u = pts[pts.length - 1].split(","); linee += '<circle cx="' + u[0] + '" cy="' + u[1] + '" r="3.5" fill="#FFCC00" stroke="#003399" stroke-width="1.2"/>'; }
    });
    var zero = (min < 0 && max > 0) ? '<line x1="' + ml + '" x2="' + (W - mr) + '" y1="' + y(0).toFixed(1) + '" y2="' + y(0).toFixed(1) + '" stroke="#C5CCD4"/>' : "";
    var assi = '<text x="' + (ml - 4) + '" y="' + (y(max - pad) + 4).toFixed(1) + '" text-anchor="end" font-size="10" fill="#5B6470">' + numero(max - pad, ind.decimali > 1 ? 1 : ind.decimali) + '</text>' +
      '<text x="' + (ml - 4) + '" y="' + (y(min + pad) + 4).toFixed(1) + '" text-anchor="end" font-size="10" fill="#5B6470">' + numero(min + pad, ind.decimali > 1 ? 1 : ind.decimali) + '</text>' +
      '<text x="' + ml + '" y="' + (H - 4) + '" font-size="10" fill="#5B6470">' + esc(periodo(tempi[0])) + '</text>' +
      '<text x="' + (W - mr) + '" y="' + (H - 4) + '" text-anchor="end" font-size="10" fill="#5B6470">' + esc(periodo(tempi[tempi.length - 1])) + '</text>';
    var etichetta = ind.titolo + ": andamento da " + periodo(tempi[0]) + " a " + periodo(tempi[tempi.length - 1]);
    var legenda = paesi.map(function (p) {
      return '<span><i style="background:' + (COLORI[p] || (p === it ? "#B5651D" : "var(--grigio)")) + '"></i>' + esc((ind.nomi && ind.nomi[p]) || NOMI_PAESI[p] || NOMI_UE[p] || p) + "</span>";
    }).join("");
    return '<div class="grafico"><svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(etichetta) + '">' + zero + linee + assi + '</svg><div class="legenda">' + legenda + "</div></div>";
  }

  // nei numeri a LED il punto delle migliaia è disegnato in un carattere normale, per non confonderlo con la virgola
  // numeri lunghi (milioni): display più piccolo, così numero e unità restano dentro il riquadro
  function clsValore(x) { return String(x).replace(/\D/g, "").length >= 7 ? "valore lungo" : "valore"; }
  // nei riquadri piccoli (barre, «Nel periodo») i numeri da milioni si scrivono in milioni, così ci stanno
  function ledCorto(v, dec, ub) { return Math.abs(v) >= 1e6 ? led(numero(v / 1e6, 2)) + '<span class="mln"> mln</span>' : led(numero(v, dec)) + ub; }
  function led(s) { return String(s).replace(/\./g, '<span class="mig">.</span>'); }

  // ---------------------------------------------------------- definizioni «da libro» e lettura del dato
  // Definizioni: testo fisso, scritto a mano. Lettura: frasi costruite SOLO con i numeri della scheda
  // (valore, anno prima, media UE): descrivono il dato, non ne spiegano le cause.
  var DEFINIZIONI = {
    inflazione: "L'inflazione è l'aumento generale dei prezzi di beni e servizi comprati dalle famiglie. Si misura con un indice dei prezzi al consumo, che segue nel tempo il costo di un «paniere» rappresentativo dei consumi: il tasso d'inflazione è la variazione percentuale di quell'indice rispetto allo stesso mese dell'anno prima.",
    inflazione_fondo: "L'inflazione di fondo (in inglese «core inflation») è l'inflazione calcolata escludendo le voci di prezzo più instabili, cioè energia e alimentari. Serve a vedere la tendenza dei prezzi al netto degli sbalzi temporanei di petrolio, gas e raccolti.",
    inflazione_energia: "È la variazione dei prezzi al consumo dei prodotti energetici comprati dalle famiglie (elettricità, gas, combustibili per il riscaldamento, carburanti) rispetto allo stesso mese dell'anno prima. È la parte più instabile dell'inflazione, perché segue i prezzi internazionali di petrolio e gas.",
    inflazione_alimentari: "È la variazione dei prezzi al consumo dei prodotti alimentari (bevande escluse) rispetto allo stesso mese dell'anno prima. È una componente dell'indice generale dei prezzi.",
    disoccupazione: "Il tasso di disoccupazione è la quota di disoccupati sulle forze di lavoro, cioè su chi lavora più chi cerca lavoro. Per la definizione internazionale (ILO) è disoccupato chi non ha un lavoro, lo ha cercato attivamente nelle ultime quattro settimane ed è disponibile a iniziare entro due.",
    disoccupazione_giovani: "È il tasso di disoccupazione dei giovani tra 15 e 24 anni: i disoccupati di quell'età divisi per le forze di lavoro della stessa età. Chi studia e non cerca lavoro non fa parte delle forze di lavoro, quindi non entra nel calcolo.",
    occupazione: "Il tasso di occupazione è la quota di persone che lavorano sulla popolazione di una certa età, qui tra 20 e 64 anni. Per la definizione internazionale è occupato chi, nella settimana di riferimento, ha fatto almeno un'ora di lavoro retribuito, o ha un lavoro da cui è assente solo temporaneamente.",
    debito: "Il debito pubblico è l'insieme dei debiti delle amministrazioni pubbliche (Stato, enti locali, enti di previdenza) verso chi ha prestato loro denaro, per esempio comprando titoli di Stato. Si misura in rapporto al PIL, il valore di quanto il paese produce in un anno, per poterlo confrontare nel tempo e tra paesi.",
    deficit: "Il saldo di bilancio è la differenza tra entrate e spese delle amministrazioni pubbliche in un anno. Se le spese superano le entrate il saldo è negativo e si parla di deficit (indebitamento netto): va coperto con nuovi prestiti e quindi fa crescere il debito. Le regole europee indicano come soglia di riferimento un deficit del 3% del PIL.",
    btp10: "È il tasso d'interesse annuo che lo Stato paga, ai prezzi di mercato, a chi compra i suoi titoli di debito con scadenza a 10 anni (in Italia i BTP). Lo spread è la differenza tra questo rendimento e quello dei titoli tedeschi della stessa durata."
  };

  // ctx: v, t, p (anno prima o null), ue {v, t, stesso} o null, de (solo btp), N(x) numero con unità, P(x) punti
  function confrontoUE(ctx, piuAlto, piuBasso, nome) {
    if (!ctx.ue) return "";
    var d = ctx.v - ctx.ue.v, quando = ctx.ue.stesso ? "stesso periodo" : periodo(ctx.ue.t) + ", periodo diverso: confronto indicativo";
    var s = "La media UE (" + quando + ") è " + ctx.N(ctx.ue.v) + ". ";
    if (Math.abs(d) < (ctx.eps || 0.05)) return s + "Il valore dell'Italia è uguale.";
    return s + (nome || "Il valore dell'Italia") + " è più " + (d > 0 ? "alto" : "basso") + " di " + ctx.P(Math.abs(d)) + (d > 0 ? piuAlto : piuBasso);
  }
  function prezzi(voce, nome) {
    return function (c) {
      var f = [];
      f.push((c.v >= 0 ? nome + " del " + c.N(c.v) + " vuol dire che " + quando(c.t) + " " + voce + " costavano in media il " + c.N(c.v) + " in più che " + quando(annoPrima(c.t)) + "."
        : nome + " del " + c.N(c.v) + " vuol dire che " + quando(c.t) + " " + voce + " costavano in media il " + c.N(-c.v) + " in meno che " + quando(annoPrima(c.t)) + "."));
      f.push(confrontoUE(c, ": in Italia questi prezzi sono cresciuti più in fretta che nella media europea.", ": in Italia questi prezzi sono cresciuti più piano che nella media europea."));
      if (c.p != null) f.push("Un anno prima era " + c.N(c.p) + ": " + (c.v > c.p + 0.05 ? (c.p >= 0 ? "l'aumento dei prezzi è più veloce di un anno fa." : "i prezzi sono passati dal calo all'aumento.")
        : c.v < c.p - 0.05 ? (c.v > 0 ? "i prezzi salgono più piano di un anno fa, ma salgono ancora." : "i prezzi sono passati dall'aumento al calo.") : "il ritmo è quasi uguale."));
      return f;
    };
  }
  var LETTURA = {
    inflazione: prezzi("i prezzi al consumo", "Un'inflazione"),
    inflazione_fondo: prezzi("i prezzi esclusi energia e alimentari", "Un'inflazione di fondo"),
    inflazione_energia: prezzi("i prodotti energetici", "Una variazione"),
    inflazione_alimentari: prezzi("i prodotti alimentari", "Una variazione"),
    disoccupazione: function (c) {
      return ["Un tasso del " + c.N(c.v) + " vuol dire che " + quando(c.t) + ", ogni 100 persone che lavorano o cercano lavoro, " + numero(c.v, 1) + " cercavano lavoro senza trovarlo.",
        confrontoUE(c, ": in Italia la quota di chi cerca lavoro senza trovarlo è più alta che nella media europea.", ": in Italia la quota di chi cerca lavoro senza trovarlo è più bassa che nella media europea."),
        c.p != null ? "Un anno prima era " + c.N(c.p) + ": la quota è " + (c.v > c.p + 0.05 ? "salita." : c.v < c.p - 0.05 ? "scesa." : "quasi uguale.") : ""];
    },
    disoccupazione_giovani: function (c) {
      return ["Un tasso del " + c.N(c.v) + " vuol dire che " + quando(c.t) + ", ogni 100 giovani tra 15 e 24 anni che lavorano o cercano lavoro, " + numero(c.v, 1) + " cercavano lavoro senza trovarlo. Non vuol dire " + numero(c.v, 1) + " giovani su 100 in totale: chi studia e non cerca lavoro non è contato.",
        confrontoUE(c, ": in Italia è più alto che nella media europea.", ": in Italia è più basso che nella media europea."),
        c.p != null ? "Un anno prima era " + c.N(c.p) + ": il tasso è " + (c.v > c.p + 0.05 ? "salito." : c.v < c.p - 0.05 ? "sceso." : "quasi uguale.") : ""];
    },
    occupazione: function (c) {
      return ["Un tasso del " + c.N(c.v) + " vuol dire che " + quando(c.t) + ", ogni 100 persone tra 20 e 64 anni, " + numero(c.v, 1) + " lavoravano.",
        confrontoUE(c, ": in Italia lavora una quota più alta di persone che nella media europea.", ": in Italia lavora una quota più bassa di persone che nella media europea."),
        c.p != null ? "Un anno prima era " + c.N(c.p) + ": la quota è " + (c.v > c.p + 0.05 ? "salita." : c.v < c.p - 0.05 ? "scesa." : "quasi uguale.") : "",
        "L'obiettivo che l'UE si è data per il 2030 è il 78%: " + (c.v >= 78 ? "l'Italia lo ha già raggiunto." : "all'Italia mancano " + c.P(78 - c.v) + ".")];
    },
    debito: function (c) {
      var mesi = Math.round(c.v / 100 * 12);
      return ["Un debito del " + c.N(c.v) + " vuol dire che nel " + periodo(c.t) + " il debito pubblico valeva quanto circa " + mesi + " mesi di tutto ciò che il paese produce (il PIL di un anno sono 12 mesi).",
        confrontoUE(c, ": rispetto a quanto producono, i conti pubblici italiani hanno più debito della media europea.", ": rispetto a quanto producono, i conti pubblici italiani hanno meno debito della media europea.", "Il rapporto dell'Italia"),
        c.p != null ? "Un anno prima era " + c.N(c.p) + ": il rapporto è " + (c.v > c.p + 0.05 ? "salito" : c.v < c.p - 0.05 ? "sceso" : "quasi uguale") + ". Il rapporto cambia sia se cambia il debito sia se cambia il PIL: i valori in euro sono nella riga «In numeri»." : ""];
    },
    deficit: function (c) {
      var sp = c.v < 0;
      var f = [(sp ? "Un saldo del " + c.N(c.v) + " vuol dire che nel " + periodo(c.t) + " le amministrazioni pubbliche hanno speso più di quanto hanno incassato, per una cifra pari al " + c.N(-c.v) + " del PIL."
        : "Un saldo del " + c.N(c.v) + " vuol dire che nel " + periodo(c.t) + " le amministrazioni pubbliche hanno incassato più di quanto hanno speso.")];
      if (c.ue) {
        var d = c.v - c.ue.v;
        f.push("La media UE (" + (c.ue.stesso ? "stesso periodo" : periodo(c.ue.t)) + ") è " + c.N(c.ue.v) + ". " + (Math.abs(d) < 0.05 ? "Il saldo dell'Italia è uguale." : "Il saldo dell'Italia è " + (d > 0 ? "migliore" : "peggiore") + " di " + c.P(Math.abs(d)) + "."));
      }
      if (c.p != null) f.push("Un anno prima era " + c.N(c.p) + ": " + (c.v > c.p + 0.05 ? "il saldo è migliorato." : c.v < c.p - 0.05 ? "il saldo è peggiorato." : "quasi uguale."));
      if (sp) f.push("La soglia di riferimento europea è un deficit del 3%: questo valore è " + (-c.v > 3.05 ? "sopra la soglia di " + c.P(-c.v - 3) + "." : -c.v < 2.95 ? "sotto la soglia." : "praticamente sulla soglia."));
      return f;
    },
    btp10: function (c) {
      var f = ["Un rendimento del " + c.N(c.v) + " vuol dire che " + quando(c.t) + " chi prestava denaro allo Stato per 10 anni riceveva in media un interesse del " + c.N(c.v) + " all'anno."];
      if (c.de) { var d = c.v - c.de.v; f.push("La Germania" + (c.de.stesso ? ", stesso mese," : " (" + periodo(c.de.t) + ")") + " pagava " + c.N(c.de.v) + ": la differenza, lo spread, è di " + c.P(Math.abs(d)) + ", cioè " + numero(Math.abs(d) * 100, 0) + " punti base."); }
      if (c.p != null) f.push("Un anno prima era " + c.N(c.p) + ": prendere prestiti a 10 anni " + (c.v > c.p + 0.005 ? "costava allo Stato meno di oggi." : c.v < c.p - 0.005 ? "costava allo Stato più di oggi." : "costava quasi lo stesso."));
      return f;
    }
  };

  function migliaia(v) { return (v < 0 ? "-" : "") + String(Math.round(Math.abs(v))).replace(/\B(?=(\d{3})+(?!\d))/g, "."); }
  // articoli davanti ai numeri: «dello 0,1%», «dell'8%», «l'11%», «allo 0,5%»
  function articoli(s) {
    return s.replace(/\b(del|il|al) (?=(0[,.]|8|11?(?![\d.])))/g, function (m, a, n) {
      if (n.charAt(0) === "0") return { del: "dello ", il: "lo ", al: "allo " }[a];
      return { del: "dell'", il: "l'", al: "all'" }[a];
    });
  }
  // «a novembre 2026», «nel III trimestre 2026», «nel 2025», «nel 1° semestre 2026»
  function quando(t) { var p = scomponi(t); return (p && p.mese ? "a " : "nel ") + periodo(t); }
  function cent(x) { return numero(x * 100, 1) + " centesimi"; }
  function mediaSerie(s) { var v = s.map(function (r) { return r[1]; }); return v.reduce(function (a, b) { return a + b; }, 0) / v.length; }
  // Indice dei prezzi (IPCA, base 2025 = 100): media annua, solo anni completi
  function indiceAnnuo() {
    var ip = (DATI.indicatori || []).filter(function (i) { return i.id === "indice_prezzi"; })[0];
    if (!ip || !ip.serie || !ip.serie.IT) return null;
    var g = {}; ip.serie.IT.forEach(function (r) { var p = scomponi(r[0]); if (p) (g[p.anno] = g[p.anno] || []).push(r[1]); });
    var o = {}, ultimo = null;
    Object.keys(g).forEach(function (a) { if (g[a].length === 12) { o[a] = g[a].reduce(function (x, y) { return x + y; }, 0) / 12; ultimo = Math.max(ultimo || 0, +a); } });
    return { anni: o, base: ultimo };
  }
  // anno del reddito: per il reddito mediano (indagine EU-SILC) è l'anno precedente all'indagine
  var SFASAMENTO_REDDITO = { reddito_mediano: 1, stipendio_netto: 0 };
  function variazioneReale(id, t, v, tp, p) {
    var I = indiceAnnuo(); if (!I) return null;
    var s = SFASAMENTO_REDDITO[id] || 0, a = +t - s, b = +tp - s;
    if (!I.anni[a] || !I.anni[b]) return null;
    return ((v / p) / (I.anni[a] / I.anni[b]) - 1) * 100;
  }
  function frasePrima(c, sale, scende, uguale) {
    if (c.p == null) return "";
    return "Un anno prima era " + c.N(c.p) + ": " + (c.v > c.p + c.eps ? sale : c.v < c.p - c.eps ? scende : (uguale || "quasi uguale."));
  }
  function quota(c, cosa) { return "vuol dire che " + quando(c.t) + " circa " + numero(Math.round(c.v), 0) + " " + cosa; }

  // Differenze espresse nell'unità giusta (per le % sono «punti»)
  var DIFF = {
    speranza_vita: function (x) { return numero(x, 1) + " anni"; },
    popolazione: function (x) { return numero(x, 0) + " persone"; },
    natalita: function (x) { return numero(x, 1) + " nati ogni 1.000 abitanti"; },
    mortalita: function (x) { return numero(x, 1) + " morti ogni 1.000 abitanti"; },
    reddito_mediano: function (x) { return migliaia(x) + " €"; }, stipendio_netto: function (x) { return migliaia(x) + " €"; },
    prezzo_luce: function (x) { return cent(x) + " per kWh"; }, prezzo_gas: function (x) { return cent(x) + " per kWh"; },
    rifiuti_abitante: function (x) { return numero(x, 0) + " kg"; }
  };
  var UNITA_N = { popolazione: " abitanti", fiducia_consumatori: "", gini: "", pil_pro_capite: "", natalita: " ogni 1.000 abitanti", mortalita: " ogni 1.000 abitanti", rifiuti_abitante: " kg", omicidi: " ogni 100.000 abitanti" };

  Object.assign(DEFINIZIONI, {
    pil_trimestre: "Il prodotto interno lordo (PIL) è il valore di tutti i beni e servizi finali prodotti nel paese in un periodo. Questa variazione «congiunturale» confronta il PIL di un trimestre con quello del trimestre precedente, a prezzi costanti (cioè togliendo l'effetto dell'aumento dei prezzi) e al netto delle differenze stagionali.",
    pil_anno: "È la variazione del PIL rispetto allo stesso trimestre dell'anno prima, a prezzi costanti. Confrontando trimestri uguali di anni diversi mostra la tendenza dell'economia, meno influenzata dalle oscillazioni di un singolo trimestre.",
    pil_pro_capite: "Il PIL pro capite è il PIL diviso per il numero di abitanti. Qui è espresso in standard di potere d'acquisto (PPS), una moneta comune che corregge le differenze di prezzo tra paesi, e messo in rapporto alla media UE, fatta uguale a 100.",
    fiducia_consumatori: "L'indice di fiducia dei consumatori riassume un sondaggio mensile della Commissione europea: si chiede alle famiglie come vanno e come andranno i loro soldi, come andrà l'economia del paese e se pensano di fare grandi acquisti. Per ogni domanda si sottrae la percentuale di risposte negative da quella di risposte positive e poi si fa la media: il risultato è un «saldo».",
    popolazione: "È il numero di persone che hanno la residenza nel paese al 1° gennaio, cioè sono iscritte all'anagrafe di un comune. Non comprende chi vive nel paese senza esserlo.",
    natalita: "Il tasso di natalità è il numero di bambini nati vivi in un anno ogni 1.000 abitanti. È un tasso «grezzo»: dipende sia da quanti figli fanno in media le donne sia da quante persone sono nell'età per averne.",
    mortalita: "Il tasso di mortalità è il numero di morti in un anno ogni 1.000 abitanti. È un tasso «grezzo»: non tiene conto dell'età della popolazione, quindi un paese con più anziani ha più morti per abitante anche se la salute è buona.",
    speranza_vita: "La speranza di vita alla nascita è il numero medio di anni che vivrebbe un neonato se, per tutta la vita, la probabilità di morire a ogni età restasse quella osservata in quell'anno. È una misura sintetica della mortalità dell'anno.",
    poverta: "L'indicatore europeo di rischio di povertà o esclusione sociale (AROPE) conta le persone che si trovano in almeno una di tre condizioni: reddito sotto il 60% del reddito mediano del paese; grave deprivazione materiale e sociale, cioè non potersi permettere diverse spese essenziali; vivere in una famiglia in cui gli adulti lavorano pochissimo.",
    neet: "I NEET (dall'inglese «Not in Education, Employment or Training») sono i giovani che non lavorano e non frequentano scuola, università o corsi di formazione. Il tasso è la loro quota su tutti i giovani della stessa età, qui tra 15 e 29 anni.",
    gini: "L'indice di Gini misura quanto i redditi sono distribuiti in modo diseguale in una popolazione: vale 0 se tutti hanno lo stesso reddito e 100 se una sola persona ha tutto. Qui si calcola sui redditi netti delle famiglie, dopo tasse e trasferimenti, resi confrontabili tra famiglie di dimensioni diverse.",
    omicidi: "È il numero di omicidi volontari registrati dalle forze dell'ordine in un anno, ogni 100.000 abitanti. Gli omicidi sono il reato misurato meglio, perché quasi tutti vengono scoperti e registrati.",
    reddito_mediano: "Il reddito mediano è il valore che divide a metà la popolazione: metà delle persone ha un reddito più alto, metà più basso. Qui è il reddito netto «equivalente»: il reddito della famiglia diviso secondo una scala che tiene conto di quante persone ci vivono, così da confrontare famiglie di dimensioni diverse.",
    stipendio_netto: "È lo stipendio annuo dopo tasse e contributi di un lavoratore «tipo»: a tempo pieno, single, senza figli, con un salario lordo pari alla media del paese. È un caso costruito per confrontare paesi e anni, non la media degli stipendi veri.",
    prezzo_luce: "È il prezzo medio che una famiglia paga per ogni kilowattora (kWh) di elettricità, tasse e oneri compresi, con un consumo annuo tipico tra 2.500 e 5.000 kWh. Il kWh è l'unità di energia che si legge in bolletta.",
    prezzo_gas: "È il prezzo medio che una famiglia paga per ogni kilowattora (kWh) di gas, tasse comprese, con un consumo tipico (tra 20 e 200 gigajoule l'anno). In bolletta il gas si misura in metri cubi: un metro cubo corrisponde a circa 10,5 kWh.",
    risparmio_famiglie: "Il tasso di risparmio delle famiglie è la parte del reddito disponibile (quello che resta dopo tasse e contributi, più i trasferimenti ricevuti come le pensioni) che non viene spesa in consumi.",
    prezzi_case: "È la variazione dei prezzi delle abitazioni comprate dalle famiglie, nuove ed esistenti, rispetto allo stesso trimestre dell'anno prima. È un indice nazionale calcolato dall'Istat con regole comuni a tutta l'UE.",
    affitti: "È la variazione degli affitti pagati dalle famiglie per la casa in cui vivono rispetto allo stesso mese dell'anno prima. Riguarda tutti i contratti in corso, non solo quelli nuovi.",
    mix_energia: "L'energia lorda disponibile è tutta l'energia di cui un paese dispone in un anno: quella prodotta più quella importata, meno quella esportata, tenendo conto delle scorte. Questa scheda mostra da quali fonti arriva; il numero grande è la quota di gas, petrolio e carbone, le fonti fossili.",
    rinnovabili: "È la quota dei consumi finali di energia (elettricità, calore, carburanti) coperta da fonti rinnovabili: sole, vento, acqua, calore della terra, biomasse e biocarburanti. Si calcola con il metodo fissato dalla direttiva europea sulle rinnovabili.",
    rinnovabili_elettricita: "È la quota dell'elettricità consumata nel paese prodotta da fonti rinnovabili: idroelettrico, eolico, solare, geotermico e bioenergie. Riguarda solo l'elettricità, che è una parte di tutta l'energia usata.",
    dipendenza_energetica: "La dipendenza energetica è la parte dell'energia disponibile in un paese coperta da importazioni nette, cioè importazioni meno esportazioni. Si calcola sul totale di tutte le fonti: gas, petrolio, carbone, elettricità e altre.",
    produzione_energia: "È il rapporto tra l'energia prodotta dentro il paese (produzione primaria: gas e petrolio estratti, rinnovabili, nucleare) e tutta l'energia disponibile in un anno. Il sito lo calcola dai bilanci energetici Eurostat.",
    riciclo_rifiuti: "Il tasso di riciclo dei rifiuti urbani è la quota dei rifiuti di case, negozi e uffici che viene davvero riciclata (trasformata in nuovi materiali) o compostata, sul totale dei rifiuti urbani prodotti. Non coincide con la raccolta differenziata, che misura ciò che viene raccolto separatamente.",
    rifiuti_abitante: "Sono i rifiuti urbani (di case, negozi, uffici e piccole attività, raccolti dai servizi pubblici) prodotti in un anno, divisi per il numero di abitanti.",
    emissioni_abitante: "Sono le emissioni nette di gas serra (anidride carbonica, metano, protossido di azoto e gas fluorurati) prodotte nel paese in un anno, convertite in tonnellate di CO₂ equivalente e divise per il numero di abitanti. «Nette» vuol dire che si tolgono le quantità assorbite da foreste e suoli."
  });

  function semplice(prima, ueAlto, ueBasso, sale, scende, extra) {
    return function (c) { return [prima(c), confrontoUE(c, ueAlto, ueBasso), frasePrima(c, sale, scende), extra ? extra(c) : ""]; };
  }
  Object.assign(LETTURA, {
    pil_trimestre: function (c) {
      var s = c.serie, pr = s.length > 1 ? s[s.length - 2] : null;
      return [(c.v >= 0 ? "Una variazione del " + c.N(c.v) + " vuol dire che " + quando(c.t) + " l'economia italiana ha prodotto il " + c.N(c.v) + " in più che nel trimestre precedente, a prezzi costanti."
        : "Una variazione del " + c.N(c.v) + " vuol dire che " + quando(c.t) + " l'economia italiana ha prodotto il " + c.N(-c.v) + " in meno che nel trimestre precedente, a prezzi costanti."),
        confrontoUE(c, ": nel trimestre l'economia italiana è andata meglio della media europea.", ": nel trimestre l'economia italiana è andata peggio della media europea."),
        pr ? "Il trimestre prima (" + periodo(pr[0]) + ") la variazione era " + c.N(pr[1]) + "." : "",
        pr && pr[1] < 0 && c.v < 0 ? "Sono due trimestri di fila in calo: è la definizione giornalistica di recessione." : ""];
    },
    popolazione: function (c) {
      return ["Al 1° gennaio " + periodo(c.t) + " in Italia avevano la residenza " + numero(c.v, 0) + " persone.",
        frasePrima(c, "la popolazione è cresciuta di " + numero(c.v - c.p, 0) + " persone.", "la popolazione è calata di " + numero(c.p - c.v, 0) + " persone."),
        "È un totale, quindi non c'è una media UE con cui confrontarlo: il confronto con gli altri paesi è nella pagina Europa."];
    },
    pil_anno: semplice(function (c) { return "Una variazione del " + c.N(c.v) + " vuol dire che " + quando(c.t) + " l'economia italiana ha prodotto il " + c.N(Math.abs(c.v)) + (c.v >= 0 ? " in più" : " in meno") + " che nello stesso trimestre dell'anno prima, a prezzi costanti."; },
      ": l'economia italiana cresce più in fretta della media europea.", ": l'economia italiana cresce più piano della media europea.", "il ritmo di crescita è più alto di un anno fa.", "il ritmo di crescita è più basso di un anno fa."),
    pil_pro_capite: function (c) {
      var f = ["Un valore di " + numero(c.v, 0) + " vuol dire che " + quando(c.t) + " il PIL per abitante dell'Italia, a parità di potere d'acquisto, era " + (Math.abs(c.v - 100) < 0.5 ? "pari alla media UE." : "il " + numero(Math.abs(c.v - 100), 1) + "% " + (c.v > 100 ? "sopra" : "sotto") + " la media UE (100).")];
      var e = DATI.europa && DATI.europa.pil_pro_capite;
      if (e && e.valori && e.valori.IT) {
        var paesi = Object.keys(e.valori).filter(function (p) { return p !== "EU27_2020"; }).sort(function (a, b) { return e.valori[b][1] - e.valori[a][1]; });
        f.push("Tra i " + paesi.length + " paesi UE l'Italia è " + (paesi.indexOf("IT") + 1) + "ª, contando dal valore più alto (" + periodo(e.valori.IT[0]) + ").");
      }
      f.push(frasePrima(c, "la posizione rispetto alla media UE è migliorata.", "la posizione rispetto alla media UE è peggiorata."));
      if (c.p != null && c.p < 100 && c.v > 100) f[f.length - 1] = "Un anno prima era " + numero(c.p, 0) + ": l'Italia è passata sopra la media UE.";
      return f;
    },
    fiducia_consumatori: function (c) {
      var m = mediaSerie(c.serie);
      return [(c.v >= 0 ? "Un saldo di " + numero(c.v, 1) + " vuol dire che " + quando(c.t) + " le risposte ottimiste superavano quelle pessimiste, in media, di " + numero(c.v, 1) + " punti percentuali." : "Un saldo di " + numero(c.v, 1) + " vuol dire che " + quando(c.t) + " le risposte pessimiste superavano quelle ottimiste, in media, di " + numero(Math.abs(c.v), 1) + " punti percentuali."),
        confrontoUE(c, ": le famiglie italiane sono meno pessimiste della media europea.", ": le famiglie italiane sono più pessimiste della media europea.", "Il saldo dell'Italia"),
        frasePrima(c, "la fiducia è salita.", "la fiducia è scesa."),
        "La media di tutti i mesi da " + periodo(c.serie[0][0]) + " è " + numero(m, 1) + ": il valore di oggi è " + (c.v > m + 0.5 ? "sopra" : c.v < m - 0.5 ? "sotto" : "vicino a") + " la media del periodo."];
    },
    natalita: semplice(function (c) { return "Un tasso di " + numero(c.v, 1) + " vuol dire che " + quando(c.t) + " in Italia sono nati " + numero(c.v, 1) + " bambini ogni 1.000 abitanti."; },
      ": in Italia nascono più bambini per abitante che nella media europea.", ": in Italia nascono meno bambini per abitante che nella media europea.", "le nascite per abitante sono aumentate.", "le nascite per abitante sono calate."),
    mortalita: semplice(function (c) { return "Un tasso di " + numero(c.v, 1) + " vuol dire che " + quando(c.t) + " in Italia sono morte " + numero(c.v, 1) + " persone ogni 1.000 abitanti."; },
      ": in Italia ci sono più decessi per abitante che nella media europea (conta anche l'età della popolazione).", ": in Italia ci sono meno decessi per abitante che nella media europea.", "i decessi per abitante sono aumentati.", "i decessi per abitante sono calati."),
    speranza_vita: semplice(function (c) { return "Una speranza di vita di " + numero(c.v, 1) + " anni vuol dire che, con i rischi di morte registrati in Italia " + quando(c.t) + ", un neonato vivrebbe in media " + numero(c.v, 1) + " anni."; },
      ": in Italia si vive in media più a lungo che nella media europea.", ": in Italia si vive in media meno a lungo che nella media europea.", "la speranza di vita è aumentata.", "la speranza di vita è diminuita."),
    poverta: semplice(function (c) { return "Un valore del " + c.N(c.v) + " vuol dire che " + quando(c.t) + " circa " + numero(Math.round(c.v), 0) + " persone su 100 in Italia si trovavano in almeno una delle tre condizioni."; },
      ": in Italia la quota è più alta che nella media europea.", ": in Italia la quota è più bassa che nella media europea.", "la quota è salita.", "la quota è scesa.",
      function () { return "Il dato si basa su un'indagine: i redditi si riferiscono all'anno prima di quello indicato."; }),
    neet: semplice(function (c) { return "Un tasso del " + c.N(c.v) + " " + quota(c, "giovani su 100 tra 15 e 29 anni non lavoravano e non studiavano."); },
      ": in Italia la quota di NEET è più alta che nella media europea.", ": in Italia la quota di NEET è più bassa che nella media europea.", "la quota è salita.", "la quota è scesa.",
      function (c) { return "L'obiettivo UE per il 2030 è sotto il 9%: " + (c.v < 9 ? "l'Italia è già sotto." : "all'Italia mancano " + c.P(c.v - 9) + "."); }),
    gini: semplice(function (c) { return "Un indice di " + numero(c.v, 1) + " vuol dire che " + quando(c.t) + " la distribuzione dei redditi in Italia stava a " + numero(c.v, 1) + " sulla scala che va da 0 (tutti uguali) a 100 (una persona ha tutto). I redditi sono quelli dell'anno precedente."; },
      ": in Italia i redditi sono distribuiti in modo più diseguale che nella media europea.", ": in Italia i redditi sono distribuiti in modo meno diseguale che nella media europea.", "la disuguaglianza è salita.", "la disuguaglianza è scesa."),
    omicidi: function (c) {
      return ["Un tasso di " + numero(c.v, 2) + " vuol dire che " + quando(c.t) + " in Italia ci sono stati " + numero(c.v, 2) + " omicidi volontari ogni 100.000 abitanti, cioè circa uno ogni " + numeroGrande(Math.round(100000 / c.v / 1000) * 1000) + " abitanti.",
        frasePrima(c, "il tasso è salito.", "il tasso è sceso."),
        "Per questo dato il sito non ha una media UE calcolata da Eurostat: il confronto con gli altri paesi è nella pagina Europa."];
    },
    reddito_mediano: function (c) {
      var r = c.p != null ? variazioneReale("reddito_mediano", c.t, c.v, c.tp, c.p) : null;
      return ["Un reddito mediano di " + euro(c.v) + " vuol dire che nell'indagine del " + c.t + " (redditi del " + (c.t - 1) + ") metà delle persone in Italia aveva un reddito netto equivalente inferiore a " + euro(c.v) + " l'anno, e metà superiore.",
        confrontoUE(c, ": il reddito mediano italiano è più alto della media europea.", ": il reddito mediano italiano è più basso della media europea.", "Quello dell'Italia"),
        c.p != null ? "Un anno prima era " + euro(c.p) + ": in euro dell'epoca è cambiato del " + numero((c.v / c.p - 1) * 100, 1) + "%" + (r != null ? "; tenendo conto dell'aumento dei prezzi (indice armonizzato Eurostat) il potere d'acquisto è cambiato del " + numero(r, 1) + "%." : ".") : ""];
    },
    stipendio_netto: function (c) {
      var r = c.p != null ? variazioneReale("stipendio_netto", c.t, c.v, c.tp, c.p) : null;
      return ["Uno stipendio netto di " + euro(c.v) + " vuol dire che nel " + c.t + " un lavoratore single a tempo pieno con salario medio teneva in tasca " + euro(c.v) + " l'anno, in media " + migliaia(c.v / 12) + " € al mese su 12 mesi.",
        confrontoUE(c, ": il netto del lavoratore tipo italiano è più alto della media europea.", ": il netto del lavoratore tipo italiano è più basso della media europea.", "Quello dell'Italia"),
        c.p != null ? "Un anno prima era " + euro(c.p) + ": in euro dell'epoca è cambiato del " + numero((c.v / c.p - 1) * 100, 1) + "%" + (r != null ? "; tenendo conto dell'aumento dei prezzi (indice armonizzato Eurostat) il potere d'acquisto è cambiato del " + numero(r, 1) + "%." : ".") : ""];
    },
    prezzo_luce: function (c) {
      return ["Un prezzo di " + numero(c.v, 3) + " € per kWh vuol dire che " + quando(c.t) + " una famiglia italiana pagava in media " + cent(c.v) + " per ogni kWh di elettricità, tasse incluse.",
        c.ue ? confrontoUE(c, " (+" + numero((c.v / c.ue.v - 1) * 100, 0) + "%): in Italia l'elettricità costa di più che nella media europea.", " (" + numero((c.v / c.ue.v - 1) * 100, 0) + "%): in Italia l'elettricità costa di meno che nella media europea.", "Il prezzo italiano") : "",
        c.p != null ? "Un anno prima era " + numero(c.p, 3) + " €: il prezzo è " + (c.v > c.p ? "salito" : "sceso") + " di " + cent(Math.abs(c.v - c.p)) + " per kWh (" + numero((c.v / c.p - 1) * 100, 1) + "%)." : ""];
    },
    prezzo_gas: function (c) {
      return ["Un prezzo di " + numero(c.v, 3) + " € per kWh vuol dire che " + quando(c.t) + " una famiglia italiana pagava in media " + cent(c.v) + " per ogni kWh di gas, tasse incluse: circa " + numero(c.v * 10.5, 2) + " € per metro cubo (1 m³ ≈ 10,5 kWh).",
        c.ue ? confrontoUE(c, " (+" + numero((c.v / c.ue.v - 1) * 100, 0) + "%): in Italia il gas costa di più che nella media europea.", " (" + numero((c.v / c.ue.v - 1) * 100, 0) + "%): in Italia il gas costa di meno che nella media europea.", "Il prezzo italiano") : "",
        c.p != null ? "Un anno prima era " + numero(c.p, 3) + " €: il prezzo è " + (c.v > c.p ? "salito" : "sceso") + " di " + cent(Math.abs(c.v - c.p)) + " per kWh (" + numero((c.v / c.p - 1) * 100, 1) + "%)." : ""];
    },
    risparmio_famiglie: semplice(function (c) { return "Un tasso del " + c.N(c.v) + " vuol dire che " + quando(c.t) + " le famiglie italiane hanno messo da parte circa " + numero(c.v, 1) + " euro ogni 100 di reddito disponibile."; },
      ": le famiglie italiane risparmiano una parte maggiore del reddito rispetto alla media europea.", ": le famiglie italiane risparmiano una parte minore del reddito rispetto alla media europea.", "si risparmia una parte maggiore del reddito.", "si risparmia una parte minore del reddito."),
    prezzi_case: prezzi("le abitazioni", "Una variazione"),
    affitti: prezzi("gli affitti", "Una variazione"),
    mix_energia: semplice(function (c) { return "Un valore del " + c.N(c.v) + " " + quota(c, "unità di energia su 100 disponibili in Italia arrivavano da gas, petrolio e carbone."); },
      ": l'Italia dipende dalle fonti fossili più della media europea.", ": l'Italia dipende dalle fonti fossili meno della media europea.", "la quota fossile è salita.", "la quota fossile è scesa."),
    rinnovabili: semplice(function (c) { return "Un valore del " + c.N(c.v) + " vuol dire che " + quando(c.t) + " " + numero(c.v, 1) + " unità su 100 dell'energia consumata in Italia venivano da fonti rinnovabili."; },
      ": in Italia la quota di rinnovabili è più alta che nella media europea.", ": in Italia la quota di rinnovabili è più bassa che nella media europea.", "la quota è salita.", "la quota è scesa.",
      function () { return "L'obiettivo che l'UE si è data per il 2030 riguarda tutta l'Unione: 42,5% di rinnovabili sui consumi."; }),
    rinnovabili_elettricita: semplice(function (c) { return "Un valore del " + c.N(c.v) + " vuol dire che " + quando(c.t) + " " + numero(c.v, 1) + " kWh su 100 di elettricità consumata in Italia venivano da fonti rinnovabili."; },
      ": in Italia la quota è più alta che nella media europea.", ": in Italia la quota è più bassa che nella media europea.", "la quota è salita.", "la quota è scesa."),
    dipendenza_energetica: semplice(function (c) { return "Un valore del " + c.N(c.v) + " " + quota(c, "unità di energia su 100 disponibili in Italia arrivavano, al netto, dall'estero."); },
      ": l'Italia dipende dall'estero per l'energia più della media europea.", ": l'Italia dipende dall'estero per l'energia meno della media europea.", "la dipendenza è salita.", "la dipendenza è scesa."),
    produzione_energia: semplice(function (c) { return "Un valore del " + c.N(c.v) + " vuol dire che " + quando(c.t) + " l'energia prodotta in Italia era pari a circa " + numero(Math.round(c.v), 0) + " unità ogni 100 di energia disponibile."; },
      ": l'Italia produce in casa una quota della sua energia più alta della media europea.", ": l'Italia produce in casa una quota della sua energia più bassa della media europea.", "la quota prodotta in casa è salita.", "la quota prodotta in casa è scesa."),
    riciclo_rifiuti: semplice(function (c) { return "Un valore del " + c.N(c.v) + " vuol dire che " + quando(c.t) + " " + numero(c.v, 1) + " kg ogni 100 kg di rifiuti urbani prodotti in Italia sono stati riciclati o compostati."; },
      ": in Italia si ricicla una quota più alta che nella media europea.", ": in Italia si ricicla una quota più bassa che nella media europea.", "la quota riciclata è salita.", "la quota riciclata è scesa.",
      function (c) { return "Gli obiettivi UE sono il 55% al 2025 e il 60% al 2030: " + (c.v >= 60 ? "il valore è già sopra entrambi." : c.v >= 55 ? "il valore è sopra il primo, al secondo mancano " + c.P(60 - c.v) + "." : "al primo mancano " + c.P(55 - c.v) + ", al secondo " + c.P(60 - c.v) + "."); }),
    rifiuti_abitante: semplice(function (c) { return "Un valore di " + numero(c.v, 0) + " kg vuol dire che " + quando(c.t) + " ogni abitante in Italia ha prodotto in media " + numero(c.v, 0) + " kg di rifiuti urbani, circa " + numero(c.v / 365, 1) + " kg al giorno."; },
      ": in Italia si producono più rifiuti per abitante che nella media europea.", ": in Italia si producono meno rifiuti per abitante che nella media europea.", "i rifiuti per abitante sono aumentati.", "i rifiuti per abitante sono diminuiti."),
    emissioni_abitante: semplice(function (c) { return "Un valore di " + numero(c.v, 1) + " vuol dire che " + quando(c.t) + " a ogni abitante in Italia corrispondevano in media " + numero(c.v, 1) + " tonnellate di gas serra (CO₂ equivalente)."; },
      ": in Italia le emissioni per abitante sono più alte della media europea.", ": in Italia le emissioni per abitante sono più basse della media europea.", "le emissioni per abitante sono aumentate.", "le emissioni per abitante sono diminuite.")
  });

  // --- grafici storici speciali (scelti con l'autore del sito)
  var STORICO = { pil_trimestre: "periodi", pil_pro_capite: "classifica", mix_energia: "impilato", reddito_mediano: "reale", stipendio_netto: "reale" };
  function assiY(W, H, ml, mr, y, lo, hi, dd) {
    return '<line x1="' + ml + '" x2="' + (W - mr) + '" y1="' + y(0).toFixed(1) + '" y2="' + y(0).toFixed(1) + '" stroke="#B9AE98"/>' +
      '<text x="' + (ml - 4) + '" y="' + (y(hi) + 4).toFixed(1) + '" text-anchor="end" font-size="10" fill="#7A6A55">' + numero(hi, dd) + "</text>" +
      (lo < 0 ? '<text x="' + (ml - 4) + '" y="' + (y(lo) + 4).toFixed(1) + '" text-anchor="end" font-size="10" fill="#7A6A55">' + numero(lo, dd) + "</text>" : "") +
      '<text x="' + (ml - 4) + '" y="' + (y(0) + 4).toFixed(1) + '" text-anchor="end" font-size="10" fill="#7A6A55">0</text>';
  }
  function storicoSpeciale(ind) {
    var tipo = STORICO[ind.id], W = 320, H = 130, ml = 34, mr = 6, mt = 10, mb = 20;
    if (tipo === "periodi") {
      var s = ind.serie.IT, vals = s.map(function (r) { return r[1]; });
      var lo = Math.min(0, Math.min.apply(null, vals)), hi = Math.max(0, Math.max.apply(null, vals));
      var bw = (W - ml - mr) / s.length, y = function (v) { return mt + (H - mt - mb) * (1 - (v - lo) / (hi - lo)); };
      var b = s.map(function (r, i) { return '<rect x="' + (ml + i * bw).toFixed(2) + '" y="' + y(Math.max(r[1], 0)).toFixed(1) + '" width="' + Math.max(bw * 0.8, 0.8).toFixed(2) + '" height="' + Math.max(Math.abs(y(r[1]) - y(0)), 0.6).toFixed(1) + '" fill="' + (r[1] < 0 ? "#C0392B" : "#00703C") + '"><title>' + esc(periodo(r[0])) + ": " + numero(r[1], 1) + "%</title></rect>"; }).join("");
      var neg2 = 0; s.forEach(function (r, i) { if (i && r[1] < 0 && s[i - 1][1] < 0) neg2++; });
      return '<div class="g-titolo">La serie storica <span>' + esc(periodo(s[0][0])) + " → " + esc(periodo(s[s.length - 1][0])) + '</span></div><div class="grafico"><svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="PIL, variazione di ogni trimestre">' + assiY(W, H, ml, mr, y, lo, hi, 1) + b +
        '<text x="' + ml + '" y="' + (H - 4) + '" font-size="10" fill="#7A6A55">' + s[0][0].slice(0, 4) + '</text><text x="' + (W - mr) + '" y="' + (H - 4) + '" text-anchor="end" font-size="10" fill="#7A6A55">' + s[s.length - 1][0].slice(0, 4) + "</text></svg>" +
        '<div class="legenda"><span><i style="background:#00703C"></i>Trimestre in crescita</span><span><i style="background:#C0392B"></i>Trimestre in calo</span></div></div>' +
        '<p class="g-nota">Una barretta per trimestre (' + s.length + " trimestri), valori come pubblicati dalla fonte. Trimestri in calo subito dopo un altro trimestre in calo: " + neg2 + ".</p>";
    }
    if (tipo === "classifica") {
      var e = DATI.europa && DATI.europa.pil_pro_capite; if (!e || !e.valori) return "";
      var paesi = Object.keys(e.valori).filter(function (p) { return p !== "EU27_2020"; }).sort(function (a, b) { return e.valori[b][1] - e.valori[a][1]; });
      var mx = e.valori[paesi[0]][1];
      return '<div class="g-titolo">Classifica UE <span>' + esc(periodo(e.valori[paesi[0]][0])) + ", UE = 100</span></div>" +
        '<div class="classifica">' + paesi.map(function (p, i) { var v = e.valori[p][1]; return '<div class="cl-riga' + (p === "IT" ? " it" : "") + '"><span class="cl-pos">' + (i + 1) + '</span><span class="cl-nome">' + esc(NOMI_UE[p] || p) + '</span><span class="cl-bar"><i class="cl-cento" style="left:' + (100 / mx * 100).toFixed(1) + '%"></i><b style="width:' + (v / mx * 100).toFixed(1) + '%"></b></span><span class="cl-val">' + numero(v, 0) + "</span></div>"; }).join("") + "</div>" +
        '<p class="g-nota">La linea verticale è la media UE (100). Al posto della serie storica: questo indice serve a confrontare i paesi nello stesso anno, non a misurare la crescita nel tempo (avvertenza Eurostat).</p>';
    }
    if (tipo === "impilato") {
      var m = (ind.mix || {}).IT || []; if (m.length < 3) return "";
      var comp = ind.componenti || [], bw2 = (W - ml - mr) / m.length, y2 = function (v) { return mt + (H - mt - mb) * (1 - v / 100); };
      var barre = m.map(function (r, i) {
        var acc = 0, out = "";
        comp.forEach(function (c) { var q = Math.max(0, r[1][c.id] || 0); if (!q) return; out += '<rect x="' + (ml + i * bw2).toFixed(2) + '" y="' + y2(acc + q).toFixed(1) + '" width="' + (bw2 * 0.82).toFixed(2) + '" height="' + (y2(acc) - y2(acc + q)).toFixed(1) + '" fill="' + COLORI_MIX[c.id] + '"><title>' + r[0] + " · " + esc(c.etichetta) + ": " + numero(q, 1) + "%</title></rect>"; acc += q; });
        if (acc < 100) out += '<rect x="' + (ml + i * bw2).toFixed(2) + '" y="' + y2(100).toFixed(1) + '" width="' + (bw2 * 0.82).toFixed(2) + '" height="' + (y2(acc) - y2(100)).toFixed(1) + '" fill="' + COLORI_MIX.altro + '"><title>' + r[0] + " · Altro: " + numero(100 - acc, 1) + "%</title></rect>";
        return out;
      }).join("");
      return '<div class="g-titolo">La serie storica <span>' + m[0][0] + " → " + m[m.length - 1][0] + '</span></div><div class="grafico"><svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Fonti di energia in Italia per anno">' + barre +
        '<text x="' + (ml - 4) + '" y="' + (y2(100) + 4).toFixed(1) + '" text-anchor="end" font-size="10" fill="#7A6A55">100%</text><text x="' + (ml - 4) + '" y="' + (y2(0) + 4).toFixed(1) + '" text-anchor="end" font-size="10" fill="#7A6A55">0</text>' +
        '<text x="' + ml + '" y="' + (H - 4) + '" font-size="10" fill="#7A6A55">' + m[0][0] + '</text><text x="' + (W - mr) + '" y="' + (H - 4) + '" text-anchor="end" font-size="10" fill="#7A6A55">' + m[m.length - 1][0] + "</text></svg>" +
        '<div class="legenda">' + comp.map(function (c) { return '<span><i style="background:' + COLORI_MIX[c.id] + '"></i>' + esc(c.etichetta) + "</span>"; }).join("") + '<span><i style="background:' + COLORI_MIX.altro + '"></i>Altro</span></div></div>' +
        '<p class="g-nota">Italia, una barra per anno: quota di ogni fonte sull\'energia lorda disponibile, calcolata dal sito sui bilanci energetici Eurostat. Le voci negative (esportazioni nette) non sono disegnate.</p>';
    }
    if (tipo === "reale") {
      var I = indiceAnnuo(), sf = SFASAMENTO_REDDITO[ind.id] || 0, sr = ind.serie.IT; if (!I) return "";
      var pts = sr.map(function (r) { var a = +r[0] - sf; return I.anni[a] ? [+r[0], r[1], r[1] * I.anni[I.base] / I.anni[a]] : [+r[0], r[1], null]; });
      var hi2 = Math.max.apply(null, pts.map(function (p) { return Math.max(p[1], p[2] || 0); })) * 1.06;
      var a0 = pts[0][0], a1 = pts[pts.length - 1][0], bw3 = (W - ml - mr) / (a1 - a0 + 1), x3 = function (a) { return ml + (a - a0) * bw3; }, y3 = function (v) { return mt + (H - mt - mb) * (1 - v / hi2); };
      var bb = pts.map(function (p) { return '<rect x="' + (x3(p[0]) + bw3 * 0.15).toFixed(1) + '" y="' + y3(p[1]).toFixed(1) + '" width="' + (bw3 * 0.7).toFixed(1) + '" height="' + (y3(0) - y3(p[1])).toFixed(1) + '" fill="#00703C" opacity=".85"><title>' + p[0] + ": " + esc(euro(p[1])) + " (euro dell'epoca)</title></rect>"; }).join("");
      var ln = pts.filter(function (p) { return p[2] != null; }).map(function (p) { return (x3(p[0]) + bw3 / 2).toFixed(1) + "," + y3(p[2]).toFixed(1); }).join(" ");
      return '<div class="g-titolo">La serie storica <span>' + a0 + " → " + a1 + '</span></div><div class="grafico"><svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(ind.titolo) + ' in euro dell\'epoca e in euro del ' + I.base + '">' +
        '<line x1="' + ml + '" x2="' + (W - mr) + '" y1="' + y3(0) + '" y2="' + y3(0) + '" stroke="#B9AE98"/>' + bb + '<polyline fill="none" stroke="#C0392B" stroke-width="2" points="' + ln + '"/>' +
        '<text x="' + (ml - 4) + '" y="' + (y3(hi2 / 1.06) + 4).toFixed(1) + '" text-anchor="end" font-size="10" fill="#7A6A55">' + numero(Math.round(hi2 / 1.06 / 1000), 0) + 'k</text>' +
        '<text x="' + ml + '" y="' + (H - 4) + '" font-size="10" fill="#7A6A55">' + a0 + '</text><text x="' + (W - mr) + '" y="' + (H - 4) + '" text-anchor="end" font-size="10" fill="#7A6A55">' + a1 + "</text></svg>" +
        '<div class="legenda"><span><i style="background:#00703C"></i>Euro dell\'epoca</span><span><i style="background:#C0392B"></i>In euro del ' + I.base + "</span></div></div>" +
        '<p class="g-nota">Linea rossa: lo stesso valore riportato ai prezzi del ' + I.base + ", cioè moltiplicato per (indice dei prezzi medio del " + I.base + " ÷ indice medio dell'anno del reddito). Indice armonizzato dei prezzi al consumo per l'Italia, Eurostat prc_hicp_minr; media dei 12 mesi calcolata dal sito." +
        (sf ? " Per il reddito mediano l'anno del reddito è quello prima dell'indagine." : "") + "</p>";
    }
    return "";
  }

  // Temi del Radar (verifica.html) collegati a ogni indicatore
  var TEMI_RADAR = {
    inflazione: ["inflazione"], inflazione_fondo: ["inflazione"], inflazione_alimentari: ["inflazione"], inflazione_energia: ["inflazione_energia"],
    disoccupazione: ["disoccupazione"], disoccupazione_giovani: ["disoccupazione_giovani"], occupazione: ["occupazione"],
    pil_trimestre: ["pil"], pil_anno: ["pil"], debito: ["debito"], deficit: ["deficit"], btp10: ["spread"],
    poverta: ["poverta"], natalita: ["natalita"], stipendio_netto: ["stipendi"], reddito_mediano: ["stipendi"], affitti: ["affitti"], prezzi_case: ["case"], omicidi: ["sicurezza"]
  };

  // Confronto a barre: Italia ora, Italia un anno prima, media UE (o Germania)
  function barreConfronto(righe, dec, ub) {
    righe = righe.filter(function (r) { return r && r.v != null; });
    if (righe.length < 2) return "";
    var vals = righe.map(function (r) { return r.v; });
    var lo = Math.min(0, Math.min.apply(null, vals)), hi = Math.max(0, Math.max.apply(null, vals));
    if (hi === lo) hi = lo + 1;
    var z = (0 - lo) / (hi - lo) * 100;
    return '<div class="cfr">' + righe.map(function (r) {
      var a = (Math.min(r.v, 0) - lo) / (hi - lo) * 100, w = Math.abs(r.v) / (hi - lo) * 100;
      return '<div class="cfr-riga ' + r.cls + (r.v < 0 ? " neg" : "") + '"><span class="cfr-chi">' + esc(r.chi) + '<small>' + esc(r.quando) + '</small></span>' +
        '<span class="cfr-binario"><i class="cfr-zero" style="left:' + z.toFixed(1) + '%"></i><b style="left:' + a.toFixed(1) + "%;width:" + Math.max(w, 0.6).toFixed(1) + '%"></b></span>' +
        '<span class="cfr-val">' + ledCorto(r.v, dec, ub) + "</span></div>";
    }).join("") + "</div>";
  }

  // Periodo in tre caselle: inizio, minimo, massimo
  function periodoSchema(it, dec, ub, t) {
    if (it.length < 3) return "";
    var primo = it[0], mn = it[0], mx = it[0];
    it.forEach(function (r) { if (r[1] < mn[1]) mn = r; if (r[1] > mx[1]) mx = r; });
    var c = function (nome, r) { return '<div><span>' + nome + "</span><b>" + ledCorto(r[1], dec, ub) + "</b><small>" + esc(periodo(r[0])) + "</small></div>"; };
    return '<div class="ps"><div class="ps-testa">Nel periodo <span>' + esc(periodo(primo[0])) + " → " + esc(periodo(t)) + " · " + it.length + " dati</span></div>" +
      '<div class="ps-caselle">' + c("Inizio", primo) + c("Minimo", mn) + c("Massimo", mx) + "</div></div>";
  }

  // Grafico recente: ultimi 5 anni (mensili/trimestrali) o 10 anni (annuali), Italia linea piena verde
  function graficoRecente(ind) {
    var pr = ind.principale || "IT", it = ind.serie[pr] || [];
    if (it.length < 3) return "";
    var anni = /-/.test(it[it.length - 1][0]) ? 5 : 10;
    var ultimo = scomponi(it[it.length - 1][0]).anno, da = ultimo - anni + 1;
    var copia = { titolo: ind.titolo, decimali: ind.decimali, serie: {}, principale: pr, nomi: ind.nomi };
    [pr].concat(Object.keys(ind.serie).filter(function (p) { return p !== pr; })).forEach(function (p) {
      copia.serie[p] = ind.serie[p].filter(function (r) { return scomponi(r[0]) && scomponi(r[0]).anno >= da; });
    });
    return '<div class="g-titolo">Gli ultimi ' + anni + ' anni <span>' + esc(periodo(copia.serie[pr][0][0])) + " → " + esc(periodo(it[it.length - 1][0])) + "</span></div>" + grafico(copia);
  }

  // Grafico storico: un valore per anno su tutto il periodo (media dei valori dell'anno se mensili o trimestrali)
  function graficoStorico(ind) {
    if (STORICO[ind.id]) return storicoSpeciale(ind);
    var medie = function (s) {
      var g = {}; (s || []).forEach(function (r) { var p = scomponi(r[0]); if (!p || r[1] == null) return; (g[p.anno] = g[p.anno] || []).push(r[1]); });
      var att = /-/.test((s || [[""]])[s.length - 1][0]) ? (/Q/.test(s[s.length - 1][0]) ? 4 : /S/.test(s[s.length - 1][0]) ? 2 : 12) : 1;
      return Object.keys(g).sort().filter(function (a) { return g[a].length === att; }).map(function (a) { return [+a, g[a].reduce(function (x, y) { return x + y; }, 0) / g[a].length]; });
    };
    var pr = ind.principale || "IT";
    var it = medie(ind.serie[pr]), altro = pr !== "IT" ? (ind.serie.IT && ind.serie.IT.length ? "IT" : null) : ind.serie.EU27_2020 ? "EU27_2020" : ind.serie.DE ? "DE" : null, ue = altro ? medie(ind.serie[altro]) : [];
    if (it.length < 6) return "";
    var mensile = /-/.test(ind.serie[pr][0][0]);
    var colB = pr === "EU27_2020" ? "#2346A8" : "#00703C", colL = altro === "IT" ? "#00703C" : "#2346A8";
    var W = 320, H = 130, ml = 30, mr = 6, mt = 10, mb = 20;
    var tutti = it.concat(ue).map(function (r) { return r[1]; });
    var lo = Math.min(0, Math.min.apply(null, tutti)), hi = Math.max(0, Math.max.apply(null, tutti)), pad = (hi - lo) * 0.06; hi += pad; if (lo < 0) lo -= pad;
    var a0 = it[0][0], a1 = it[it.length - 1][0], n = a1 - a0 + 1, bw = (W - ml - mr) / n;
    var dd = hi - lo < 10 ? 1 : 0;
    var x = function (a) { return ml + (a - a0) * bw; }, y = function (v) { return mt + (H - mt - mb) * (1 - (v - lo) / (hi - lo)); };
    var barre = it.map(function (r) { var y0 = y(Math.max(r[1], 0)), h = Math.abs(y(r[1]) - y(0)); return '<rect x="' + (x(r[0]) + bw * 0.15).toFixed(1) + '" y="' + y0.toFixed(1) + '" width="' + (bw * 0.7).toFixed(1) + '" height="' + Math.max(h, 0.8).toFixed(1) + '" fill="' + (r[1] < 0 ? "#C0392B" : colB) + '" opacity=".85"><title>' + r[0] + ": " + numero(r[1], 1) + "</title></rect>"; }).join("");
    var linea = ue.filter(function (r) { return r[0] >= a0 && r[0] <= a1; }).map(function (r) { return (x(r[0]) + bw / 2).toFixed(1) + "," + y(r[1]).toFixed(1); }).join(" ");
    var svg = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(ind.titolo) + ", un valore per anno dal " + a0 + " al " + a1 + '">' +
      '<line x1="' + ml + '" x2="' + (W - mr) + '" y1="' + y(0).toFixed(1) + '" y2="' + y(0).toFixed(1) + '" stroke="#B9AE98"/>' + barre +
      (linea ? '<polyline fill="none" stroke="' + colL + '" stroke-width="1.6" points="' + linea + '"/>' : "") +
      '<text x="' + (ml - 4) + '" y="' + (y(hi - pad) + 4).toFixed(1) + '" text-anchor="end" font-size="10" fill="#7A6A55">' + numero(hi - pad, dd) + "</text>" +
      (lo < 0 && y(lo + pad) - y(0) > 12 ? '<text x="' + (ml - 4) + '" y="' + (y(lo + pad) + 4).toFixed(1) + '" text-anchor="end" font-size="10" fill="#7A6A55">' + numero(lo + pad, dd) + "</text>" : "") +
      '<text x="' + (ml - 4) + '" y="' + (y(0) + 4).toFixed(1) + '" text-anchor="end" font-size="10" fill="#7A6A55">0</text>' +
      '<text x="' + ml + '" y="' + (H - 4) + '" font-size="10" fill="#7A6A55">' + a0 + "</text>" +
      '<text x="' + (W - mr) + '" y="' + (H - 4) + '" text-anchor="end" font-size="10" fill="#7A6A55">' + a1 + "</text></svg>";
    return '<div class="g-titolo">La serie storica <span>' + a0 + " → " + a1 + "</span></div>" +
      '<div class="grafico">' + svg + '<div class="legenda"><span><i style="background:' + colB + '"></i>' + esc(NOMI_PAESI[pr] || pr) + "</span>" + (linea ? '<span><i style="background:' + colL + '"></i>' + esc(NOMI_PAESI[altro] || altro) + "</span>" : "") + "</div></div>" +
      '<p class="g-nota">' + (mensile ? "Un valore per anno: media dei valori " + (/Q/.test(ind.serie[pr][0][0]) ? "trimestrali" : /S/.test(ind.serie[pr][0][0]) ? "semestrali" : "mensili") + " pubblicati, calcolata dal sito; solo anni completi." : "Valori annuali come pubblicati dalla fonte.") + "</p>";
  }

  // Mini tabellone del Radar: si riempie dopo, quando arriva data/radar.json
  function radarMini(ind, estero) {
    var temi = TEMI_RADAR[ind.id];
    if (!temi) return "";
    return '<div class="radar-mini" data-temi="' + esc(temi.join(",")) + '"' + (estero ? ' data-estero="1"' : "") + '><div class="rm-testa"><span class="rm-linea">M6</span> STAMPA <span class="rm-ferm">' + (estero ? "notizie da altri paesi" : "titoli sul tema") + '</span></div><div class="rm-righe"><p class="rm-vuoto">Caricamento…</p></div>' +
      '<div class="rm-piede"><a href="verifica.html">M6 Stampa · In evidenza oggi</a><a href="verifica.html#italia-e-mondo">Tutti i titoli →</a></div></div>';
  }
  function riempiRadarMini() {
    var box = document.querySelectorAll(".radar-mini");
    if (!box.length) return;
    fetch("data/radar.json", { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (R) {
      [].forEach.call(box, function (b) {
        var temi = b.getAttribute("data-temi").split(","), estero = b.getAttribute("data-estero") === "1";
        var tit = (R.titoli || []).filter(function (t) { return (estero ? !!t.altro_paese : !t.altro_paese) && (t.temi || []).some(function (x) { return temi.indexOf(x) >= 0; }); })
          .sort(function (a, c) { return a.data < c.data ? 1 : -1; }).slice(0, 4);
        b.querySelector(".rm-righe").innerHTML = tit.length ? tit.map(function (t) {
          var d = new Date(t.data), g = ("0" + d.getDate()).slice(-2) + "/" + ("0" + (d.getMonth() + 1)).slice(-2);
          return '<a class="rm-riga" href="' + esc(t.link) + '" target="_blank" rel="noopener nofollow"><span class="rm-ora">' + g + '</span><span class="rm-test">' + esc(t.testata) + '</span><span class="rm-tit">' + esc(t.titolo) + (t.dichiarazione ? ' <em>dichiarazione</em>' : "") + "</span></a>";
        }).join("") : '<p class="rm-vuoto">' + (estero ? "Nessun titolo su altri paesi su questo tema negli ultimi 14 giorni." : "Nessun titolo sull'Italia su questo tema negli ultimi 14 giorni.") + "</p>";
      });
    }).catch(function () { [].forEach.call(box, function (b) { b.querySelector(".rm-righe").innerHTML = '<p class="rm-vuoto">Stampa non disponibile in questo momento.</p>'; }); });
  }

  // ---------------------------------------------------------- scheda indicatore
  // ---- cifre in euro per gli indicatori in % del PIL (assoluto = stessa tabella Eurostat in milioni di euro)
  function migliaia(x, dec) { var p = Number(x).toFixed(dec).split("."); return p[0].replace(/\B(?=(\d{3})+(?!\d))/g, ".") + (p[1] ? "," + p[1] : ""); }
  function mld(v) { var a = Math.abs(v) / 1e9; return migliaia(v / 1e9, a >= 100 ? 0 : 1); }
  function pilAnno(geo, t) {
    if (geo === "IT") { var i = indIT("pil_euro"); var r = i && i.serie && i.serie.IT ? trova(i.serie.IT, t) : null; return r ? r[1] * 1e9 : null; }
    var e = DATI.europa && DATI.europa.pil_euro; if (!e) return null;
    var x = geo === "EU27_2020" ? e.totale_ue : e.valori[geo];
    return x && x[0] === t ? x[1] * 1e9 : null;
  }
  function popAnno(geo, t) {
    if (geo === "IT") { var i = indIT("popolazione"); var r = i && i.serie && i.serie.IT ? (trova(i.serie.IT, t) || i.serie.IT[i.serie.IT.length - 1]) : null; return r ? r[1] : null; }
    var e = DATI.europa && DATI.europa.popolazione; if (!e) return null;
    var x = geo === "EU27_2020" ? e.totale_ue : e.valori[geo];
    return x ? x[1] : null;
  }
  // o: {pc, dec, eur, t, pil, pop, cosa, cosa_neg, quota (true se l'indicatore è in % del PIL), dataset}
  function notaEuro(o) {
    return '<p class="eur-nota">Cifra in euro: Eurostat' + (o.dataset ? ", tabella " + esc(o.dataset) : "") + (o.quota ? ", la stessa della percentuale, in milioni di euro" : "") +
      (o.quota && o.pil ? " · PIL " + esc(periodo(o.t)) + ": " + mld(o.pil) + " miliardi di euro" : "") + "." +
      (o.quota && o.pop ? " A testa = cifra divisa per i residenti al 1° gennaio (calcolo del sito)." : "") + "</p>";
  }
  function bloccoEuro(o, display, periodoHtml) {
    var neg = o.eur < 0, v = Math.abs(o.eur), grande = v >= 1e9;
    var cosa = neg && o.cosa_neg ? o.cosa_neg : o.cosa;
    var testa = o.quota && o.pop ? migliaia(Math.round(v / o.pop), 0) + " €" : null;
    var rulli = function (txt) {
      return txt.split("").map(function (c) {
        if (!/\d/.test(c)) return '<span class="ec-sep">' + c + "</span>";
        return '<span class="ec-rullo"><span style="--d:' + c + '">' + "0123456789".split("").map(function (x) { return "<i>" + x + "</i>"; }).join("") + "</span></span>";
      }).join("");
    };
    // scontrino con il totale sui rulli del contatore (in miliardi sopra il miliardo)
    var tot = grande ? mld(v) : migliaia(Math.round(v), 0);
    var num = '<div class="eur-scontrino"><div class="es-t">' + esc(cosa) + " · " + esc(periodo(o.t)) + "</div>" +
      '<div class="es-tot"><span>TOTALE</span><div class="ec-cifre"><span class="ec-sep">€</span>' + rulli(tot) + "</div>" +
      '<div class="es-mld">' + (grande ? "miliardi di euro" : "euro") + "</div></div>" +
      (testa ? '<div class="es-r es-p"><span>a testa</span><span><b>' + testa + "</b> per ogni residente</span></div>" : "") + "</div>";
    var fetta = "";
    if (o.quota && Math.abs(o.pc) <= 100) {
      var w = Math.max(Math.abs(o.pc), 1.2);
      fetta = '<button type="button" class="eur-fetta-bt" aria-expanded="false">Fetta del PIL <span>▾</span></button>' +
        '<div class="eur-fetta" hidden><div class="ef-cap">Tutto il PIL ' + esc(periodo(o.t)) + (o.pil ? ": <b>" + mld(o.pil) + " miliardi di euro</b>" : "") + "</div>" +
        '<div class="ef-bar"><i style="width:' + Math.min(w, 100).toFixed(1) + '%"></i></div>' +
        '<div class="ef-lab"><b>' + mld(v) + " miliardi</b> " + esc(cosa) + " · " + numero(Math.abs(o.pc), o.dec) + "% del PIL</div></div>";
    }
    return display + periodoHtml + num + fetta + notaEuro(o);
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest(".eur-fetta-bt"); if (!b) return;
    var f = b.nextElementSibling, apri = f.hidden;
    f.hidden = !apri; b.setAttribute("aria-expanded", apri ? "true" : "false"); b.classList.toggle("on", apri);
  });

  function scheda(ind, generato) {
    var unita = ind.unita || "";
    var unitaBreve = /^%/.test(unita) ? "%" : "";                       // "% del PIL" -> 41,2% del PIL
    var unitaLunga = unita && unita !== "%" ? unita.replace(/^%\s*/, "") : "";
    var fonte = '<div class="fonte">Fonte: <a href="' + esc(ind.fonte.url) + '">' + esc(ind.fonte.nome) + ", tabella " + esc(ind.fonte.dataset) + "</a>" +
      (ind.api_url ? '<span class="solo-esperto-inline"> · <a href="' + esc(ind.api_url) + '">Interrogazione esatta (JSON)</a></span>' : "") +
      (ind.aggiornato_fonte ? '<span class="solo-esperto-inline"> · tabella aggiornata dalla fonte il ' + esc(String(ind.aggiornato_fonte).slice(0, 10).split("-").reverse().join("/")) + "</span>" : "") + "</div>";

    if (ind.stato === "non_disponibile" || !ind.serie || !ind.serie.IT) {
      return '<article class="scheda non-disp" id="' + esc(ind.id) + '"><h3>' + esc(ind.titolo) + '</h3>' +
        '<div class="valore">Dato non disponibile</div>' +
        '<p class="frase">La fonte non ha risposto o ha cambiato formato. Il sito preferisce non mostrare nulla piuttosto che un numero sbagliato.</p>' +
        '<div class="dettagli solo-esperto">Errore tecnico: ' + esc(ind.errore || "") + "</div>" + fonte + "</article>";
    }

    var it = ind.serie.IT;
    var ultimo = it[it.length - 1];
    var t = ultimo[0], v = ultimo[1], flag = ultimo[2];
    var prima = trova(it, annoPrima(t));
    var altri = Object.keys(ind.serie).filter(function (p) { return p !== "IT"; });

    var confronti = "";
    if (prima) confronti += "<span>Un anno prima: <strong>" + numero(prima[1], ind.decimali) + unitaBreve + "</strong></span>";
    altri.forEach(function (p) {
      var stesso = trova(ind.serie[p], t);
      var cls = p === "EU27_2020" ? ' class="ue"' : "";
      if (stesso) confronti += "<span" + cls + ">" + esc(NOMI_PAESI[p] || p) + ", stesso periodo: <strong>" + numero(stesso[1], ind.decimali) + unitaBreve + "</strong>" + (stesso[2] ? " (dato " + esc(statoTesto(stesso[2])) + ")" : "") + "</span>";
      else {
        var ult = ind.serie[p][ind.serie[p].length - 1];
        if (ult) confronti += "<span" + cls + ">" + esc(NOMI_PAESI[p] || p) + " (" + esc(periodo(ult[0])) + "): <strong>" + numero(ult[1], ind.decimali) + unitaBreve + "</strong></span>";
      }
    });
    if (ind.spread && ind.spread.length) {
      var s = ind.spread[ind.spread.length - 1];
      var sPrima = trova(ind.spread, annoPrima(s[0]));
      confronti += "<span>Spread con la Germania (" + esc(periodo(s[0])) + "): <strong>" + numero(s[1], 0) + " punti base</strong>" +
        (sPrima ? " (un anno prima: " + numero(sPrima[1], 0) + ")" : "") + "</span>";
    }

    var avviso = "";
    if (ind.stato === "ferma") {
      avviso = '<div><span class="etichetta">Serie ferma</span> <span class="periodo">la fonte non aggiorna più questa tabella: il dato qui sotto è vecchio, non usarlo come dato attuale</span></div>';
    }
    if (ind.stato === "non_aggiornato") {
      avviso = '<div><span class="etichetta">Non aggiornato</span> <span class="periodo">ultimo scarico riuscito: ' + esc((ind.scaricato || "").slice(0, 10)) + "</span></div>";
    }

    // Andamento su tutto il periodo disponibile: primo valore, minimo e massimo, con le date.
    var andamento = "";
    if (it.length > 2) {
      var primo = it[0], mn = it[0], mx = it[0];
      it.forEach(function (r) { if (r[1] < mn[1]) mn = r; if (r[1] > mx[1]) mx = r; });
      var f = function (r) { return "<strong>" + numero(r[1], ind.decimali) + unitaBreve + "</strong> (" + esc(periodo(r[0])) + ")"; };
      andamento = '<p class="andamento"><b>Nel periodo</b> Dati da ' + esc(periodo(primo[0])) + " a " + esc(periodo(t)) + ": all'inizio " + f(primo) +
        ", minimo " + f(mn) + ", massimo " + f(mx) + ".</p>";
    }

    var righe = it.slice(-6).reverse().map(function (r) {
      return "<tr><td>" + esc(periodo(r[0])) + (r[2] ? ' <span class="etichetta">' + esc(statoTesto(r[2])) + "</span>" : "") + "</td><td>" + numero(r[1], ind.decimali) + unitaBreve + "</td></tr>";
    }).join("");

    // --- confronto a barre (base)
    var ueSerie = ind.serie.EU27_2020 ? "EU27_2020" : ind.serie.DE ? "DE" : null, ueInfo = null;
    if (ueSerie) {
      var st = trova(ind.serie[ueSerie], t), ul = ind.serie[ueSerie][ind.serie[ueSerie].length - 1];
      ueInfo = st ? { v: st[1], t: t, stesso: true } : ul ? { v: ul[1], t: ul[0], stesso: false } : null;
    }
    var ub = unitaBreve;
    var cfr = barreConfronto([
      { chi: "Italia", quando: periodo(t), v: v, cls: "it" },
      prima ? { chi: "Italia, un anno prima", quando: periodo(prima[0]), v: prima[1], cls: "prima" } : null,
      ueInfo ? { chi: ueSerie === "DE" ? "Germania" : "Media UE", quando: ueInfo.stesso ? "stesso periodo" : periodo(ueInfo.t), v: ueInfo.v, cls: "ue" } : null
    ], ind.decimali, ub);
    var spreadRiga = "";
    if (ind.spread && ind.spread.length) {
      var s2 = ind.spread[ind.spread.length - 1], s2p = trova(ind.spread, annoPrima(s2[0]));
      spreadRiga = '<p class="cfr-nota">Spread con la Germania (' + esc(periodo(s2[0])) + "): <b>" + numero(s2[1], 0) + " punti base</b>" + (s2p ? " · un anno prima " + numero(s2p[1], 0) : "") + "</p>";
    }
    // --- come leggerlo: frasi sul dato
    var ctx = { v: v, t: t, p: prima ? prima[1] : null, tp: prima ? prima[0] : null, serie: it, eps: Math.pow(10, -(+ind.decimali || 0)) / 2,
      ue: ueSerie === "EU27_2020" ? ueInfo : null, de: ueSerie === "DE" ? ueInfo : null,
      N: function (x) { return numero(x, ind.decimali) + (ind.id in UNITA_N ? UNITA_N[ind.id] : (ub || (unitaLunga ? " " + unitaLunga : ""))); },
      P: function (x) { if (DIFF[ind.id]) return DIFF[ind.id](x); var s = numero(x, ind.decimali > 1 ? 2 : 1); return s + (s === "1" || s === "1,0" ? " punto" : " punti"); } };
    var lettura = LETTURA[ind.id] ? LETTURA[ind.id](ctx).filter(Boolean) : null;
    var come = lettura ? '<div class="come lettura"><b>Come leggerlo</b><ul>' + lettura.map(function (x) { return "<li>" + esc(articoli(x)) + "</li>"; }).join("") + "</ul></div>"
      : '<p class="come"><b>Come leggerlo</b>' + esc(ind.come_leggerlo) + "</p>";
    var definizione = DEFINIZIONI[ind.id] ? '<p class="definizione"><b>Che cos\'è</b> ' + esc(DEFINIZIONI[ind.id]) + "</p>" : '<p class="frase">' + esc(ind.frase.charAt(0).toUpperCase() + ind.frase.slice(1)) + ".</p>";

    var dispIT = '<div class="' + clsValore(numero(v, ind.decimali)) + '">' + led(numero(v, ind.decimali)) + (unitaBreve ? '<span class="pc">' + unitaBreve + '</span>' : '') + (unitaLunga ? "<small>" + esc(unitaLunga) + "</small>" : "") + "</div>";
    var perIT = '<div class="periodo">' + esc(periodo(t)) + (flag ? '<span class="dato-stato"> · dato ' + esc(statoTesto(flag)) + "</span>" : "") + "</div>";
    var eurIT = null;
    if (ind.assoluto && ind.assoluto.cosa && ind.assoluto.periodo === t && ind.assoluto.valore != null) {
      var quota = ind.unita === "% del PIL";
      eurIT = { pc: v, dec: ind.decimali, eur: ind.assoluto.valore, t: t, pil: quota ? pilAnno("IT", t) : null, pop: quota ? popAnno("IT", t) : null,
        cosa: ind.assoluto.cosa, cosa_neg: ind.assoluto.cosa_neg, quota: quota, dataset: ind.assoluto.dataset };
    }
    return '<article class="scheda" id="' + esc(ind.id) + '">' +
      "<h3>" + esc(ind.titolo) + "</h3>" + avviso +
      (eurIT ? bloccoEuro(eurIT, dispIT, perIT) : dispIT + perIT) +
      definizione + cfr + spreadRiga +
      (ind.mix ? barreMix(ind) : "") + periodoSchema(it, ind.decimali, ub, t) +
      (ind.esempio_euro && v != null && ind.unita === "%" ? '<p class="in-numeri"><b>In euro</b> Con una variazione del ' + numero(v, ind.decimali) + "% in un anno, " + esc(ind.esempio_euro.testo) + " oggi " + (v >= 0 ? "costerebbe" : "costerebbe invece") + " in media <strong>" + esc(euro(ind.esempio_euro.base * (1 + v / 100))) + "</strong>" + ' <span class="periodo">(' + (v >= 0 ? "+" : "−") + esc(euro(Math.abs(ind.esempio_euro.base * v / 100))) + "). Esempio di calcolo: non è un prezzo medio rilevato.</span></p>" : "") +
      (ind.esempio_consumo && v != null ? '<p class="in-numeri"><b>In euro</b> Per ' + esc(ind.esempio_consumo.testo) + ": circa <strong>" + esc(euro(v * ind.esempio_consumo.quantita)) + "</strong> l'anno di elettricità, tasse incluse " + '<span class="periodo">(prezzo medio × consumo: esempio di calcolo)</span></p>' : "") +
      (ind.assoluto && ind.assoluto.valore != null && !eurIT ? '<p class="in-numeri"><b>In numeri</b> ' + esc(numeroGrande(ind.assoluto.valore)) + " " + esc(ind.assoluto.etichetta) + " (" + esc(periodo(ind.assoluto.periodo)) + ")" +
        (ind.assoluto.anno_prima != null ? '<span class="periodo"> · un anno prima ' + esc(numeroGrande(ind.assoluto.anno_prima)) + "</span>" : "") + "</p>" : "") +
      come +
      '<div class="solo-esperto esperto-blocco"><div class="esperto-etichetta">Per esperti</div>' +
      (ind.chi_decide ? '<p class="chi"><span>Chi decide:</span> <b>' + esc(ind.chi_decide.chi) + "</b> — " + esc(ind.chi_decide.testo) + "</p>" : "") +
      graficoRecente(ind) + graficoStorico(ind) +
      '<div class="dettagli"><p class="nota-dati"><b>I dati</b> ' + esc(ind.nota_esperto) + "</p>" +
      (lettura ? '<p class="nota-dati"><b>Da sapere</b> ' + esc(ind.come_leggerlo) + "</p>" : "") +
      (ind.avvisi && ind.avvisi.length ? '<p class="nota-dati"><b>Note tecniche</b> ' + esc(ind.avvisi.join(" · ")) + "</p>" : "") +
      '<table><tr><th>Ultimi valori, Italia</th><th></th></tr>' + righe + "</table></div>" +
      radarMini(ind) + "</div>" +
      fonte + "</article>";
  }

  // Barre «di che cosa è fatta l'energia»: Italia oggi, Italia all'inizio della serie, media UE oggi
  var COLORI_MIX = { gas: "#E0A030", petrolio: "#6B4F3A", carbone: "#3A3A3A", rinnovabili: "#2E9E5B", nucleare: "#7B5EA7", elettricita: "#3B82C4", altro: "#BDB6A6" };
  function barreMix(ind) {
    var comp = ind.componenti || [];
    var riga = function (geo, quale) {
      var s = (ind.mix || {})[geo] || []; if (!s.length) return "";
      var r = quale === "primo" ? s[0] : s[s.length - 1], q = r[1], somma = 0, pezzi = "";
      comp.forEach(function (c) {
        if (q[c.id] == null) return;
        var v = Math.max(0, q[c.id]); somma += q[c.id];
        pezzi += '<span style="width:' + v.toFixed(2) + "%;background:" + COLORI_MIX[c.id] + '" title="' + esc(c.etichetta) + ": " + numero(q[c.id], 1) + '%"></span>';
      });
      var altro = 100 - somma;
      if (altro > 0.05) pezzi += '<span style="width:' + altro.toFixed(2) + "%;background:" + COLORI_MIX.altro + '" title="Altro: ' + numero(altro, 1) + '%"></span>';
      return '<div class="mix-riga"><div class="mix-chi">' + esc(NOMI_PAESI[geo] || geo) + " · " + esc(periodo(r[0])) + '</div><div class="mix-barra">' + pezzi + "</div></div>";
    };
    var ultimo = ((ind.mix.IT || []).slice(-1)[0] || [null, {}])[1];
    var somma = 0;
    var leg = comp.filter(function (c) { return ultimo[c.id] != null; }).map(function (c) {
      somma += ultimo[c.id];
      return '<span><i style="background:' + COLORI_MIX[c.id] + '"></i>' + esc(c.etichetta) + " <b>" + numero(ultimo[c.id], 1) + "%</b></span>";
    }).join("");
    if (Math.abs(100 - somma) > 0.05) leg += '<span><i style="background:' + COLORI_MIX.altro + '"></i>Altro <b>' + numero(100 - somma, 1) + "%</b></span>";
    return '<div class="mix">' + (ind.soloUltimo ? riga("EU27_2020", "ultimo") + riga("IT", "ultimo") : riga("IT", "ultimo") + riga("IT", "primo") + riga("EU27_2020", "ultimo")) +
      '<div class="mix-legenda"><span class="mix-nota">Italia, ultimo anno:</span>' + leg + "</div></div>";
  }

  // ---------------------------------------------------------- Bologna (dati manuali)
  function schedaManuale(d) {
    return '<article class="scheda"><h3>' + esc(d.titolo) + "</h3>" +
      '<div class="periodo">' + esc(d.territorio) + " · " + esc(d.periodo) + "</div>" +
      '<div class="valore">' + numero(d.valore, 0) + "<small>" + esc(d.unita) + "</small></div>" +
      (d.confronto ? '<p class="frase">' + esc(d.confronto.charAt(0).toUpperCase() + d.confronto.slice(1)) + ".</p>" : "") +
      '<div class="dettagli solo-esperto">Dato inserito a mano, verificato il ' + esc(d.verificato) + ". Sarà sostituito dal collegamento automatico alla fonte.</div>" +
      '<div class="fonte">Fonte: <a href="' + esc(d.url) + '">' + esc(d.fonte) + "</a></div></article>";
  }

  // ---------------------------------------------------------- Verifica il dato
  var VERDETTI = {
    corretto: "Corretto",
    incompleto: "Corretto ma incompleto",
    fuorviante: "Fuorviante",
    falso: "Falso",
    non_verificabile: "Non verificabile"
  };
  function schedaVerifica(v) {
    var dom = v.domande.map(function (q) { return '<div class="domanda"><b>' + esc(q.d) + "</b>" + esc(q.r) + "</div>"; }).join("");
    var fonti = v.fonti.map(function (f) { return '<a href="' + esc(f.u) + '">' + esc(f.t) + "</a>"; }).join(" · ");
    var verdetto = v.verdetto ? '<span class="verdetto v-' + esc(v.verdetto) + '">' + esc(v.verdetto_testo || VERDETTI[v.verdetto] || v.verdetto) + "</span>" : "";
    var o = v.origine;
    var origine = o ? '<div class="origine">' + (o.tipo === "articolo" ? "Articolo" : o.tipo === "dichiarazione" ? "Dichiarazione" : "Fonte") + ": " +
      (o.url ? '<a href="' + esc(o.url) + '">' : "") + esc([o.testata, o.titolo].filter(Boolean).join(", ")) + (o.url ? "</a>" : "") +
      (o.data ? " · " + esc(o.data) : "") + "</div>" : "";
    return '<article class="verifica" id="verifica-' + esc(v.id) + '">' +
      '<div class="verifica-testa"><div class="tema">' + esc(v.tema) + "</div>" + verdetto + "</div>" +
      "<h3>" + esc(v.affermazione) + "</h3>" + origine + "<p>" + esc(v.intro) + "</p>" +
      '<div class="domande">' + dom + "</div>" +
      '<p class="conclusione"><strong>Lettura onesta.</strong> ' + esc(v.conclusione) + "</p>" +
      '<div class="solo-esperto">Per l\'esperto: ' + esc(v.esperto) + "</div>" +
      '<div class="fonti">Scheda scritta il ' + esc(v.data) + ". Fonti: " + fonti + "</div></article>";
  }

  // ---------------------------------------------------------- intestazioni e «in breve»
  var ICONE = {
    prezzi: '<path d="M4 7h16M4 12h16M4 17h10"/><circle cx="18" cy="17" r="2"/>',
    crescita: '<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
    lavoro: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2"/>',
    conti: '<path d="M3 10l9-6 9 6"/><path d="M5 10v9M19 10v9M9 10v9M15 10v9M3 21h18"/>',
    societa: '<circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2.5"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M14 20c0-2.5 1.5-4.5 3-4.5s4 1.5 4 4.5"/>',
    sicurezza: '<path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z"/>',
    lente: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-5-5"/>',
    citta: '<path d="M3 21V10l5-3v14M8 21V5l7-2v18M15 21V9l6 3v9M3 21h18"/>'
  };
  var ICONE_SEZIONI = { "Casa": "casa", "Redditi e bollette": "calcolatrice", "Prezzi": "prezzi", "Crescita": "crescita", "Lavoro": "lavoro", "Conti pubblici e finanza": "conti", "Società": "societa", "Sicurezza": "sicurezza", "Energia": "fulmine", "Ambiente": "foglia",
    "Tassi e BCE": "conti", "Armi e difesa": "sicurezza", "Manovra e tasse": "conti", "Pensioni": "societa", "Sanità": "societa", "Trasporti": "bus" };
  var DESCRIZIONI = {
    "Prezzi": "Quanto aumenta il costo della vita, e da dove viene l'aumento. Italia e media UE.",
    "Crescita": "Quanto produce l'economia e come si confronta con il resto d'Europa.",
    "Redditi e bollette": "Quanto si guadagna e quanto costa l'energia, in euro.",
    "Casa": "Prezzi delle case e affitti: come cambiano e chi può intervenire.",
    "Lavoro": "Chi lavora, chi cerca lavoro e chi è fuori dal mercato. Italia e media UE.",
    "Conti pubblici e finanza": "Debito, deficit e quanto costa allo Stato indebitarsi.",
    "Società": "Nascite, salute, giovani, povertà e disuguaglianze: i cambiamenti lenti che contano di più.",
    "Sicurezza": "I dati sui reati più confrontabili tra paesi.",
    "Energia": "Da dove arriva l'energia, quanta se ne produce in casa e quanta se ne compra all'estero.",
    "Ambiente": "Rifiuti, riciclo ed emissioni di gas serra: come cambiano negli anni.",
    "Tassi e BCE": "Il tasso deciso dalla BCE e quanto costa un mutuo per la casa: dati della Banca centrale europea.",
    "Armi e difesa": "Quanto spende lo Stato per la difesa, in rapporto al PIL. Italia e media UE.",
    "Manovra e tasse": "Quanto pesano tasse e contributi e quanto costano gli interessi sul debito: i due vincoli di ogni legge di bilancio.",
    "Pensioni": "Quanto spende lo Stato per le pensioni di vecchiaia, in rapporto al PIL.",
    "Sanità": "Quanto spende lo Stato per la sanità e quanti posti letto hanno gli ospedali.",
    "Trasporti": "Come ci si muove: quanto si usa il treno, e quanto sono sicure le strade."
  };
  ICONE.fulmine = '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>';
  ICONE.foglia = '<path d="M5 19c0-8 6-14 15-14 0 9-6 15-14 15"/><path d="M5 19c3-4 6-7 10-9"/>';
  ICONE.home = '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>';
  ICONE.chiave = '<path d="M14.7 6.3a4 4 0 0 0 5 5L21 13l-8 8-3-3 8-8-1.3-1.3a4 4 0 0 1-5-5l2.3 2.3 2-2z"/><path d="M6 18l-2 2"/>';
  ICONE.urna = '<path d="M4 11h16v9H4z"/><path d="M8 11V5h8v6"/><path d="M10 8h4"/><path d="M9 15h6"/>';
  ICONE.radar = '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><path d="M12 12l6-6"/><circle cx="12" cy="12" r="1.2"/>';
  // M6 Stampa: icone scelte da Francesco il 14/12 (orologio di stazione, Due Torri storte, mappamondo, giornale)
  ICONE.orologio = '<circle cx="12" cy="12" r="9"/><path d="M12 4.6v1.4M12 18v1.4M4.6 12H6M18 12h1.4"/><path d="M12 7.5V12l3.2 2"/><circle cx="12" cy="12" r=".9" fill="currentColor"/>';
  ICONE.torri = '<path d="M12 21.5s-6.5-5.7-6.5-11.5a6.5 6.5 0 0 1 13 0c0 5.8-6.5 11.5-6.5 11.5z"/><path d="M10 13.6 10.6 5.4h1.5l-.4 8.2"/><path d="M12.9 13.6l1.5-5.1 1.4.4-1.2 4.7"/><path d="M9 13.6h7"/>';
  // Italia ed Europa: cerchio di stelle europee con IT/EU
  ICONE.italiaeuropa = '<circle cx="12.00" cy="2.00" r=".75" fill="currentColor" stroke="none"/><circle cx="17.00" cy="3.34" r=".75" fill="currentColor" stroke="none"/><circle cx="20.66" cy="7.00" r=".75" fill="currentColor" stroke="none"/><circle cx="22.00" cy="12.00" r=".75" fill="currentColor" stroke="none"/><circle cx="20.66" cy="17.00" r=".75" fill="currentColor" stroke="none"/><circle cx="17.00" cy="20.66" r=".75" fill="currentColor" stroke="none"/><circle cx="12.00" cy="22.00" r=".75" fill="currentColor" stroke="none"/><circle cx="7.00" cy="20.66" r=".75" fill="currentColor" stroke="none"/><circle cx="3.34" cy="17.00" r=".75" fill="currentColor" stroke="none"/><circle cx="2.00" cy="12.00" r=".75" fill="currentColor" stroke="none"/><circle cx="3.34" cy="7.00" r=".75" fill="currentColor" stroke="none"/><circle cx="7.00" cy="3.34" r=".75" fill="currentColor" stroke="none"/><g class="iteu" fill="currentColor" stroke="none" font-family="Work Sans, Arial, sans-serif" font-weight="800" text-anchor="middle"><text x="12" y="11.4" font-size="6.4">IT</text><text x="12" y="18" font-size="6.4">EU</text></g>';
  ICONE.mondo = '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M4.6 7.5h14.8M4.6 16.5h14.8"/><path d="M12 3a13.5 13.5 0 0 1 0 18 13.5 13.5 0 0 1 0-18"/>';
  ICONE.giornale = '<path d="M4 4h12v14.5a2.5 2.5 0 0 0 2.5 2.5H6.5A2.5 2.5 0 0 1 4 18.5z"/><path d="M16 8h4v10.5a2.5 2.5 0 0 1-2.5 2.5"/><path d="M7 7.5h6M7 11h6M7 14h6M7 17h4"/>';
  ICONE.moneta = '<circle cx="12" cy="12" r="9"/><path d="M15 9.5a3 3 0 0 0-3-1.5c-1.7 0-3 .9-3 2s1.3 1.6 3 2 3 .9 3 2-1.3 2-3 2a3 3 0 0 1-3-1.5"/><path d="M12 6v12"/>';
  ICONE.freccia = '<path d="M5 12h14"/><path d="M13 6l6 6-6 6"/>';
  ICONE.palazzo = '<path d="M3 21h18"/><path d="M5 21V10M9 21V10M15 21V10M19 21V10"/><path d="M2 10h20L12 3z"/>';
  function iconaMenu(nome) { return ICONE[nome] ? '<svg class="icona-menu" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' + ICONE[nome] + "</svg>" : ""; }
  function icona(nome) {
    return ICONE[nome] ? '<svg class="icona" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + ICONE[nome] + "</svg>" : "";
  }
  function intestazione(titolo, testo, ic) {
    return '<div class="sezione-testa">' + icona(ic) + "<div><h2>" + esc(titolo) + "</h2>" + (testo ? "<p>" + esc(testo) + "</p>" : "") + "</div></div>";
  }
  function inBreve(perId) {
    var voci = [
      ["inflazione", "Inflazione"], ["disoccupazione", "Disoccupazione"], ["pil_anno", "PIL sull'anno"],
      ["btp10", "Spread con la Germania"], ["debito", "Debito / PIL"]
    ];
    var tess = voci.map(function (v) {
      var ind = perId[v[0]];
      if (!ind || !ind.serie || !ind.serie.IT || ind.stato === "non_disponibile" || ind.stato === "ferma") return "";
      var ult, testo, prima, delta = "";
      if (v[0] === "btp10" && ind.spread && ind.spread.length) {
        ult = ind.spread[ind.spread.length - 1];
        testo = numero(ult[1], 0) + "<small> pb</small>";
        prima = trova(ind.spread, annoPrima(ult[0]));
        if (prima) delta = "un anno prima " + numero(prima[1], 0);
      } else {
        ult = ind.serie.IT[ind.serie.IT.length - 1];
        testo = numero(ult[1], ind.decimali) + "%";
        prima = trova(ind.serie.IT, annoPrima(ult[0]));
        if (prima) delta = "un anno prima " + numero(prima[1], ind.decimali) + "%";
      }
      return '<a class="tessera" href="#' + esc(ind.id) + '"><span class="tessera-nome">' + esc(v[1]) + '</span><span class="tessera-valore">' + testo +
        '</span><span class="tessera-periodo">' + esc(periodo(ult[0])) + (delta ? " · " + esc(delta) : "") + "</span></a>";
    }).join("");
    return tess ? '<section class="in-breve" aria-label="In breve"><div class="in-breve-titolo"><span class="bandiera" aria-hidden="true"><i></i><i></i><i></i></span>In breve · Italia</div><div class="tessere">' + tess + "</div></section>" : "";
  }


  ICONE.casa = '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>';
  ICONE.europa = '<circle cx="12" cy="12" r="9"/><path d="M12 5.5l.6 1.4 1.5.1-1.1 1 .4 1.5-1.4-.8-1.4.8.4-1.5-1.1-1 1.5-.1z"/>';
  ICONE.grafico = '<path d="M4 20V4M4 20h16"/><circle cx="9" cy="14" r="1.5"/><circle cx="13" cy="10" r="1.5"/><circle cx="17" cy="7" r="1.5"/><path d="M7 16l12-10"/>';
  ICONE.mappa = '<path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14M15 6v14"/>';
  ICONE.calcolatrice = '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8 12h2M14 12h2M8 16h2M14 16h2"/>';
  ICONE.voto = '<path d="M4 12l5 5L20 6"/><rect x="3" y="3" width="18" height="18" rx="3"/>';
  ICONE.bilancia = '<path d="M12 3v18M5 21h14M6 7h12"/><path d="M6 7l-3 6a3 3 0 0 0 6 0zM18 7l-3 6a3 3 0 0 0 6 0z"/>';
  ICONE.italia = '<path d="M4 17l4-4 3 3 5-6 4 4"/><path d="M3 21h18"/>';
  ICONE.info = '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>';

  // ---------------------------------------------------------- struttura comune
  var PAGINE = [
    ["index.html", "Home", "home"],
    ["italia.html", "Italia", "italia"],
    ["bologna.html", "Bologna", "bologna"],
    ["europa.html", "Europa", "europa"],
    ["analisi.html", "Analisi", "analisi"],
    ["verifica.html", "Stampa", "verifica"],
    ["chi-decide.html", "Chi decide cosa", "chi-decide"],
    ["calcolatrice.html", "Calcolatrice", "calcolatrice"],
    ["elezioni.html", "Sindaco Bo. 2027", "elezioni"],
    ["governo.html", "Elezioni Gov. 2027", "governo"],

  ];
  var PAGINA = document.body.getAttribute("data-pagina") || "home";
  var DATI = null;

  // Emblemi: Due Torri in rossoblù (disegno originale, non lo stemma ufficiale del Comune), tricolore, bandiera UE
  var EMBLEMI = (function () {
    var torri = '<svg viewBox="0 0 24 16"><rect width="12" height="16" fill="#C8102E"/><rect x="12" width="12" height="16" fill="#1C3F94"/>' +
      '<path d="M9 16V3.2h2.2V2h1V3.2h.8V16z" fill="#fff"/><path d="M13.6 16l.9-9.5h2.4l-.4 9.5z" fill="#fff"/></svg>';
    var italia = '<svg viewBox="0 0 24 16"><rect width="8" height="16" fill="#009246"/><rect x="8" width="8" height="16" fill="#fff"/><rect x="16" width="8" height="16" fill="#CE2B37"/></svg>';
    var stelle = "";
    for (var i = 0; i < 12; i++) {
      var a = i * Math.PI / 6, cx = 12 + 4.6 * Math.sin(a), cy = 8 - 4.6 * Math.cos(a), p = [];
      for (var k = 0; k < 10; k++) { var r = k % 2 ? 0.42 : 1.05, b = k * Math.PI / 5; p.push((cx + r * Math.sin(b)).toFixed(2) + "," + (cy - r * Math.cos(b)).toFixed(2)); }
      stelle += '<polygon points="' + p.join(" ") + '" fill="#FFCC00"/>';
    }
    var ue = '<svg viewBox="0 0 24 16"><rect width="24" height="16" fill="#003399"/>' + stelle + "</svg>";
    return { bologna: torri, italia: italia, europa: ue };
  })();
  var BANDIERA_PAGINA = { italia: "italia", casa: "italia", governo: "italia", bologna: "bologna", mappa: "bologna", elezioni: "bologna", europa: "europa" };
  function bandierina(chi) { return EMBLEMI[chi] ? '<span class="bandierina" aria-hidden="true">' + EMBLEMI[chi] + "</span>" : ""; }

  // Menu: voci principali con pannello a tendina (gruppi di sotto-argomenti)
  // Mondo · temi caldi (dalle testate del mondo, data/radar_estero.json)
  var MO_CALDI = ["Armi e difesa", "Energia e bollette", "Migranti", "Lavoro e salari", "Prezzi e carrello", "Sanità", "Tassi d'interesse"];
  var MENU = [
    { nome: "Home", url: "index.html", icona: "home", pagine: ["home"] },
    { nome: "Italia", url: "italia.html", bandiera: "italia", pagine: ["italia", "casa"], gruppi: [
      ["Moneta", [["Prezzi", "italia.html#prezzi"], ["Redditi e bollette", "italia.html#redditi-e-bollette"], ["Casa", "italia.html#casa"], ["Tassi e BCE", "italia.html#tassi-e-bce"]]],
      ["Economia", [["Crescita", "italia.html#crescita", "capo"], ["Lavoro", "italia.html#lavoro", "capo"], ["Conti pubblici e finanza", "italia.html#conti-pubblici-e-finanza", "capo"],
        ["Armi e difesa", "italia.html#armi-e-difesa"], ["Manovra e tasse", "italia.html#manovra-e-tasse"], ["Pensioni", "italia.html#pensioni"], ["Sanità", "italia.html#sanita"]]],
      ["Società", [["Popolazione e salute", "italia.html#societa"], ["Sicurezza", "italia.html#sicurezza"], ["Trasporti", "italia.html#trasporti"]]],
      ["Energia e ambiente", [["Energia", "italia.html#energia"], ["Ambiente", "italia.html#ambiente"]]],
      ["Mappa", [["Mappa delle regioni", "italia.html#mappa-delle-regioni"]]],
      ["Vedi anche", [["Confronto con l'UE", "europa.html"], ["Calcolatrice", "calcolatrice.html"], ["Chi decide cosa", "chi-decide.html"]]]] },
    { nome: "Bologna", url: "bologna.html", bandiera: "bologna", pagine: ["bologna", "mappa"], gruppi: [
      ["Società", [["Popolazione", "bologna.html#popolazione"], ["Nascite e morti", "bologna.html#nascite-e-morti"], ["Residenti per quartiere", "bologna.html#residenti"]]],
      ["Economia e casa", [["Redditi", "bologna.html#redditi"], ["Lavoro e prezzi", "bologna.html#lavoro-e-prezzi"], ["Casa", "bologna.html#abitazioni"], ["Turismo", "bologna.html#turismo"]]],
      ["Trasporti", [["Trasporto pubblico", "bologna.html#trasporto-pubblico"], ["Auto e strade", "bologna.html#auto-e-strade"]]],
      ["Ambiente", [["Rifiuti", "bologna.html#rifiuti"], ["Clima", "bologna.html#clima"]]],
      ["Mappa", [["Mappa dei quartieri", "bologna.html#quartieri"]]],
      ["Vedi anche", [["Sindaco Bo. 2027", "elezioni.html#candidati"], ["Chi decide cosa", "chi-decide.html"], ["Notizie su Bologna (Stampa)", "verifica.html#bologna"]]]] },
    { nome: "Europa", url: "europa.html", bandiera: "europa", pagine: ["europa"], gruppi: [
      ["Moneta", [["Prezzi", "europa.html#prezzi"], ["Redditi e bollette", "europa.html#redditi-e-bollette"], ["Casa", "europa.html#casa"]]],
      ["Economia", [["Crescita", "europa.html#crescita", "capo"], ["Lavoro", "europa.html#lavoro", "capo"], ["Conti pubblici e finanza", "europa.html#conti-pubblici-e-finanza", "capo"],
        ["Armi e difesa", "europa.html#armi-e-difesa"], ["Manovra e tasse", "europa.html#manovra-e-tasse"], ["Pensioni", "europa.html#pensioni"], ["Sanità", "europa.html#sanita"]]],
      ["Società", [["Popolazione e salute", "europa.html#societa"], ["Sicurezza", "europa.html#sicurezza"], ["Trasporti", "europa.html#trasporti"]]],
      ["Energia e ambiente", [["Energia", "europa.html#energia"], ["Ambiente", "europa.html#ambiente"]]],
      ["Mappa", [["Mappa dei 27 paesi", "europa.html#mappa-ue"]]]] },
    { nome: "Elezioni", url: "elezioni.html", icona: "urna", pagine: ["elezioni", "governo"], gruppi: [
      ["Sindaco Bo. 2027", [["Candidati", "elezioni.html#candidati"], ["Partiti e liste", "elezioni.html#partiti"], ["Voto 2021", "elezioni.html#dati-2021"], ["Programmi", "elezioni.html#programmi"], ["Confronto dei programmi", "elezioni.html#confronto"]]],
      ["Elezioni Gov. 2027", [["Candidati premier", "governo.html#candidati-premier"], ["Coalizioni e partiti", "governo.html#coalizioni"], ["Voto 2022", "governo.html#voto-2022"], ["Programmi", "governo.html#programmi"], ["Confronto dei programmi", "governo.html#confronto"]]]] },
    { nome: "Strumenti", url: "analisi.html", icona: "chiave", pagine: ["analisi", "calcolatrice", "chi-decide"], gruppi: [
      ["Analisi", [["Curva di Phillips", "analisi.html#phillips"], ["Legge di Okun", "analisi.html#okun"], ["Energia e inflazione", "analisi.html#energia"]]],
      ["Calcolatrice", [["Quanto valgono i tuoi soldi", "calcolatrice.html"]]],
      ["Chi decide cosa", [["Comune, Regione, Stato, UE", "chi-decide.html"]]]] },
    { nome: "Stampa", url: "verifica.html", icona: "giornale", pagine: ["verifica"], gruppi: [
      ["In evidenza oggi", [["Il treno dei titoli", "verifica.html#in-evidenza"]]],
      ["Bologna", [["Per argomento", "verifica.html#bologna", "capo"], ["Società", "verifica.html#bo-arg-societa"], ["Economia e casa", "verifica.html#bo-arg-economia-e-casa"], ["Trasporti", "verifica.html#bo-arg-trasporti"], ["Ambiente", "verifica.html#bo-arg-ambiente"], ["Comunali 2027", "verifica.html#bo-arg-comunali-2027"], ["Chi parla", "verifica.html#bologna-chi-parla", "capo"], ["Matteo Lepore", "verifica.html#bo-chi-matteo-lepore"], ["Elisabetta Gualmini", "verifica.html#bo-chi-elisabetta-gualmini"], ["Giovanni Favia", "verifica.html#bo-chi-giovanni-favia"], ["Alberto Zanni", "verifica.html#bo-chi-alberto-zanni"], ["Luca Prodi", "verifica.html#bo-chi-luca-prodi"], ["Elena Ugolini", "verifica.html#bo-chi-elena-ugolini"], ["Temi caldi", "verifica.html#bologna-temi-caldi", "capo"], ["Tram", "verifica.html#bo-caldi-tram"], ["Traffico", "verifica.html#bo-caldi-traffico"], ["Cantieri", "verifica.html#bo-caldi-cantieri"], ["Bus e Tper", "verifica.html#bo-caldi-bus-e-tper"], ["Parcheggi", "verifica.html#bo-caldi-parcheggi"], ["Bici e pedoni", "verifica.html#bo-caldi-bici-e-pedoni"], ["Treni e stazione", "verifica.html#bo-caldi-treni-e-stazione"], ["Sicurezza", "verifica.html#bo-caldi-sicurezza"], ["Casa e affitti", "verifica.html#bo-caldi-casa-e-affitti"], ["Rifiuti e pulizia", "verifica.html#bo-caldi-rifiuti-e-pulizia"], ["Aria e clima", "verifica.html#bo-caldi-aria-e-clima"], ["Scuole e nidi", "verifica.html#bo-caldi-scuole-e-nidi"]]],
      ["Italia ed Europa", [["Italia", "verifica.html#italia-argomento", "capo"], ["Per argomento", "verifica.html#italia-argomento", "capo2"], ["Società", "verifica.html#it-arg-societa"], ["Economia e casa", "verifica.html#it-arg-economia-e-casa"], ["Trasporti", "verifica.html#it-arg-trasporti"], ["Ambiente", "verifica.html#it-arg-ambiente"], ["Elezioni Gov. 2027", "verifica.html#it-arg-elezioni-gov-2027"], ["Temi caldi", "verifica.html#italia-temi-caldi", "capo2"], ["Armi e difesa", "verifica.html#it-caldi-armi-e-difesa"], ["Energia e bollette", "verifica.html#it-caldi-energia-e-bollette"], ["Manovra e tasse", "verifica.html#it-caldi-manovra-e-tasse"], ["Prezzi e carrello", "verifica.html#it-caldi-prezzi-e-carrello"], ["Lavoro e salari", "verifica.html#it-caldi-lavoro-e-salari"], ["Pensioni", "verifica.html#it-caldi-pensioni"], ["Sanità", "verifica.html#it-caldi-sanita"], ["Migranti", "verifica.html#it-caldi-migranti"], ["Tassi e BCE", "verifica.html#it-caldi-tassi-e-bce"], ["Europa", "verifica.html#europa-argomento", "capo"], ["Per argomento", "verifica.html#europa-argomento", "capo2"], ["Società", "verifica.html#eu-arg-societa"], ["Economia e casa", "verifica.html#eu-arg-economia-e-casa"], ["Trasporti", "verifica.html#eu-arg-trasporti"], ["Ambiente", "verifica.html#eu-arg-ambiente"], ["Temi caldi", "verifica.html#europa-temi-caldi", "capo2"], ["Bruxelles e Strasburgo", "verifica.html#eu-caldi-bruxelles-e-strasburgo"], ["Armi e difesa", "verifica.html#eu-caldi-armi-e-difesa"], ["Energia e bollette", "verifica.html#eu-caldi-energia-e-bollette"], ["Migranti", "verifica.html#eu-caldi-migranti"], ["Tassi e BCE", "verifica.html#eu-caldi-tassi-e-bce"], ["Prezzi e carrello", "verifica.html#eu-caldi-prezzi-e-carrello"], ["Lavoro e salari", "verifica.html#eu-caldi-lavoro-e-salari"], ["Sanità", "verifica.html#eu-caldi-sanita"]]],
      ["Mondo", [["Per argomento", "verifica.html#mondo", "capo"], ["Società", "verifica.html#mo-arg-societa"], ["Economia e casa", "verifica.html#mo-arg-economia-e-casa"], ["Trasporti", "verifica.html#mo-arg-trasporti"], ["Ambiente", "verifica.html#mo-arg-ambiente"], ["Temi caldi", "verifica.html#mondo-temi-caldi", "capo"]].concat(MO_CALDI.map(function (n) { return [n, "verifica.html#mo-caldi-" + slug(n)]; }))]] }
  ];
  var ICONA_GRUPPO = { "Moneta": "moneta", "Economia": "crescita", "Società": "societa", "Vedi anche": "freccia", "La città": "citta", "Sicurezza": "sicurezza",
    "Mappa": "mappa", "Energia e ambiente": "foglia", "Persone": "societa", "Società": "societa", "Economia e casa": "moneta", "Trasporti": "bus", "Ambiente": "foglia", "Sindaco Bo. 2027": "voto", "Elezioni Gov. 2027": "palazzo", "Analisi": "grafico", "Calcolatrice": "calcolatrice", "In evidenza oggi": "orologio", "Bologna": "torri", "Italia e mondo": "mondo", "Italia ed Europa": "italiaeuropa", "Mondo": "mondo", "Chi decide cosa": "bilancia" };
  function testata() {
    var nav = MENU.map(function (v, i) {
      var attiva = v.pagine.indexOf(PAGINA) >= 0;
      var testa = '<a class="voce-link" href="' + v.url + '"' + (attiva ? ' aria-current="page"' : "") + (v.gruppi ? ' aria-haspopup="true" aria-expanded="false"' : "") + ">" +
        (v.bandiera ? bandierina(v.bandiera) : iconaMenu(v.icona)) + esc(v.nome) + (v.gruppi ? '<span class="freccia" aria-hidden="true">▾</span>' : "") + "</a>";
      var pann = v.gruppi ? '<div class="tendina"><div class="contenitore tendina-griglia">' + v.gruppi.map(function (g) {
        return '<div class="gruppo"><div class="gruppo-titolo">' + iconaMenu(ICONA_GRUPPO[g[0]]) + esc(g[0]) + "</div>" + g[1].map(function (x) { return '<a href="' + x[1] + '">' + esc(x[0]) + "</a>"; }).join("") + "</div>";
      }).join("") + '<div class="gruppo gruppo-principale"><a class="vai" href="' + v.url + '">Vai a ' + esc(v.nome) + " →</a></div></div></div>" : "";
      return '<div class="voce' + (v.gruppi ? " con-pannello" : "") + '">' + testa + pann + "</div>";
    }).join("");
    document.getElementById("testata").innerHTML =
      '<div class="contenitore testata-riga"><div><a class="titolo-sito" href="index.html"><span class="emblemi" aria-hidden="true">' + EMBLEMI.bologna + EMBLEMI.italia + EMBLEMI.europa + "</span><span><span class=\"titolo-parte\">Bologna, Italia e UE:</span> <span class=\"titolo-parte\">un po\' di dati</span></span></a>" +
      '<p class="sottotitolo"><span id="aggiornato"></span> <span id="prossimo"></span></p></div>' +
      '<button type="button" class="menu-apri" aria-expanded="false" aria-controls="menu-principale">☰ Menu</button>' +
      '<div class="livello" role="group" aria-label="Livello di lettura"><span class="livello-etichetta">Livello di lettura</span>' +
      '<div class="interruttore"><button type="button" id="btn-base" aria-pressed="true">Base</button><button type="button" id="btn-esperto" aria-pressed="false">Esperto</button></div></div></div>' +
      '<nav class="menu-mega" id="menu-principale" aria-label="Sezioni del sito"><div class="contenitore menu-riga">' + nav + "</div></nav>" +
      (PAGINA !== "home" ? htmlLineaMetro() : "");
    var navEl = document.getElementById("menu-principale");
    var voci = navEl.querySelectorAll(".voce.con-pannello");
    function chiudi(tranne) { voci.forEach(function (x) { if (x !== tranne) { x.classList.remove("aperta"); x.querySelector(".voce-link").setAttribute("aria-expanded", "false"); } }); }
    var touch = window.matchMedia && window.matchMedia("(hover: none), (max-width: 860px)").matches;
    voci.forEach(function (v) {
      var l = v.querySelector(".voce-link");
      // su telefono e tablet il primo tocco apre il pannello, il secondo va alla pagina
      l.addEventListener("click", function (e) {
        var stretto = touch || window.innerWidth <= 860;
        if (stretto && !v.classList.contains("aperta")) { e.preventDefault(); chiudi(v); v.classList.add("aperta"); l.setAttribute("aria-expanded", "true"); }
      });
      v.addEventListener("mouseenter", function () { if (window.innerWidth > 860) l.setAttribute("aria-expanded", "true"); });
      v.addEventListener("mouseleave", function () { if (window.innerWidth > 860) { l.setAttribute("aria-expanded", "false"); v.classList.remove("aperta"); } });
    });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") { chiudi(null); if (document.activeElement) document.activeElement.blur(); } });
    document.addEventListener("click", function (e) { if (!navEl.contains(e.target)) chiudi(null); });
    var bott = document.querySelector(".menu-apri");
    bott.addEventListener("click", function () { var a = navEl.classList.toggle("aperto"); bott.setAttribute("aria-expanded", String(a)); });
    // chi clicca una voce del pannello che porta alla stessa pagina: chiudi il pannello
    navEl.querySelectorAll(".tendina a").forEach(function (a) { a.addEventListener("click", function () { chiudi(null); navEl.classList.remove("aperto"); }); });
  }

  // «Argomenti collegati» tolto da tutte le pagine (consegna 65): ci si muove con la linea della metro in testata
  function collegati() {
    return "";
  }

  function grigliaIndicatori(lista) {
    return '<div class="griglia">' + lista.map(function (i) { return scheda(i); }).join("") + "</div>";
  }

  function perId() {
    var m = {};
    (DATI.indicatori || []).forEach(function (i) { m[i.id] = i; });
    return m;
  }

  // ---------------------------------------------------------- HOME
  // Prossimo controllo delle fonti: il programma parte ogni giorno alle 04:17 e alle 11:47 (ora UTC).
  // GitHub può partire con qualche minuto di ritardo: per questo è «previsto».
  var ORARI_UTC = [[4, 17], [11, 47]];
  function prossimoControllo(ora) {
    var c = [];
    for (var g = 0; g < 2; g++) ORARI_UTC.forEach(function (o) {
      var d = new Date(Date.UTC(ora.getUTCFullYear(), ora.getUTCMonth(), ora.getUTCDate() + g, o[0], o[1]));
      if (d > ora) c.push(d);
    });
    return c.sort(function (a, b) { return a - b; })[0];
  }
  function contoAllaRovescia(ultimo) {
    var el = document.getElementById("prossimo");
    if (!el) return;
    var due = function (n) { return (n < 10 ? "0" : "") + n; };
    var giro = function () {
      var ora = new Date(), p = prossimoControllo(ora), ms = p - ora;
      var precedente = new Date(p.getTime() - (p.getUTCHours() === 4 ? 16.5 : 7.5) * 3600 * 1000);
      if (ultimo < precedente && ora - precedente < 2 * 3600 * 1000) {
        el.textContent = "· Controllo in corso: i dati nuovi arrivano a breve.";
        return;
      }
      var h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, sec = Math.floor(ms / 1000) % 60;
      el.innerHTML = '· Prossimo controllo tra <b class="timer">' + h + " h " + due(m) + " min " + due(sec) + " s</b>" +
        ' <span class="previsto">(alle ' + p.toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" }) + ", circa)</span>";
    };
    giro();
    setInterval(giro, 1000);
  }

  function introSito() {
    return '<section class="intro-sito"><h1>Prima di tutto, i dati</h1><p class="intro-occhiello">Cosa trovi qui, e come leggerlo</p>' +
      "<p>Lo scopo di questo sito è offrire una raccolta di numeri, dati, confronti e analisi per prendere decisioni in autonomia: senza giudizi e senza l\'influenza di media o giornali schierati e faziosi. L\'obiettivo è farsi un giudizio e un\'idea propri, interpretando i dati e i «paroloni» spiegati in modo più semplice. Quindi… provaci anche tu, se ti va!</p>" +
      "<p>Il sito ha due livelli di lettura, <b>Base</b> ed <b>Esperto</b>. Tranquillo: anche la versione Esperto non ha niente di impossibile, aggiunge solo qualche informazione in più sul dato o un grafico.</p>" +
      "<p>I dati sono tutti presi da fonti pubbliche e autorevoli, come Istat, Eurostat, il Comune di Bologna e il Ministero dell\'Interno.</p>" +
      '<p class="intro-saluto">Beh… buona lettura!</p></section>';
  }

  // ---------------------------------------------------------- HOME: mappa della metro + tabellone delle partenze
  var LINEE = [
    ["M1", "Italia", "#00703C"], ["M2", "Bologna", "#C8102E"], ["M3", "Europa", "#2346A8"],
    ["M4", "Elezioni", "#534AB7"], ["M5", "Strumenti", "#6B6A64"], ["M6", "Stampa", "#0F7A5F"]
  ];
  var NOMI_LINEA = { Elezioni: "Elezioni 2027" };
  // percorsi: [larga (computer), stretta (telefono)]; il primo punto è la Home
  var PERCORSI = {
    larga: { box: "0 0 680 250", home: [340, 120], p: [
      [[340, 120], [420, 120], [460, 80], [540, 80]], [[340, 120], [260, 120], [220, 160], [140, 160]], [[340, 120], [340, 70], [300, 30], [220, 30]],
      [[340, 120], [340, 170], [380, 210], [460, 210]], [[340, 120], [400, 160], [470, 160]], [[340, 120], [280, 80], [200, 80]]] },
    stretta: { box: "0 0 360 330", home: [180, 40], p: [
      [[180, 40], [180, 70], [120, 110], [60, 110]], [[180, 40], [180, 70], [240, 110], [300, 110]], [[180, 40], [180, 150], [120, 190], [60, 190]],
      [[180, 40], [180, 150], [240, 190], [300, 190]], [[180, 40], [180, 230], [120, 270], [60, 270]], [[180, 40], [180, 230], [240, 270], [300, 270]]] }
  };
  // Tabellone della home: per Italia, Bologna ed Europa le macro fermate (Moneta, Economia, ...), per le altre linee le fermate
  function fermateHome(nome) {
    if (nome !== "Italia" && nome !== "Europa" && nome !== "Bologna" && nome !== "Stampa") return fermateLinea(nome);
    var v = MENU.filter(function (m) { return m.nome === nome; })[0] || {};
    return (v.gruppi || []).filter(function (g) { return g[0] !== "Vedi anche" && g[1].length; }).map(function (g) { return [g[0], g[1][0][1]]; });
  }
  function fermateLinea(nome) {
    var v = MENU.filter(function (m) { return m.nome === nome; })[0];
    if (!v) return [];
    if (!v.gruppi) return [];
    var out = [], visti = {};
    v.gruppi.forEach(function (g) { if (g[0] === "Vedi anche") return; g[1].forEach(function (x) { if (!visti[x[1]]) { visti[x[1]] = 1; out.push(x); } }); });
    return out.slice(0, 6);
  }
  function svgMetro(forma) {
    var F = PERCORSI[forma], hx = F.home[0], hy = F.home[1], s = "";
    if (forma === "stretta") s += '<line x1="' + hx + '" y1="' + hy + '" x2="' + hx + '" y2="230" class="tronco" stroke-width="7" stroke-linecap="round"/>' +
      [70, 150, 230].map(function (y) { return '<circle cx="' + hx + '" cy="' + y + '" r="6" class="capolinea tronco-fermata" stroke-width="3"/>'; }).join("");
    LINEE.forEach(function (l, i) {
      var p = F.p[i], f = p[p.length - 1], destra = f[0] > hx || (forma === "stretta" && f[0] > hx);
      var url = (MENU.filter(function (m) { return m.nome === l[1]; })[0] || {}).url || "#";
      var tratto = forma === "stretta" ? p.slice(1) : p;   // sul telefono le linee partono dal tronco comune
      s += '<a href="' + url + '" class="linea" data-i="' + i + '" aria-label="Linea ' + l[0] + ": " + esc(NOMI_LINEA[l[1]] || l[1]) + '"><polyline fill="none" stroke="' + l[2] + '" stroke-width="7" stroke-linecap="round" stroke-linejoin="round" points="' + tratto.map(function (q) { return q.join(","); }).join(" ") + '"/>';
      (forma === "stretta" ? p.slice(2, -1) : p.slice(1, -1)).forEach(function (q) { s += '<line x1="' + q[0] + '" y1="' + (q[1] - 5) + '" x2="' + q[0] + '" y2="' + (q[1] + 5) + '" stroke="' + l[2] + '" stroke-width="3"/>'; });
      var bx = destra ? f[0] + 14 : f[0] - 44, tx = destra ? f[0] + 50 : f[0] - 50;
      if (forma === "stretta") { bx = f[0] - 15; tx = f[0]; }
      s += '<circle cx="' + f[0] + '" cy="' + f[1] + '" r="9" class="capolinea" stroke="' + l[2] + '" stroke-width="4"/>' +
        '<rect x="' + bx + '" y="' + (forma === "stretta" ? f[1] - 34 : f[1] - 10) + '" width="30" height="20" rx="4" fill="' + l[2] + '"/>' +
        '<text x="' + (bx + 15) + '" y="' + (forma === "stretta" ? f[1] - 20 : f[1] + 4) + '" text-anchor="middle" class="sigla">' + l[0] + "</text>" +
        '<text x="' + tx + '" y="' + (forma === "stretta" ? f[1] + 28 : f[1] + 5) + '" text-anchor="' + (forma === "stretta" ? "middle" : destra ? "start" : "end") + '" class="capo" fill="' + l[2] + '">' + esc(NOMI_LINEA[l[1]] || l[1]) + "</text></a>";
    });
    s += '<circle cx="' + hx + '" cy="' + hy + '" r="15" class="nodo-home"/><text x="' + hx + '" y="' + (forma === "stretta" ? hy - 22 : hy + 31) + '" text-anchor="middle" class="nome-home">Home</text>';
    return '<svg class="metro-' + forma + '" viewBox="' + F.box + '" role="img" aria-label="Mappa delle sezioni del sito come una metropolitana">' + s + "</svg>";
  }
  // ---------------------------------------------------------- MAPPA "STAZIONE CENTRALE" (home)
  function lineaDi(nome) { return LINEE.filter(function (l) { return l[1] === nome; })[0]; }
  function reteHome(soloCapi) {
    return LINEE.map(function (l, i) {
      var v = MENU.filter(function (m) { return m.nome === l[1]; })[0] || {};
      var gr = (v.gruppi || []).filter(function (g) { return g[0] !== "Vedi anche"; }).map(function (g) {
        // gruppi con capi (Stampa · Bologna): sulla mappa solo i capi, non tutti gli argomenti
        return soloCapi && g[1].some(function (f) { return f[2] === "capo"; }) ? [g[0], g[1].filter(function (f) { return f[2] === "capo"; })] : g;
      });
      if (!gr.length) gr = [["Notizie", fermateLinea(l[1])]];
      return { i: i, s: l[0], n: NOMI_LINEA[l[1]] || l[1], c: l[2], u: v.url, g: gr };
    });
  }
  function aCapo(t, n) { var w = t.split(" "), r = [], c = ""; w.forEach(function (x) { if (c && (c + " " + x).length > n) { r.push(c); c = x; } else c = c ? c + " " + x : x; }); if (c) r.push(c); return r; }
  function svgHub() {
    var R = reteHome(true), CW = 130, LG = 34, PY = 372, PH = 34, s = "";
    // larghezza della tela: almeno 1440, di più se le linee di una riga non ci stanno (niente braccia tagliate ai lati)
    var largo = function (ids) { var col = 0; ids.forEach(function (i) { col += R[i].g.length; }); return col * CW + (ids.length - 1) * LG + 120; };
    var W = Math.max(1440, largo([0, 1, 3]), largo([2, 4, 5]));
    function meta(ids, su) {
      var col = 0; ids.forEach(function (i) { col += R[i].g.length; });
      var x = (W - (col * CW + (ids.length - 1) * LG)) / 2 + CW / 2 - 50;
      ids.forEach(function (i, n) {
        var l = R[i], d = "--d:" + (n * 0.2 + (su ? 0 : 0.1)).toFixed(2) + "s", xs = [], g = "";
        l.g.forEach(function () { xs.push(x); x += CW; }); x += LG;
        var tx = (xs[0] + xs[xs.length - 1]) / 2, sg = su ? -1 : 1, y0 = PY + sg * PH / 2, yF = PY + sg * (PH / 2 + 78);
        g += '<path class="bin" style="' + d + '" stroke="' + l.c + '" d="M' + tx + " " + y0 + " V" + yF + '"/>';
        l.g.forEach(function (gr, j) {
          var x0 = xs[j], yE = yF + sg * (44 + (gr[1].length - 1) * 48), r = Math.min(14, Math.abs(x0 - tx) / 2);
          var h = x0 === tx ? "" : " H" + (x0 + (x0 > tx ? -r : r)) + " Q" + x0 + " " + yF + " " + x0 + " " + (yF + sg * r);
          g += '<path class="bin" style="' + d + '" stroke="' + l.c + '" d="M' + tx + " " + yF + h + " V" + yE + '"/>';
          g += '<text class="hub-gr alone" style="--d:' + (n * 0.2 + 0.5).toFixed(2) + 's" x="' + (x0 + 12) + '" y="' + (yF + sg * 16 + (su ? 0 : 4)) + '">' + esc(gr[0]) + "</text>";
          gr[1].forEach(function (f, q) {
            var y = yF + sg * (44 + q * 48), rr = aCapo(f[0], 15), et = "";
            rr.forEach(function (t, m) { et += '<text class="hub-et alone" x="' + (x0 + 14) + '" y="' + (y + 5 + (m - (rr.length - 1) / 2) * 16) + '">' + esc(t) + "</text>"; });
            g += '<a class="hub-fe" style="--d:' + (n * 0.2 + 0.6 + q * 0.08).toFixed(2) + 's" href="' + f[1] + '"><circle cx="' + x0 + '" cy="' + y + '" r="7" stroke="' + l.c + '"/>' + et + "</a>";
          });
        });
        var cx = tx + 14, cy = PY + sg * (PH / 2 + 44) + 6, w = 36;
        g += '<a class="hub-capo" style="' + d + '" href="' + l.u + '"><rect x="' + cx + '" y="' + (cy - 16) + '" width="' + w + '" height="22" rx="5" fill="' + l.c + '"/><text class="hub-sg" x="' + (cx + w / 2) + '" y="' + (cy - 1) + '" text-anchor="middle">' + l.s + '</text><text class="hub-nm alone" x="' + (cx + w + 8) + '" y="' + (cy + 1) + '" fill="' + l.c + '">' + esc(l.n) + "</text></a>";
        s += '<g class="linea" data-i="' + l.i + '">' + g + "</g>";
      });
    }
    meta([0, 1, 3], true); meta([2, 4, 5], false);
    s += '<rect x="30" y="' + (PY - PH / 2) + '" width="' + (W - 60) + '" height="' + PH + '" rx="17" fill="#1d1d1b"/><text x="' + W / 2 + '" y="' + (PY + 5) + '" text-anchor="middle" fill="#FBF7EE" font-weight="700" font-size="14" letter-spacing="7">HOME - ARCHIVIO DATI</text>';
    return '<svg class="metro-hub" viewBox="0 14 ' + W + ' 676" role="img" aria-label="Mappa del sito: ogni linea è una sezione, ogni fermata un argomento">' + s + "</svg>";
  }
  function disegnaHub(svg) {
    if (!svg || !window.IntersectionObserver || (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches)) return;
    svg.querySelectorAll(".bin").forEach(function (p) { p.style.setProperty("--l", Math.ceil(p.getTotalLength())); });
    svg.classList.add("pronta");
    var io = new IntersectionObserver(function (e) { if (e[0].isIntersecting) { io.disconnect(); svg.classList.add("disegna"); } }, { threshold: 0.2 });
    io.observe(svg);
  }

  // ---------------------------------------------------------- LINEA DELLA METRO (pagine interne, computer)
  // Al posto della barra: la stazione «Archivio dati», la linea della sezione con le macro fermate (icone).
  // Passando col mouse sulle icone (o toccando la linea) la pagina si scurisce e dalle icone scendono i rami con le fermate.
  function lineaPagina() {
    var r = reteHome();
    for (var i = 0; i < r.length; i++) { var v = MENU.filter(function (m) { return m.nome === LINEE[i][1]; })[0]; if (v && v.pagine.indexOf(PAGINA) >= 0) return r[i]; }
    return null;
  }
  function macroFermate(l) {
    var g = l.g.map(function (x) { return [x[0], x[1].slice()]; });
    return g;
  }
  // tendina di un ramo: se ci sono fermate «capo» (Stampa · Bologna) restano in verticale sul ramo;
  // le loro fermate scendono sotto il capo solo passandoci sopra (o col tasto Tab)
  function fermateRamo(lista, fe) {
    if (!lista.some(function (f) { return f[2] === "capo"; })) return '<div class="ff">' + lista.map(fe).join("") + "</div>";
    // capi in verticale; sotto un capo le sue fermate, che a loro volta possono avere capi di secondo livello («capo2»)
    var livello = function (L, chiave, sotto) {
      if (!L.some(function (f) { return f[2] === chiave; })) return L.map(fe).join("");
      var gr = [];
      L.forEach(function (f) { if (f[2] === chiave || !gr.length) gr.push([f, []]); else gr[gr.length - 1][1].push(f); });
      return gr.map(function (g) { return '<div class="ff-gr' + (g[1].length ? " ha-sub" : "") + '">' + fe(g[0]) + (g[1].length ? '<div class="ff-sub">' + (sotto ? livello(g[1], sotto, null) : g[1].map(fe).join("")) + "</div>" : "") + "</div>"; }).join("");
    };
    return '<div class="ff gruppi">' + livello(lista, "capo", "capo2") + "</div>";
  }
  function htmlLineaMetro() {
    var l = lineaPagina(); if (!l) return "";
    var g = macroFermate(l), ic = function (n) { return iconaMenu(ICONA_GRUPPO[n] || (n === "Notizie" ? "radar" : "freccia")); };
    // nomi in due parti («Redditi e bollette»): si va a capo dopo la «e», così i rami vicini non si accavallano
    var nomeRamo = function (t) { return esc(t).replace(" e ", " e <br>"); };
    var fe = function (f) { return f[1] ? '<a class="mc-fe' + (f[2] === "capo" || f[2] === "capo2" ? " mc-capo" : "") + '" href="' + f[1] + '"><span>' + nomeRamo(f[0]) + "</span></a>" : '<span class="mc-fe presto' + (f[2] === "capo" || f[2] === "capo2" ? " mc-capo" : "") + '"><span>' + nomeRamo(f[0]) + "</span><em>in arrivo</em></span>"; };
    var cambia = '<div class="ln-cambia"><button type="button" aria-expanded="false">⇄ Cambia linea</button><div class="ln-elenco"><div class="ln-tit">Scegli un\'altra linea</div>' +
      reteHome().map(function (m) { return '<a href="' + m.u + '"><b style="background:' + m.c + '">' + m.s + "</b>" + esc(m.n) + (m.s === l.s ? "<i>sei qui</i>" : "") + "</a>"; }).join("") + "</div></div>";
    // M4 Elezioni: linea a due binari (Sindaco sopra, Gov. sotto) disegnata da avviaLineaM4
    if (l.s === "M4") return '<div class="linea-metro m4" id="linea-metro" style="--c:' + l.c + '"><div class="contenitore ln">' +
      '<a class="ln-stazione" href="index.html">ARCHIVIO DATI</a><div class="m4-bin"></div>' + cambia + '</div></div><div class="m4-velo"></div><div class="m4-tendina"><span class="m4-gamba"></span><span class="m4-oriz"></span><div class="m4-ff"></div></div>';
    return '<div class="linea-metro" id="linea-metro" style="--c:' + l.c + '"><div class="contenitore ln">' +
      '<a class="ln-stazione" href="index.html">ARCHIVIO DATI</a>' +
      '<div class="ln-binario"><a class="ln-nome" href="' + l.u + '"><b>' + l.s + "</b><span>" + esc(l.n) + "</span></a>" +
      g.map(function (x, i) { return '<button type="button" class="mc-st" data-g="' + i + '" aria-expanded="false"><span>' + esc(x[0]).replace(" e ", " e<br>") + "</span><i>" + ic(x[0]) + '</i><b class="freccia" aria-hidden="true">▼</b></button>'; }).join("") +
      '<span class="mc-treno" aria-hidden="true"></span><span class="mc-aiuto">passa o tocca ▾</span></div>' + cambia +
      '<div class="mc-rami">' + g.map(function (x, i) { return '<div class="mc-ramo" data-g="' + i + '"><span class="gamba"></span>' + fermateRamo(x[1], fe) + "</div>"; }).join("") + "</div>" +
      '</div></div><div class="mc-velo"></div><button type="button" class="mc-chiudi">Chiudi ▲</button>';
  }
  function avviaLineaMetro() {
    var box = document.getElementById("linea-metro"); if (!box) return;
    if (box.classList.contains("m4")) { cambiaLinea(box, avviaLineaM4(box)); return; }
    var bin = box.querySelector(".ln-binario"), nome = box.querySelector(".ln-nome"), st = box.querySelectorAll(".mc-st"), r = box.querySelector(".mc-rami"),
      rami = r.querySelectorAll(".mc-ramo"), tr = box.querySelector(".mc-treno"), v = document.querySelector(".mc-velo"), ch = document.querySelector(".mc-chiudi");
    document.body.appendChild(v); document.body.appendChild(ch);   // fuori dalla testata, così coprono davvero la pagina
    var file = location.pathname.split("/").pop() || "index.html";
    // dove sono: sottofermata (dalla scheda scelta o dall'indirizzo) e quindi la sua macro fermata
    var tutte = box.querySelectorAll(".mc-fe[href]"), sel = document.querySelector('.schede-argomento a[aria-selected="true"]'), qui = null;
    // arrivo dalla linea (es. «Italia» dalla home, senza un argomento): il treno aspetta sotto il nome della linea
    var partenza = !location.hash && !window.ANTEPRIMA_HASH;
    var cerca = [file + (sel ? sel.getAttribute("href") : location.hash), file + location.hash, file];
    for (var k = 0; k < cerca.length && !qui && !partenza; k++) for (var j = 0; j < tutte.length; j++) if (tutte[j].getAttribute("href") === cerca[k]) { qui = tutte[j]; break; }
    if (!qui && !partenza) for (j = 0; j < tutte.length; j++) if (tutte[j].getAttribute("href").split("#")[0] === file) { qui = tutte[j]; break; }
    var gq = qui ? +qui.closest(".mc-ramo").getAttribute("data-g") : -1;
    if (qui) qui.classList.add("qui");
    if (gq >= 0) st[gq].classList.add("qui");
    var disponi = function () {
      var W = bin.clientWidth, n = st.length; if (!W) return;
      var x0 = nome.offsetLeft + nome.offsetWidth + (W < 620 ? 45 : 90), x1 = W - (W < 620 ? 30 : 60);
      var off = bin.getBoundingClientRect().left - box.querySelector(".contenitore").getBoundingClientRect().left;
      st.forEach(function (b, i) {
        var x = n === 1 ? x0 + 40 : x0 + (x1 - x0) * i / (n - 1);
        b.style.left = x + "px"; rami[i].style.left = (off + x - 8) + "px";
        // la gamba della tendina scende esattamente dal centro del cerchio della fermata
        var ci = b, gb = rami[i].querySelector(".gamba");
        if (ci && gb) { var c1 = ci.getBoundingClientRect(), c2 = gb.getBoundingClientRect(); if (c1.width && c2.width) rami[i].style.left = (off + x - 8 + (c1.left + c1.width / 2) - (c2.left + c2.width / 2)) + "px"; }
      });
      // ogni ramo non può essere più largo dello spazio fino al ramo dopo: i nomi lunghi vanno a capo invece di accavallarsi
      var xs = [].map.call(st, function (b) { return parseFloat(b.style.left); });
      rami.forEach(function (m, i) {
        var spazio = i < n - 1 ? xs[i + 1] - xs[i] - 14 : W - xs[i] + 150;
        var ffx = m.querySelector(".ff"); ffx.style.maxWidth = ffx.classList.contains("gruppi") ? "none" : Math.max(70, spazio) + "px";
        m.classList.toggle("stretto", spazio < 125);
      });
      if (gq >= 0 && !tr.classList.contains("corre")) { tr.style.left = x0 + (n === 1 ? 40 : (x1 - x0) * gq / (n - 1)) + "px"; tr.classList.add("dentro"); st[gq].classList.add("con-treno"); }
      if (partenza && !tr.classList.contains("corre")) { tr.style.left = (nome.offsetLeft + nome.offsetWidth / 2) + "px"; tr.classList.add("al-nome"); }
      tr.style.display = gq >= 0 || partenza ? "" : "none";
    };
    disponi();
    window.addEventListener("resize", disponi);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(disponi);
    // la testata compatta (dopo lo scroll) cambia la larghezza delle fermate: si ricentrano le gambe delle tendine
    if (window.MutationObserver) new MutationObserver(function () { requestAnimationFrame(disponi); }).observe(document.body, { attributes: true, attributeFilter: ["class"] });
    rami.forEach(function (m) {
      var t = null;
      [].forEach.call(m.querySelectorAll(".ff-gr"), function (g) {
        var c = g.firstElementChild, apriGr = function () { [].forEach.call(g.parentNode.children, function (x) { if (x !== g) { x.classList.remove("aperto"); [].forEach.call(x.querySelectorAll(".ff-gr.aperto"), function (y) { y.classList.remove("aperto"); }); } }); g.classList.add("aperto"); };
        if (!c || !g.classList.contains("ha-sub")) return;
        c.addEventListener("mouseenter", function () { clearTimeout(t); t = setTimeout(apriGr, 120); });
        c.addEventListener("mouseleave", function () { clearTimeout(t); });
        c.addEventListener("focus", apriGr);
      });
    });
    var fisso = false, timer = null;
    var misura = function () { rami.forEach(function (m) { var ff = [].filter.call(m.querySelectorAll(".mc-fe"), function (a) { return !a.closest(".ff-sub"); }), u = m.querySelector(".ff.gruppi") ? ff[0] : ff[ff.length - 1]; m.style.setProperty("--h", (u.offsetTop + u.offsetHeight / 2) + "px"); }); };
    var punta = function (i) { r.classList.toggle("punta", i != null); rami.forEach(function (m, j) { m.classList.toggle("su", j === i); }); st.forEach(function (b, j) { b.setAttribute("aria-expanded", String(r.classList.contains("aperti"))); }); };
    var apri = function () {
      clearTimeout(timer); if (r.classList.contains("aperti")) return;
      misura(); r.classList.add("aperti"); v.style.top = box.getBoundingClientRect().bottom + "px"; v.classList.add("aperto"); ch.classList.add("on"); punta(null);
    };
    var chiudi = function () { clearTimeout(timer); fisso = false; r.classList.remove("aperti"); punta(null); v.classList.remove("aperto"); ch.classList.remove("on"); };
    st.forEach(function (b, i) {
      b.addEventListener("mouseenter", function () { apri(); punta(i); });
      b.addEventListener("focus", function () { apri(); punta(i); });
    });
    rami.forEach(function (m, i) { m.addEventListener("mouseenter", function () { clearTimeout(timer); punta(i); }); });
    box.addEventListener("mouseleave", function () { if (!fisso) timer = setTimeout(chiudi, 350); });
    box.addEventListener("mouseenter", function () { clearTimeout(timer); });
    bin.addEventListener("click", function (e) { if (e.target.closest(".ln-nome")) return; if (r.classList.contains("aperti") && fisso) chiudi(); else { apri(); fisso = true; } });
    v.addEventListener("click", chiudi); ch.addEventListener("click", chiudi);
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") chiudi(); });
    window.addEventListener("scroll", function () { if (r.classList.contains("aperti")) v.style.top = box.getBoundingClientRect().bottom + "px"; }, { passive: true });
    tutte.forEach(function (a) { a.addEventListener("click", function (e) {
      chiudi();
      var href = a.getAttribute("href");
      if (href.split("#")[0] !== file || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      if (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      e.preventDefault(); e.stopPropagation();
      corsa(+a.closest(".mc-ramo").getAttribute("data-g"), href);
    }); });
    // il trenino corre fino alla macro fermata scelta (stessa linea), poi si apre l'argomento
    function corsa(gi, href) {
      var x = function (i) { return parseFloat(st[i].style.left); }, rapido = giaViaggiato(), dur, attesa = rapido ? 90 : 160;
      if (gi === gq) { tr.classList.add("scossa"); return saltabile(href, rapido ? 220 : 360); }
      var da = gq >= 0 ? gq : -0.6;
      dur = Math.min(560, 220 + Math.abs(gi - da) * 85) * (rapido ? 0.6 : 1);
      if (gq >= 0) st[gq].classList.remove("con-treno", "qui");
      tr.classList.remove("al-nome"); tr.classList.add("dentro", "corre"); tr.classList.toggle("indietro", gi < gq);
      tr.style.transitionDuration = Math.round(dur) + "ms"; tr.getBoundingClientRect();
      tr.style.left = x(gi) + "px";
      setTimeout(function () { tr.classList.remove("corre"); st[gi].classList.add("con-treno"); }, dur);
      saltabile(href, dur + attesa);
    }
    cambiaLinea(box, chiudi);
  }
  // pulsante «Cambia linea»: chiudi = funzione che chiude i rami aperti della linea
  function cambiaLinea(box, chiudi) {
    var c = box.querySelector(".ln-cambia"), cb = c.querySelector("button");
    cb.addEventListener("click", function (e) { e.stopPropagation(); if (chiudi) chiudi(); var ap = c.classList.toggle("aperto"); cb.setAttribute("aria-expanded", String(ap)); });
    document.addEventListener("click", function (e) { if (!c.contains(e.target)) { c.classList.remove("aperto"); cb.setAttribute("aria-expanded", "false"); } });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") c.classList.remove("aperto"); });
    c.querySelectorAll(".ln-elenco a").forEach(function (a) { a.addEventListener("click", function () { c.classList.remove("aperto"); }); });
  }

  // ---------------------------------------------------------- LINEA M4 (Elezioni): due binari dall'interscambio
  // La linea parte da ARCHIVIO DATI, arriva all'interscambio nero e si divide: Sindaco Bo. 2027 sopra, Elezioni Gov. 2027 sotto.
  // Le fermate piccole non hanno il nome: passandoci sopra scende la tendina orizzontale con i nomi, ogni fermata sotto la sua.
  // Le sezioni non ancora pronte sono «in costruzione» (cerchio tratteggiato a righe gialle, nastro da cantiere).
  function avviaLineaM4(box) {
    var E = (DATI && DATI.manuale && DATI.manuale.elezioni_2027) || {};
    var R = [
      { k: "S", nome: "Sindaco Bo. 2027", url: "elezioni.html#candidati", icona: "voto", f: [["Candidati", "elezioni.html#candidati"], ["Partiti e liste", "elezioni.html#partiti"], ["Voto 2021", "elezioni.html#dati-2021"],
        ["Programmi", "elezioni.html#programmi", !(E.programmi || []).length], ["Confronto dei programmi", "elezioni.html#confronto", !(E.proposte || []).length]] },
      { k: "G", nome: "Elezioni Gov. 2027", url: "governo.html", icona: "palazzo", f: [["Candidati premier", "governo.html#candidati-premier", true], ["Coalizioni e partiti", "governo.html#coalizioni", true],
        ["Voto 2022", "governo.html#voto-2022"], ["Programmi", "governo.html#programmi", !(((DATI && DATI.manuale && DATI.manuale.politiche_2027) || {}).programmi || []).length], ["Confronto dei programmi", "governo.html#confronto", true]] }];
    var bin = box.querySelector(".m4-bin"), velo = document.querySelector(".m4-velo"), tend = document.querySelector(".m4-tendina"), ff = tend.querySelector(".m4-ff");
    document.body.appendChild(velo); document.body.appendChild(tend);
    tend.style.setProperty("--c", box.style.getPropertyValue("--c"));   // fuori dalla testata il colore della linea va ripassato
    var riduci = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    var file = location.pathname.split("/").pop() || "index.html", G = {}, pos = null, aperta = null, timer = null, tr;
    // dove sono: fermata piccola dall'indirizzo, altrimenti la fermata grande della pagina
    R.forEach(function (r, ri) { if (r.url === file) pos = [ri, -1]; r.f.forEach(function (f, i) { if (f[1] && f[1] === file + location.hash) pos = [ri, i]; }); });
    if (!pos) pos = [-1, -1];
    function geo() {
      var W = bin.clientWidth, stretta = W < 560;
      G = { W: W, xi: stretta ? 165 : 215, d: stretta ? 40 : 60, H: bin.clientHeight };
      G.x0 = G.xi + 38; G.ym = G.H / 2; G.y = [G.ym - 17, G.ym + 17];
      // le fermate piccole si distribuiscono su tutta la linea, fino a 40 px dalla fine
      G.P = Math.max(stretta ? 34 : 46, (W - 40 - G.x0 - G.d) / 4);
    }
    function xy(ri, i) { if (ri < 0) return [110, G.ym]; return [i < 0 ? G.x0 : G.x0 + G.d + i * G.P, G.y[ri]]; }
    function at(e, p) { e.style.left = p[0] + "px"; e.style.top = p[1] + "px"; return e; }
    function el(cls, html, tag) { var e = document.createElement(tag || "div"); e.className = cls; if (html) e.innerHTML = html; bin.appendChild(e); return e; }
    function disegna() {
      geo(); if (!G.W) return; bin.innerHTML = "";
      at(el("m4-rot"), [-14, G.ym - 3]).style.width = (G.xi + 14) + "px";
      R.forEach(function (r, ri) {
        at(el("m4-rot"), [G.xi, G.y[ri] - 3]).style.width = (G.W - G.xi + 16) + "px";
        var fila = at(el("m4-fila"), [G.x0 + 22, G.y[ri]]); fila.style.width = (G.d + 4 * G.P) + "px";
        fila.addEventListener("mouseenter", function () { apri(ri, -1); });
        var b = at(el("m4-big " + (ri ? "giu" : "su"), iconaMenu(r.icona) + '<span class="m4-lb">' + esc(r.nome) + "</span>", "a"), xy(ri, -1));
        b.href = r.url; b.setAttribute("data-r", ri);
        b.addEventListener("mouseenter", function () { apri(ri, -1); });
        b.addEventListener("click", function (e) { corsa(e, ri, -1, r.url); });
        r.f.forEach(function (f, i) {
          var s = at(el("m4-sm" + (f[2] ? " presto" : ""), "", "a"), xy(ri, i));
          s.setAttribute("data-r", ri); s.setAttribute("data-i", i); s.setAttribute("aria-label", f[0] + (f[2] ? " (in costruzione)" : ""));
          s.href = f[1];
          s.addEventListener("mouseenter", function () { apri(ri, i); });
          s.addEventListener("click", function (e) { corsa(e, ri, i, f[1]); });
        });
      });
      at(el("m4-scambio"), [G.xi, G.y[0] - 10]).style.height = (G.y[1] - G.y[0] + 20) + "px";
      var nm = at(el("m4-nome", "<b>M4</b><span>Elezioni 2027</span>", "a"), [14, G.ym - 40]); nm.href = "elezioni.html";
      at(el("m4-aiuto"), [14, G.ym + 10]).textContent = "passa o tocca ▾";
      tr = el("m4-treno"); at(tr, xy(pos[0], pos[1])); evidenzia();
    }
    function evidenzia() {
      bin.querySelectorAll(".m4-big").forEach(function (b) { var r = +b.getAttribute("data-r"); b.classList.toggle("qui", r === pos[0]); b.classList.toggle("ramo", r === pos[0] && pos[1] >= 0); });
      bin.querySelectorAll(".m4-sm").forEach(function (b) { b.classList.toggle("qui", +b.getAttribute("data-r") === pos[0] && +b.getAttribute("data-i") === pos[1]); });
    }
    function apri(ri, i) {
      clearTimeout(timer);
      if (aperta !== ri) {
        aperta = ri; var r = R[ri];
        ff.innerHTML = '<div class="m4-tit">' + esc(r.nome.toUpperCase()) + "</div>" + r.f.map(function (f, j) {
          var t = "<i></i><span>" + esc(f[0]) + (f[2] ? "<em>IN COSTRUZIONE</em>" : "") + "</span>";
          return '<a href="' + f[1] + '" data-i="' + j + '"' + (f[2] ? ' class="presto"' : "") + ">" + t + "</a>";
        }).join("");
        ff.style.setProperty("--p", G.P + "px"); ff.classList.toggle("dritte", G.P >= 100);   // con spazio i nomi stanno dritti
        [].forEach.call(ff.children, function (a) {
          if (!a.hasAttribute("data-i")) return; var j = +a.getAttribute("data-i");
          a.addEventListener("mouseenter", function () { punta(ri, j); });
          if (a.tagName === "A") a.addEventListener("click", function (e) { corsa(e, ri, j, a.getAttribute("href")); });
        });
        var bb = bin.getBoundingClientRect(), fondo = box.getBoundingClientRect().bottom;
        velo.style.top = fondo + "px"; tend.style.top = fondo + "px"; tend.style.left = (bb.left + xy(ri, 0)[0] - 7) + "px";
        var g = tend.querySelector(".m4-gamba"), o = tend.querySelector(".m4-oriz");
        g.style.height = "0"; o.style.width = "0"; velo.classList.add("aperto"); tend.classList.add("aperta");
        requestAnimationFrame(function () { requestAnimationFrame(function () { g.style.height = "34px"; o.style.width = (4 * G.P + 2) + "px"; }); });
      }
      punta(ri, i);
    }
    function punta(ri, i) {
      bin.querySelectorAll(".m4-sm").forEach(function (b) { b.classList.toggle("punta", +b.getAttribute("data-r") === ri && +b.getAttribute("data-i") === i); });
      [].forEach.call(ff.querySelectorAll("[data-i]"), function (a) { a.classList.toggle("punta", +a.getAttribute("data-i") === i); });
    }
    function chiudi() { clearTimeout(timer); aperta = null; velo.classList.remove("aperto"); tend.classList.remove("aperta"); tend.querySelector(".m4-oriz").style.width = "0"; punta(-1, -1); }
    var piuTardi = function () { clearTimeout(timer); timer = setTimeout(chiudi, 300); };
    box.addEventListener("mouseleave", piuTardi); box.addEventListener("mouseenter", function () { clearTimeout(timer); });
    tend.addEventListener("mouseenter", function () { clearTimeout(timer); }); tend.addEventListener("mouseleave", piuTardi);
    velo.addEventListener("click", chiudi);
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") chiudi(); });
    window.addEventListener("scroll", function () { if (aperta !== null) chiudi(); }, { passive: true });
    // il trenino passa dall'interscambio se cambia binario, poi si apre la pagina o la sezione
    function strada(a, b) {
      var A = xy(a[0], a[1]), B = xy(b[0], b[1]); if (a[0] === b[0]) return [A, B];
      var p = [A]; if (a[0] >= 0) p.push([G.xi, A[1]]); p.push([G.xi, G.ym]); p.push([G.xi, B[1]]); p.push(B); return p;
    }
    function corsa(e, ri, i, href) {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault(); e.stopPropagation(); chiudi();
      var pts = strada(pos, [ri, i]); pos = [ri, i]; evidenzia();
      if (riduci) { at(tr, pts[pts.length - 1]); return vai(href); }
      var L = [0], k; for (k = 1; k < pts.length; k++) L.push(L[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
      var tot = L[L.length - 1], dur = Math.min(1300, 250 + tot * 1.2) * (giaViaggiato() ? 0.6 : 1), t0 = null;
      if (!tot) { tr.classList.add("scossa"); setTimeout(function () { tr.classList.remove("scossa"); }, 320); return saltabile(href, 300); }
      var passo = function (t) {
        if (t0 === null) t0 = t;
        var u = Math.min(1, (t - t0) / dur), q = u < .5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2, d = q * tot, j = 1;
        while (j < L.length - 1 && L[j] < d) j++;
        var a = pts[j - 1], b = pts[j], f = (d - L[j - 1]) / ((L[j] - L[j - 1]) || 1);
        at(tr, [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
        tr.style.transform = Math.abs(b[0] - a[0]) < 1 && u < 1 ? "rotate(90deg)" : (b[0] < a[0] ? "scaleX(-1)" : "");
        if (u < 1) requestAnimationFrame(passo);
      };
      requestAnimationFrame(passo);
      saltabile(href, dur + 120);
    }
    disegna();
    // ridisegna quando cambia la misura (finestra o testata che si assottiglia scorrendo)
    var ultima = "";
    var ro = new ResizeObserver(function () { var m = bin.clientWidth + "x" + bin.clientHeight; if (m !== ultima) { ultima = m; chiudi(); disegna(); } });
    ro.observe(bin);
    return chiudi;
  }

  // ---------------------------------------------------------- BIGLIETTO (obliteratrice)
  function destinazione(href, testo) {
    var file = href.split("#")[0] || "index.html", base = file.replace(/\.html$/, ""), nome = null, linea = null;
    MENU.forEach(function (v) {
      var tocca = v.url === file || (v.pagine || []).indexOf(base) >= 0;
      if (tocca && !linea) linea = lineaDi(v.nome);
      (v.gruppi || []).forEach(function (g) { if (g[0] === "Vedi anche") return; g[1].forEach(function (x) { if (x[1] === href && !nome) { nome = x[0]; linea = lineaDi(v.nome) || linea; } }); });
    });
    if (!linea) linea = ["", "Home", "#1d1d1b"];
    if (!nome) { var m = MENU.filter(function (v) { return v.url === href; })[0]; nome = m ? m.nome : (testo || "").trim() || linea[1]; }
    if (nome === "Elezioni") nome = "Elezioni 2027";
    return { nome: nome, sigla: linea[0], colore: linea[2], linea: NOMI_LINEA[linea[1]] || linea[1] };
  }
  function vai(u) { if (window.ANTEPRIMA_VAI) return window.ANTEPRIMA_VAI(u); location.href = u; }
  function adessoBreve() { var d = new Date(), z = function (n) { return (n < 10 ? "0" : "") + n; }; return z(d.getDate()) + "." + z(d.getMonth() + 1) + "." + String(d.getFullYear()).slice(2) + " " + z(d.getHours()) + ":" + z(d.getMinutes()); }
  function obliteratrice(href, testo, mini) {
    var d = destinazione(href, testo), v = document.getElementById("viaggio");
    var da = (MENU.filter(function (m) { return (m.pagine || []).indexOf(PAGINA) >= 0; })[0] || { nome: "Home" }).nome;
    if (!v) { v = document.createElement("div"); v.id = "viaggio"; v.setAttribute("aria-live", "polite"); document.body.appendChild(v); }
    var badge = d.sigla ? '<b style="background:' + d.colore + '">' + d.sigla + "</b>" : "";
    var bigl = '<div class="vg-bigl"><div class="vg-fascia" style="background:' + d.colore + '"></div><div class="vg-corpo">' +
      '<div class="vg-testa">BIGLIETTO · CORSA SINGOLA</div>' +
      '<div class="vg-linea">' + badge + '<span style="color:' + d.colore + '">' + esc(d.linea) + "</span></div>" +
      '<div class="vg-a"><i>da ' + esc(da) + ' a</i><strong>' + esc(d.nome) + "</strong></div>" +
      '<div class="vg-ora">' + adessoBreve() + (d.sigla ? " · " + d.sigla : "") + " · CONVALIDATO</div></div></div>";
    v.className = mini ? "mini" : "grande";
    v.innerHTML = '<div class="vg-palco"><div class="vg-scala"><div class="vg-macc"><div class="vg-schermo">' + (mini ? "" : "STAMPA IN CORSO…") + '</div><span class="vg-spia"></span><span class="vg-fessura"></span></div><div class="vg-uscita">' + bigl + "</div></div></div>";
    v.getBoundingClientRect(); v.classList.add("on");
    if (mini) {
      // l'obliteratrice piccola si mette nello spazio libero sotto la testata, allineata al bordo destro del contenuto
      var hd = document.querySelector(".testata"), ref = document.querySelector(".titolo-pagina") || document.querySelector("main"), palco = v.querySelector(".vg-palco");
      var sotto = hd ? hd.getBoundingClientRect().bottom : 0, rr = ref ? ref.getBoundingClientRect() : null, dx = rr ? window.innerWidth - rr.right : 16;
      var h = palco.offsetHeight || 100, spazio = rr && rr.bottom > sotto + 40 ? rr.bottom - sotto : h + 24;
      var s = Math.min(1, Math.max(0.5, (spazio - 16) / h));
      v.querySelector(".vg-scala").style.transform = "scale(" + s.toFixed(3) + ")";
      palco.style.top = Math.max(12, sotto + (spazio - h * s) / 2) + "px";
      palco.style.right = Math.max(16, dx) + "px";
    }
    var sch = v.querySelector(".vg-schermo"), spia = v.querySelector(".vg-spia");
    setTimeout(function () { if (sch) sch.textContent = mini ? "✓" : "✓ BUON VIAGGIO"; spia.classList.add("ok"); }, mini ? 650 : 640);
    saltabile(href, mini ? 950 : 960);
  }
  // la prima animazione della visita è completa, le successive più corte
  function giaViaggiato() {
    var n = 0; try { n = +sessionStorage.getItem("viaggi") || 0; sessionStorage.setItem("viaggi", n + 1); } catch (e) { n = window.__viaggi || 0; window.__viaggi = n + 1; }
    return n > 0;
  }
  // un clic o un tasto durante l'animazione apre subito la pagina
  function saltabile(href, ms) {
    var fatto = false, via = function () { if (fatto) return; fatto = true; clearTimeout(t); document.removeEventListener("pointerdown", via, true); document.removeEventListener("keydown", via, true); vai(href); };
    var t = setTimeout(via, ms);
    setTimeout(function () { document.addEventListener("pointerdown", via, true); document.addEventListener("keydown", via, true); }, 60);
  }
  function avviaBiglietti() {
    var riduci = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    var qui = (location.pathname.split("/").pop() || "index.html");
    document.addEventListener("click", function (e) {
      if (riduci || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      var a = e.target.closest ? e.target.closest("a") : null; if (!a) return;
      var h = a.getAttribute("href") || ""; if (!h || h.charAt(0) === "#" || /^[a-z]+:/i.test(h) || a.target === "_blank") return;
      var file = h.split("#")[0] || qui;
      if (PAGINA === "home" && a.closest("#metro-mappa, #tabellone, #tabellone-tel")) { e.preventDefault(); obliteratrice(h, a.textContent, false); return; }
      if (PAGINA !== "home" && a.closest("#menu-principale, #linea-metro") && file !== qui) { e.preventDefault(); obliteratrice(h, a.textContent, true); }
    });
    window.addEventListener("pageshow", function (e) { var v = document.getElementById("viaggio"); if (v && e.persisted) { v.className = ""; v.innerHTML = ""; } });
  }
  function statoLinea(nome) {
    var oggi = new Date().toISOString().slice(0, 10);
    var gen = String(DATI.generato || "").slice(0, 10);
    var dati = gen === oggi ? ["ok", "● AGGIORNATO OGGI"] : ["att", "● DATI AL " + dataIt(gen).toUpperCase()];
    if (nome === "Elezioni") {
      var e = (DATI.manuale && DATI.manuale.elezioni_2027) || {}, agg = e.aggiornato || "";
      var giorni = agg ? (new Date(oggi) - new Date(agg)) / 86400000 : 99;
      return [giorni > 7 ? "att" : "ok", "● CANDIDATI AL " + dataIt(agg).toUpperCase().replace(/ \d{4}$/, "")];
    }
    if (nome === "Stampa") return ["ok", '● <span id="stato-radar">STAMPA ATTIVA</span>'];
    return dati;
  }
  // «Come si usa»: tre passi su un piccolo tabellone a palette (le lettere si compongono all'apertura)
  function guidaHome() {
    var P = [["Scegli una linea", '<span class="su-pc">Clicca un nome sulla mappa o una destinazione sul tabellone.</span><span class="su-tel">Tocca una linea sulla mappa o una destinazione sul tabellone.</span>'],
      ["Scendi a una fermata", "Ogni fermata è un argomento: prezzi, lavoro, quartieri…"],
      ["Leggi i dati", "In Base trovi le spiegazioni, in Esperto grafici e fonti."]];
    return '<div class="guida-pal" aria-label="Come si usa il sito"><div class="gp-tit">Come si usa<small>How it works</small></div>' + P.map(function (p, i) {
      return '<div class="gp-r"><b class="n">' + (i + 1) + '</b><div class="let" data-t="' + esc(p[0].toUpperCase()) + '" aria-label="' + esc(p[0]) + '">' +
        p[0].toUpperCase().split("").map(function (c) { return c === " " ? '<span class="sp"></span>' : "<span>" + esc(c) + "</span>"; }).join("") + "</div><p>" + p[1] + "</p></div>";
    }).join("") + "</div>";
  }
  function avviaGuida() {
    if (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    var A = "ABCDEFGHILMNOPRSTUVZ";
    [].forEach.call(document.querySelectorAll(".guida-pal .let"), function (el, k) {
      var t = el.getAttribute("data-t"), sp = el.querySelectorAll("span"), giri = 0;
      setTimeout(function () {
        var id = setInterval(function () {
          giri++; var fine = true, j = 0;
          t.split("").forEach(function (c, i) {
            if (c === " ") { j++; return; }
            var s = sp[i]; if (!s) return;
            if (giri > 6 + i * 0.7) s.textContent = c; else { fine = false; s.textContent = A.charAt(Math.floor(Math.random() * A.length)); }
          });
          if (fine) clearInterval(id);
        }, 50);
      }, 300 + k * 350);
    });
  }
  function paginaHome() {
    var righe = LINEE.map(function (l, i) {
      var v = MENU.filter(function (m) { return m.nome === l[1]; })[0] || {};
      var st = statoLinea(l[1]);
      var rit = "animation-delay:-" + (i * 1.5).toFixed(1) + "s";
      return '<div class="partenza" data-i="' + i + '">' +
        '<span class="cella"><span class="sigla-tab" style="background:' + l[2] + '">' + l[0] + "</span></span>" +
        '<span class="cella"><a class="destinazione" href="' + v.url + '">' + esc((NOMI_LINEA[l[1]] || l[1]).toUpperCase()) + "</a></span>" +
        '<span class="cella scorrevole"><span class="scorre lento" style="animation-delay:-' + (i * 4) + 's">' + fermateHome(l[1]).map(function (x) { return '<a href="' + x[1] + '">' + esc(x[0]) + "</a>"; }).join('<span class="sep"> · </span>') + "</span></span>" +
        '<span class="cella scorrevole stato ' + st[0] + '"><span class="scorre led" style="' + rit + '">' + st[1].replace(/^● /, "") + "</span></span></div>";
    }).join("");
    return introSito() +
      '<section class="sezione metro" aria-labelledby="metro-titolo"><div class="sommario-testa metro-testa"><h2 id="metro-titolo">DataSubway M1 - M6</h2></div>' + guidaHome() +
      '<div class="metro-scatola"><div class="metro-mappa" id="metro-mappa"><div class="zoom-comandi" aria-label="Ingrandisci la mappa"><button type="button" data-z="1" aria-label="Ingrandisci">+</button><button type="button" data-z="-1" aria-label="Rimpicciolisci">−</button><button type="button" data-z="0" aria-label="Dimensione originale">↺</button></div><div class="zoom-area" id="zoom-area"><div class="zoom-tela" id="zoom-tela">' + svgHub() + "</div></div></div>" +
      '<div class="tabellone" id="tabellone"><div class="tab-titolo"><b>Partenze da Home</b><small>Departures from home</small></div>' +
      '<div class="partenza intestazione" aria-hidden="true"><span>linea<i>line</i></span><span>destinazione<i>destination</i></span><span>fermate<i>stops</i></span><span>stato<i>status</i></span></div>' + righe +
      '<div class="tab-piede"><span class="cella orologio" id="tabellone-ora"></span><span class="cella scorrevole"><span class="scorre led avviso-led">ATTENZIONE! I DATI DI QUESTO SITO SI AGGIORNANO DA SOLI OGNI GIORNO. OGNI NUMERO HA LA SUA FONTE: ISTAT, EUROSTAT, COMUNE DI BOLOGNA, MINISTERO DELL\'INTERNO.</span></span></div>' +
      "</div>" +
      '<p class="tel-aiuto">Pizzica la mappa o usa + e − per ingrandirla</p>' +
      '<div class="tabellone-tel" id="tabellone-tel"><div class="tel-tit"><b>Partenze da Home</b><small>cambia da sola ogni 5 s</small></div>' +
      '<div class="tel-schermo"><div class="tel-pal"></div></div><div class="tel-linee">' +
      LINEE.map(function (l, i) { return '<button type="button" data-i="' + i + '" style="background:' + l[2] + '" aria-label="Linea ' + l[0] + '">' + l[0] + "</button>"; }).join("") + "</div>" +
      '<div class="tel-piede"><span class="orologio" id="tabellone-ora-tel"></span><span class="tel-nastro"><span class="tel-scorre">I DATI SI AGGIORNANO AUTOMATICAMENTE OGNI GIORNO · OGNI NUMERO HA LA SUA FONTE</span></span></div></div>' +
      "</div></section>";
  }
  // Telefono: tabellone a palette che girano, una linea alla volta
  function avviaPalette() {
    var box = document.getElementById("tabellone-tel"); if (!box) return;
    var pal = box.querySelector(".tel-pal"), R = reteHome(), k = 0, timer = null;
    var riduci = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    var tess = function (t, cl) { return '<div class="tess ' + (cl || "") + '">' + t.split(" ").map(function (w) { return '<b class="parola">' + w.split("").map(function (c) { return "<span>" + esc(c) + "</span>"; }).join("") + "</b>"; }).join("") + "</div>"; };
    var stato = function (i) { var c = document.querySelector('#tabellone .partenza[data-i="' + i + '"] .stato'); return { t: c ? c.textContent.trim() : "", att: !!(c && c.classList.contains("att")) }; };
    var mostra = function (i, anima) {
      k = i; var l = R[i], st = stato(i), f = [];
      l.g.forEach(function (g) { g[1].forEach(function (x) { f.push(x); }); });
      var fai = function () {
        pal.innerHTML = '<div class="r"><i>linea / line</i>' + tess(l.s, "bianco") + '</div><div class="r"><i>destinazione</i>' + tess(l.n.toUpperCase()) + "</div>" +
          '<div class="r"><i>stato / status</i><span class="led' + (st.att ? " att" : "") + '">' + esc(st.t) + "</span></div>" +
          '<div class="ferm">' + f.map(function (x) { return '<a href="' + x[1] + '">' + esc(x[0]) + "</a>"; }).join("") + '</div><a class="vai" href="' + l.u + '">Parti con la linea ' + l.s + " →</a>";
      };
      if (anima && !riduci) { pal.classList.remove("gira"); pal.getBoundingClientRect(); pal.classList.add("gira"); setTimeout(fai, 220); } else fai();
      box.querySelectorAll(".tel-linee button").forEach(function (b, j) { b.classList.toggle("on", j === i); b.setAttribute("aria-pressed", String(j === i)); });
    };
    box.querySelectorAll(".tel-linee button").forEach(function (b, j) { b.addEventListener("click", function () { clearInterval(timer); timer = null; mostra(j, true); }); });
    // stessa altezza per tutte le linee, così la pagina sotto non salta a ogni cambio
    var alta = function () { var h = 0; pal.style.removeProperty("--alt-pal"); for (var j = 0; j < R.length; j++) { mostra(j, false); h = Math.max(h, pal.offsetHeight); } pal.style.setProperty("--alt-pal", h + "px"); mostra(k, false); };
    k = 0; alta(); window.addEventListener("resize", function () { if (pal.offsetWidth) alta(); });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { if (pal.offsetWidth) alta(); });
    if (!riduci && window.matchMedia && matchMedia("(max-width: 760px)").matches) timer = setInterval(function () { mostra((k + 1) % R.length, true); }, 5000);
  }
  // Home: scorrendo, la testata si appiattisce (titolo più piccolo, niente sottotitolo) così mappa e tabellone stanno in una schermata
  function testataCheSiAppiattisce() {
    var b = document.body, compatta = false, attesa = false;
    var controlla = function () {
      attesa = false;
      var y = window.scrollY || window.pageYOffset;
      if (!compatta && y > 80) { compatta = true; b.classList.add("testata-compatta"); }
      else if (compatta && y < 10) { compatta = false; b.classList.remove("testata-compatta"); }
    };
    window.addEventListener("scroll", function () { if (!attesa) { attesa = true; requestAnimationFrame(controlla); } }, { passive: true });
    controlla();
  }
  function avviaHome() {
    avviaGuida();
    var mappa = document.getElementById("metro-mappa"), tab = document.getElementById("tabellone");
    if (!mappa) return;
    disegnaHub(mappa.querySelector(".metro-hub"));
    // Mappa sul telefono: si ingrandisce con i pulsanti o con due dita, e si sposta col dito
    var area = document.getElementById("zoom-area"), tela = document.getElementById("zoom-tela"), scala = 1;
    var imposta = function (z, cx, cy) {
      z = Math.max(1, Math.min(4, z));
      var r = area.getBoundingClientRect(), px = cx == null ? r.width / 2 : cx - r.left, py = cy == null ? r.height / 2 : cy - r.top;
      var fx = (area.scrollLeft + px) / scala, fy = (area.scrollTop + py) / scala;
      scala = z; tela.style.width = (100 * z) + "%";
      area.scrollLeft = fx * z - px; area.scrollTop = fy * z - py;
      area.classList.toggle("ingrandita", z > 1);
    };
    document.querySelectorAll(".zoom-comandi button").forEach(function (b) {
      b.addEventListener("click", function () { var d = +b.getAttribute("data-z"); imposta(d === 0 ? 1 : scala * (d > 0 ? 1.5 : 1 / 1.5)); });
    });
    var dist0 = null, scala0 = 1;
    var distanza = function (t) { return Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY); };
    area.addEventListener("touchstart", function (e) { if (e.touches.length === 2) { dist0 = distanza(e.touches); scala0 = scala; } }, { passive: true });
    area.addEventListener("touchmove", function (e) {
      if (e.touches.length === 2 && dist0) { e.preventDefault(); imposta(scala0 * distanza(e.touches) / dist0, (e.touches[0].clientX + e.touches[1].clientX) / 2, (e.touches[0].clientY + e.touches[1].clientY) / 2); }
    }, { passive: false });
    area.addEventListener("touchend", function (e) { if (e.touches.length < 2) dist0 = null; });
    var accendi = function (i) {
      mappa.classList.add("focus");
      mappa.querySelectorAll(".linea").forEach(function (g) { g.classList.toggle("on", g.getAttribute("data-i") === i); });
      tab.querySelectorAll(".partenza[data-i]").forEach(function (r) { r.classList.toggle("on", r.getAttribute("data-i") === i); });
    };
    var spegni = function () { mappa.classList.remove("focus"); tab.querySelectorAll(".partenza").forEach(function (r) { r.classList.remove("on"); }); };
    tab.querySelectorAll(".partenza[data-i]").forEach(function (r) { r.addEventListener("mouseenter", function () { accendi(r.getAttribute("data-i")); }); r.addEventListener("mouseleave", spegni); });
    mappa.querySelectorAll(".linea").forEach(function (g) {
      g.addEventListener("mouseenter", function () { accendi(g.getAttribute("data-i")); }); g.addEventListener("mouseleave", spegni);
      g.addEventListener("focus", function () { accendi(g.getAttribute("data-i")); }); g.addEventListener("blur", spegni);
    });
    var due = function (n) { return (n < 10 ? "0" : "") + n; };
    var ora = function () { var d = new Date(), el = document.getElementById("tabellone-ora"); if (el) el.innerHTML = due(d.getHours()) + ":" + due(d.getMinutes()) + " <small>" + due(d.getDate()) + "-" + due(d.getMonth() + 1) + "-" + String(d.getFullYear()).slice(2) + "</small>"; };
    var oraTel = function () { var d = new Date(), el = document.getElementById("tabellone-ora-tel"); if (el) el.textContent = due(d.getHours()) + ":" + due(d.getMinutes()); };
    oraTel(); setInterval(oraTel, 15000);
    avviaPalette();
    ora(); setInterval(ora, 15000);
    fetch("data/radar.json", { cache: "no-cache" }).then(function (r) { return r.json(); }).then(function (R) {
      var sett = Date.now() - 7 * 86400000;
      var n = (R.titoli || []).filter(function (t) { return new Date(t.data) >= sett; }).length;
      var el = document.getElementById("stato-radar"); if (el) el.textContent = n + (n === 1 ? " TITOLO" : " TITOLI") + " IN 7 GIORNI";
    }).catch(function () {});
  }

  // ---------------------------------------------------------- ITALIA (a schede)
  var COLLEGAMENTI = {
    "Prezzi": [["calcolatrice.html", "Calcolatrice", "calcolatrice", "quanto pesa l'inflazione sui tuoi soldi"], ["italia.html#casa", "Casa", "casa", "affitti e prezzi delle case"], ["chi-decide.html", "Chi decide cosa", "bilancia", "perché il Comune non può fermare l'inflazione"]],
    "Crescita": [["chi-decide.html", "Chi decide cosa", "bilancia", ""], ["verifica.html", "Stampa", "giornale", "cosa scrivono i giornali"]],
    "Casa": [["bologna.html#abitazioni", "Abitazioni per quartiere a Bologna", "citta", "quante case e quanti residenti per casa"], ["calcolatrice.html", "Calcolatrice", "calcolatrice", ""], ["chi-decide.html", "Chi decide cosa", "bilancia", ""]],
    "Redditi e bollette": [["calcolatrice.html", "Calcolatrice", "calcolatrice", "il tuo stipendio contro l'inflazione"], ["europa.html", "Europa", "europa", "redditi e bollette negli altri paesi"]],
    "Lavoro": [["verifica.html", "Stampa", "giornale", "cosa scrivono i giornali sul lavoro"], ["chi-decide.html", "Chi decide cosa", "bilancia", "lavoro: Stato e Regione"]],
    "Conti pubblici e finanza": [["chi-decide.html", "Chi decide cosa", "bilancia", "chi decide tasse e spesa"], ["elezioni.html#candidati", "Sindaco Bo. 2027", "voto", "le promesse hanno un costo"]],
    "Società": [["bologna.html", "Bologna", "citta", "residenti e quartieri"], ["chi-decide.html", "Chi decide cosa", "bilancia", "sanità e servizi sociali"]],
    "Sicurezza": [["bologna.html#auto-e-strade", "Incidenti a Bologna", "citta", ""], ["chi-decide.html", "Chi decide cosa", "bilancia", "chi comanda polizia e carabinieri"]]
  };
  function paginaItalia() {
    var gruppi = {};
    (DATI.indicatori || []).forEach(function (i) {
      if (i.nascosto) return;
      (gruppi[i.sezione] = gruppi[i.sezione] || []).push(i);
    });
    var sezioni = ORDINE_SEZIONI.filter(function (s) { return gruppi[s]; }).concat(["Mappa delle regioni"]);
    var scelta = decodeURIComponent((location.hash || "").slice(1));
    var attiva = sezioni.filter(function (s) { return slug(s) === scelta; })[0] || sezioni[0];
    if (attiva === "Mappa delle regioni") {
      return '<h1 class="titolo-pagina">Italia</h1>' +
        '<div class="schede-argomento" role="tablist" aria-label="Argomenti">' + sezioni.map(function (s) {
          return '<a role="tab" href="#' + slug(s) + '"' + (s === attiva ? ' aria-selected="true"' : ' aria-selected="false"') + ">" + icona(ICONE_SEZIONI[s] || "mappa") + esc(s) + "</a>";
        }).join("") + "</div>" +
        '<section class="sezione pannello">' + intestazione("Mappa delle regioni", "Le regioni italiane a confronto, con l\'Italia e la media UE. Dati annuali Eurostat.", "mappa") +
        '<div id="mappa-regioni" class="mappa-regioni"><p class="caricamento">Caricamento della mappa…</p></div></section>';
    }
    var schede = '<div class="schede-argomento" role="tablist" aria-label="Argomenti">' + sezioni.map(function (s) {
      return '<a role="tab" href="#' + slug(s) + '"' + (s === attiva ? ' aria-selected="true"' : ' aria-selected="false"') + ">" + icona(ICONE_SEZIONI[s] || "mappa") + esc(s) + "</a>";
    }).join("") + "</div>";
    return '<h1 class="titolo-pagina">Italia</h1>' + schede +
      '<section class="sezione pannello">' + intestazione(attiva, DESCRIZIONI[attiva] || "", ICONE_SEZIONI[attiva]) + grigliaIndicatori(gruppi[attiva]) +
      (attiva === "Casa" ? '<div class="sezione"><h3 class="sottotitolo-tabella">Chi decide sulla casa</h3><div class="esempi"><div><b>Comune</b>: urbanistica (dove e quanto costruire), IMU, case popolari con ACER, accordi locali per i canoni concordati.</div><div><b>Regione</b>: programmi e fondi per l\'edilizia sociale e il sostegno all\'affitto.</div><div><b>Stato</b>: fisco sugli immobili e sugli affitti, bonus edilizi, regole sui contratti e, in gran parte, sugli affitti brevi.</div></div>' +
        '<p class="periodo">Affitti medi e prezzi di compravendita in euro per zona: non sono pubblicati come dati aperti da Istat o Eurostat; i dati di Bologna sulle abitazioni per quartiere sono nella <a href="bologna.html#abitazioni">pagina Bologna</a>.</p></div>' : "") +
      collegati(COLLEGAMENTI[attiva]) + "</section>";
  }

  // ---------------------------------------------------------- MAPPA DELLE REGIONI
  // Coropletica in SVG: confini GISCO (Eurostat), dati Eurostat per regione (NUTS 2).
  // Colori a 5 classi con gli stessi intervalli per tutte le regioni; nessun giudizio nei colori.
  var BOLOGNA_LL = [11.343, 44.494];
  function avviaMappaRegioni() {
    var box = document.getElementById("mappa-regioni"); if (!box) return;
    Promise.all([
      fetch("data/regioni.json", { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }),
      fetch("data/italia_regioni.geojson", { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
    ]).then(function (x) { disegnaRegioni(box, x[0], x[1]); }).catch(function () {
      box.innerHTML = '<p class="avviso">La mappa delle regioni non è ancora disponibile: i dati vengono scaricati da Eurostat al prossimo aggiornamento automatico del sito. Il sito preferisce non mostrare nulla piuttosto che dati incompleti.</p>';
    });
  }
  // Capoluoghi di regione (21 aree NUTS 2, con le province autonome) e capitali dei paesi UE: [nome, longitudine, latitudine]
  var CAPOLUOGHI = { ITC1: ["Torino", 7.686, 45.070], ITC2: ["Aosta", 7.320, 45.737], ITC3: ["Genova", 8.934, 44.407], ITC4: ["Milano", 9.190, 45.464],
    ITH1: ["Bolzano", 11.354, 46.498], ITH2: ["Trento", 11.121, 46.070], ITH3: ["Venezia", 12.316, 45.441], ITH4: ["Trieste", 13.777, 45.650], ITH5: ["Bologna", 11.343, 44.494],
    ITI1: ["Firenze", 11.256, 43.770], ITI2: ["Perugia", 12.389, 43.111], ITI3: ["Ancona", 13.519, 43.616], ITI4: ["Roma", 12.496, 41.903],
    ITF1: ["L'Aquila", 13.399, 42.350], ITF2: ["Campobasso", 14.659, 41.561], ITF3: ["Napoli", 14.268, 40.852], ITF4: ["Bari", 16.872, 41.117], ITF5: ["Potenza", 15.805, 40.640],
    ITF6: ["Catanzaro", 16.588, 38.905], ITG1: ["Palermo", 13.361, 38.116], ITG2: ["Cagliari", 9.110, 39.224] };
  var CAPITALI = { AT: ["Vienna", 16.373, 48.208, "s"], BE: ["Bruxelles", 4.352, 50.846], BG: ["Sofia", 23.322, 42.698], CY: ["Nicosia", 33.382, 35.186, "s"], CZ: ["Praga", 14.437, 50.075],
    DE: ["Berlino", 13.405, 52.520], DK: ["Copenaghen", 12.568, 55.676], EE: ["Tallinn", 24.754, 59.437], EL: ["Atene", 23.728, 37.984], ES: ["Madrid", -3.704, 40.417],
    FI: ["Helsinki", 24.938, 60.170], FR: ["Parigi", 2.352, 48.857], HR: ["Zagabria", 15.982, 45.815], HU: ["Budapest", 19.040, 47.498], IE: ["Dublino", -6.260, 53.350],
    IT: ["Roma", 12.496, 41.903], LT: ["Vilnius", 25.280, 54.687], LU: ["Lussemburgo", 6.130, 49.611], LV: ["Riga", 24.105, 56.950], MT: ["La Valletta", 14.514, 35.899],
    NL: ["Amsterdam", 4.904, 52.368], PL: ["Varsavia", 21.012, 52.230], PT: ["Lisbona", -9.139, 38.722], RO: ["Bucarest", 26.103, 44.427], SE: ["Stoccolma", 18.069, 59.329],
    SI: ["Lubiana", 14.506, 46.056, "s"], SK: ["Bratislava", 17.107, 48.149] };
  // puntini e nomi delle città sulla mappa; xy(lon, lat) -> [x, y]; evid = città da mettere in risalto (Bologna)
  function cittaSvg(elenco, xy, evid) {
    return '<g class="citta" aria-hidden="true">' + Object.keys(elenco).map(function (c) {
      var e = elenco[c], p = xy(e[1], e[2]), forte = e[0] === evid;
      var sx = e[3] === "s";                                     // «s»: nome a sinistra del punto, dove a destra non c'è spazio
      return '<g class="' + (forte ? "cit forte" : "cit") + '"><circle cx="' + p[0] + '" cy="' + p[1] + '" r="' + (forte ? 4.5 : 2.6) + '"/><text x="' + (+p[0] + (sx ? -5 : forte ? 7 : 5)) + '" y="' + (+p[1] + 3) + '"' + (sx ? ' text-anchor="end"' : "") + ">" + esc(e[0]) + "</text></g>";
    }).join("") + "</g>";
  }

  // ---------------------------------------------------------- MAPPA INTERATTIVA (stessa per regioni italiane e paesi UE)
  // cfg: forme [{c, d, attiva}], W, H, extra (svg in più), pal (5 colori), ind [{id, titolo, frase, dec, unita, periodo,
  //      valori {codice: [periodo, valore, ..., prima]}, rif [[etichetta, valore, classe]], come, nota, fonteHtml, serie(codice) -> Promise|oggetto serie}],
  //      nomi {codice: nome}, area ("regione"/"paese"), aree ("regioni"/"paesi"), evidenzia (codice da mettere in risalto in tabella, es. IT)
  function mappaInterattiva(box, cfg) {
    var scelto = -1, selez = null, nomi = cfg.nomi;         // scelto = -1: «tutti gli argomenti»
    var nome = function (c) { return nomi[c] || c; };
    var tutteAree = cfg.forme.filter(function (f) { return f.attiva; }).map(function (f) { return f.c; })
      .filter(function (c, i, a) { return a.indexOf(c) === i; }).sort(function (a, b) { return nome(a).localeCompare(nome(b)); });
    var gruppi = cfg.gruppi || [["Indicatori", cfg.ind.map(function (x, k) { return k; })]];
    var unArea = cfg.unArea || (cfg.area === "regione" ? "una regione" : "un paese"), Area = cfg.area.charAt(0).toUpperCase() + cfg.area.slice(1);
    function ordina(x) {
      return Object.keys(x.valori).filter(function (a) { return x.valori[a] && x.valori[a][1] != null && tutteAree.indexOf(a) >= 0; }).sort(function (a, b) { return x.valori[b][1] - x.valori[a][1]; });
    }
    function disegna() {
      var d = scelto >= 0 ? cfg.ind[scelto] : null, dec = d ? +d.dec : 0, u = d ? suffisso(d.unita) : "";
      var val = function (c) { var r = d && d.valori[c]; return r ? r[1] : null; };
      var ord = d ? ordina(d) : [], vals = ord.map(val).sort(function (a, b) { return a - b; }), q = [];
      if (d) for (var i = 1; i < 5; i++) q.push(vals[Math.min(vals.length - 1, Math.floor(vals.length * i / 5))]);
      var colore = function (v) { var j = 0; while (j < 4 && v >= q[j]) j++; return cfg.pal[j]; };
      var svg = '<svg viewBox="' + (cfg.viewBox || ("0 0 " + cfg.W + " " + cfg.H)) + '" class="reg-svg" role="img" aria-label="Mappa' + (d ? ": " + esc(d.titolo) : "") + '">' + cfg.forme.map(function (f) {
        var v = f.attiva ? val(f.c) : null, fill = !f.attiva ? "#EDE7DA" : !d ? cfg.pal[1] : v == null ? "#D6D0C4" : colore(v);
        return '<path d="' + f.d + '" data-c="' + f.c + '" fill="' + fill + '" class="' + (f.attiva ? "reg" : "fuori") + (f.c === selez ? " sel" : "") + '">' +
          (f.attiva ? "<title>" + esc(nome(f.c)) + (d ? ": " + (v == null ? "dato non disponibile" : numero(v, dec) + u) : "") + "</title>" : "") + "</path>";
      }).join("") + (cfg.extra || "") + "</svg>";
      var optInd = '<option value="-1">— Tutti gli argomenti —</option>' + gruppi.map(function (g) { return '<optgroup label="' + esc(g[0]) + '">' + g[1].map(function (k) { return '<option value="' + k + '">' + esc(cfg.ind[k].titolo) + "</option>"; }).join("") + "</optgroup>"; }).join("");
      var optArea = '<option value="">— scegli —</option>' + tutteAree.map(function (c) { return '<option value="' + c + '">' + esc(nome(c)) + "</option>"; }).join("");
      var lato;
      if (d) {
        var lim = [vals[0]].concat(q).concat([vals[vals.length - 1]]);
        lato = "<h3>" + esc(d.titolo) + (d.periodo ? " · " + esc(periodo(d.periodo)) : "") + "</h3>" +
          '<p class="reg-frase">' + esc(d.frase.charAt(0).toUpperCase() + d.frase.slice(1)) + ".</p>" +
          (d.rif || []).map(function (r) { return '<p class="reg-riga ' + r[2] + '">' + esc(r[0]) + ": <b>" + numero(r[1], dec) + u + "</b>" + (r[3] ? " (" + esc(r[3]) + ")" : "") + "</p>"; }).join("") +
          '<div class="reg-dettaglio mi-dett"></div>' +
          '<div class="reg-legenda">' + cfg.pal.map(function (c, j) { return '<span><i style="background:' + c + '"></i>' + numero(lim[j], dec) + "–" + numero(lim[j + 1], dec) + u + "</span>"; }).join("") + '<span><i style="background:#D6D0C4"></i>dato non disponibile</span></div>' +
          (d.come ? '<p class="come"><b>Come leggerlo</b>' + esc(d.come) + "</p>" : "") +
          '<p class="g-nota">I colori dividono ' + cfg.aree + " in 5 gruppi di uguale numerosità: servono a confrontare, non a dare un giudizio.</p>" +
          (d.nota ? '<div class="dettagli solo-esperto"><p>' + d.nota + "</p></div>" : "") + '<div class="fonte">' + d.fonteHtml + "</div>";
      } else {
        lato = "<h3>" + (selez ? esc(nome(selez)) : "Scegli " + unArea + " o un argomento") + "</h3>" +
          '<div class="reg-dettaglio mi-dett"></div>' +
          '<p class="g-nota">' + (cfg.notaTutti || (cfg.ind.length + " indicatori Eurostat")) + ". Con <b>Tutti gli argomenti</b> e " + unArea + " scelt" + (cfg.area === "paese" ? "o" : "a") + " vedi tutti i suoi dati; scegliendo un argomento la mappa si colora e vedi solo quello.</p>";
      }
      box.innerHTML = '<div class="comandi-mappa"><label>Argomento <select class="mi-ind">' + optInd + "</select></label>" +
        "<label>" + esc(Area) + ' <select class="mi-area">' + optArea + "</select></label></div>" +
        '<div class="reg-corpo"><div class="reg-mappa">' + svg + '</div><aside class="reg-lato">' + lato + "</aside></div>" +
        '<div class="mi-sotto"></div>' +
        (d ? '<details class="reg-tabella"><summary>Tutte ' + (cfg.tabellaTit || (cfg.area === "regione" ? "le regioni" : "i paesi")) + " in tabella</summary><table><tr><th>#</th><th>" + esc(Area) + "</th><th>Valore</th><th>Periodo</th></tr>" +
          ord.map(function (c, k) { return "<tr" + (c === cfg.evidenzia ? ' class="it"' : "") + "><td>" + (k + 1) + "</td><td>" + esc(nome(c)) + "</td><td>" + numero(val(c), dec) + u + "</td><td>" + esc(periodo(d.valori[c][0])) + "</td></tr>"; }).join("") + "</table></details>" : "");
      var sI = box.querySelector(".mi-ind"), sA = box.querySelector(".mi-area"), dett = box.querySelector(".mi-dett"), sotto = box.querySelector(".mi-sotto");
      sI.value = String(scelto); sA.value = selez || "";
      sI.addEventListener("change", function () { scelto = +sI.value; disegna(); });
      sA.addEventListener("change", function () { seleziona(sA.value || null); });

      // un argomento scelto: solo quel dato per l'area (schedina con LED, confronto a barre e andamento)
      function soloQuesto(c) {
        var r = d.valori[c];
        if (!r || r[1] == null) { dett.innerHTML = '<div class="mi-scheda"><h4>' + esc(nome(c)) + "</h4><p>Dato non disponibile.</p></div>"; return; }
        var righe = [{ chi: nome(c), quando: periodo(r[0]), v: r[1], cls: "it" }];
        if (r[3] != null) righe.push({ chi: "Un anno prima", quando: periodo(annoPrima(r[0])), v: r[3], cls: "prima" });
        (d.rif || []).forEach(function (f) { if (f[0] !== nome(c)) righe.push({ chi: f[0], quando: "", v: f[1], cls: f[2] === "ue" ? "ue" : "ita" }); });
        dett.innerHTML = '<div class="mi-scheda"><h4>' + esc(nome(c)) + '</h4><div class="' + clsValore(numero(r[1], dec)) + '">' + led(numero(r[1], dec)) + (u === "%" ? '<span class="pc">%</span>' : u ? "<small>" + esc(u.trim()) + "</small>" : "") + "</div>" +
          '<div class="periodo">' + esc(periodo(r[0])) + " · " + (ord.indexOf(c) + 1) + "ª su " + ord.length + "</div>" + barreConfronto(righe, dec, u === "%" ? "%" : "") + '<div class="mi-graf"></div></div>';
        var g = dett.querySelector(".mi-graf");
        Promise.resolve(cfg.serie ? cfg.serie(c, d) : null).then(function (serie) {
          if (!serie || !serie[c] || serie[c].length < 2 || !dett.contains(g)) return;
          g.innerHTML = graficoRecente({ titolo: nome(c), decimali: dec, serie: serie, principale: c, nomi: nomi }).replace("Gli ultimi", "Andamento, ultimi");
        }).catch(function () { /* andamento non disponibile */ });
      }
      // «tutti gli argomenti»: tutti gli indicatori dell'area, raggruppati come le fermate, sotto la mappa
      function tuttiDati(c) {
        var A = window.ANIM_GIU || "M1";
        var nm = esc(nome(c));
        if (A === "M1") dett.innerHTML = '<button type="button" class="mi-scendi m1"><span class="m1-lin">' + (cfg.linea || (cfg.area === "regione" ? "M1" : "M3")) + '</span><span class="m1-tab"><i>PROSSIMA FERMATA</i><span class="m1-scorre"><b>TUTTI I DATI DI ' + nm.toUpperCase() + "</b></span></span><span class=\"m1-fr\">▼</span></button>";
        else if (A === "M2") dett.innerHTML = '<button type="button" class="mi-scendi m2"><span class="m2-porte"><i></i><i></i><b>↓</b></span><span>Scendi qui<small>tutti i dati di ' + nm + "</small></span></button>";
        else if (A === "M3") dett.innerHTML = '<button type="button" class="mi-scendi m3"><span class="m3-pitto">⇣</span><span><em>USCITA · EXIT</em>Tutti i dati di ' + nm + '</span><span class="m3-chev"><i></i><i></i><i></i></span></button>';
        else dett.innerHTML = A === "2" ? '<button type="button" class="mi-scendi v2"><span class="mi-binario"><i class="mi-trenino"></i></span><span>Tutti i dati di <b>' + esc(nome(c)) + "</b><small>scendi alla fermata qui sotto</small></span></button>"
          : '<button type="button" class="mi-scendi v' + A + '"><span>Tutti i dati di <b>' + esc(nome(c)) + "</b><small>" + (A === "3" ? "ti porto qui sotto…" : "sono qui sotto") + '</small></span><span class="fr" aria-hidden="true">↓</span></button>';
        dett.querySelector(".mi-scendi").addEventListener("click", function () { sotto.scrollIntoView({ behavior: "smooth", block: "start" }); });
        sotto.innerHTML = '<div class="mi-tit">Tutti i dati di ' + esc(nome(c)) + "</div>" + '<div class="mi-griglia">' + gruppi.map(function (g) {
          var r = g[1].map(function (k) {
            var x = cfg.ind[k], v = x.valori[c]; if (!v || v[1] == null) return "";
            var xs = ordina(x), uu = suffisso(x.unita);
            var rif = (x.rif || []).map(function (f) { return '<span class="' + f[2] + '">' + esc(f[0] === "Media UE" ? "UE" : f[0]) + " " + numero(f[1], +x.dec) + uu + "</span>"; }).join("");
            return '<button type="button" class="mi-voce" data-k="' + k + '"><span class="mi-nome">' + esc(x.titolo) + '</span><span class="mi-led">' + led(numero(v[1], +x.dec)) + '<small>' + esc(uu.trim()) + "</small></span>" +
              '<span class="mi-pos">' + (xs.indexOf(c) + 1) + "ª su " + xs.length + " · " + esc(periodo(v[0])) + '</span><span class="mi-rif">' + rif + "</span></button>";
          }).join("");
          return r ? '<article class="scheda mi-gruppo"><h3>' + esc(g[0]) + "</h3>" + r + "</article>" : "";
        }).join("") + '</div><p class="g-nota">Posizione: 1ª = valore più alto, non per forza il migliore. Clicca un indicatore per vederlo sulla mappa.</p>';
        sotto.classList.remove("entra"); sotto.getBoundingClientRect(); sotto.classList.add("entra");
        if (A === "3") setTimeout(function () { var r = sotto.getBoundingClientRect(); if (r.top > window.innerHeight - 80) sotto.scrollIntoView({ behavior: "smooth", block: "start" }); }, 700);
        [].forEach.call(sotto.querySelectorAll(".mi-voce"), function (b) { b.addEventListener("click", function () { scelto = +b.getAttribute("data-k"); disegna(); box.scrollIntoView({ behavior: "smooth", block: "start" }); }); });
      }
      function mostra(c, fisso) {
        if (!c) { dett.innerHTML = "<p>Scegli " + unArea + " dal menu, oppure toccala sulla mappa.</p>"; sotto.innerHTML = ""; return; }
        if (d) soloQuesto(c);
        else if (fisso) tuttiDati(c);
        else dett.innerHTML = "<p><b>" + esc(nome(c)) + "</b>: clicca per vedere tutti i suoi dati.</p>";
      }
      function seleziona(c) {
        selez = c; sA.value = c || "";
        [].forEach.call(box.querySelectorAll("path.reg"), function (x) { x.classList.toggle("sel", x.getAttribute("data-c") === c); });
        if (!d) box.querySelector(".reg-lato h3").textContent = c ? nome(c) : "Scegli " + unArea + " o un argomento";
        mostra(c, true);
      }
      [].forEach.call(box.querySelectorAll("path.reg"), function (p) {
        p.addEventListener("mouseenter", function () { if (!selez) mostra(p.getAttribute("data-c"), false); });
        p.addEventListener("click", function () { seleziona(p.getAttribute("data-c")); });
      });
      mostra(selez, true);
    }
    disegna();
  }

  // gruppi del menu degli indicatori regionali (come le sezioni della pagina Europa); quelli non elencati vanno in «Altro»
  var GRUPPI_REG = [["Lavoro", ["disoccupazione", "disoccupazione_giovani", "disoccupazione_lunga", "occupazione", "occupazione_donne"]],
    ["Istruzione e giovani", ["neet", "abbandono_scolastico", "laureati", "formazione_adulti"]],
    ["Economia e redditi", ["pil_abitante", "reddito_famiglie", "ricerca_sviluppo", "poverta"]],
    ["Popolazione e salute", ["popolazione", "densita", "natalita", "speranza_vita", "medici"]],
    ["Servizi e territorio", ["internet_casa", "banda_larga", "auto", "morti_strada"]]];
  function gruppiRegioni(inds) {
    var pos = {}; inds.forEach(function (x, k) { pos[x.id] = k; });
    var usati = {}, g = GRUPPI_REG.map(function (gr) { return [gr[0], gr[1].filter(function (id) { return id in pos; }).map(function (id) { usati[id] = 1; return pos[id]; })]; }).filter(function (gr) { return gr[1].length; });
    var altri = inds.map(function (x, k) { return usati[x.id] ? -1 : k; }).filter(function (k) { return k >= 0; });
    if (altri.length) g.push(["Altro", altri]);
    return g;
  }
  function disegnaRegioni(box, D, gj) {
    var inds = (D.indicatori || []).filter(function (i) { return i.valori && Object.keys(i.valori).length; });
    if (!inds.length || !gj.features || !gj.features.length) { box.innerHTML = '<p class="avviso">Dati delle regioni non disponibili in questo momento.</p>'; return; }
    var k = Math.cos(42 * Math.PI / 180), minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
    var giro = function (c, f) { if (typeof c[0] === "number") f(c); else c.forEach(function (x) { giro(x, f); }); };
    gj.features.forEach(function (ft) { giro(ft.geometry.coordinates, function (p) { var x = p[0] * k, y = -p[1]; if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }); });
    var W = 520, sc = W / (maxX - minX), H = Math.round((maxY - minY) * sc);
    var P = function (p) { return [((p[0] * k - minX) * sc).toFixed(1), ((-p[1] - minY) * sc).toFixed(1)]; };
    var percorso = function (g) {
      var poli = g.type === "Polygon" ? [g.coordinates] : g.coordinates, d = "";
      poli.forEach(function (pol) { pol.forEach(function (an) { d += "M" + an.map(function (p) { return P(p).join(","); }).join("L") + "Z"; }); });
      return d;
    };
    var bo = P(BOLOGNA_LL);
    var unAnnoPrima = function (s, t) { var r = (s || []).filter(function (x) { return x[0] === String(+t - 1); })[0]; return r ? r[1] : null; };
    mappaInterattiva(box, {
      forme: gj.features.map(function (ft) { return { c: ft.properties.codice, d: percorso(ft.geometry), attiva: true }; }),
      viewBox: "-6 -6 " + (W + 60) + " " + (H + 12), W: W, H: H,
      extra: cittaSvg(CAPOLUOGHI, function (lo, la) { return P([lo, la]); }, "Bologna"),
      pal: ["#E6F1E6", "#B5D6B8", "#7DB487", "#3F8F55", "#00703C"],
      nomi: D.nomi || {}, area: "regione", aree: "le regioni", gruppi: gruppiRegioni(inds),
      ind: inds.map(function (i) {
        var it = (i.italia || []).filter(function (r) { return r[0] === i.anno; })[0], ue = (i.ue || []).filter(function (r) { return r[0] === i.anno; })[0];
        var valori = {};
        Object.keys(i.valori).forEach(function (c) { if (i.valori[c][0] === i.anno) valori[c] = [i.valori[c][0], i.valori[c][1], null, unAnnoPrima(i.serie[c], i.anno)]; });
        return { id: i.id, titolo: i.titolo, frase: i.frase, dec: i.decimali, unita: i.unita, periodo: i.anno, valori: valori,
          rif: [ue ? ["Media UE", ue[1], "ue"] : null, it ? ["Italia", it[1], "it"] : null].filter(Boolean),
          come: [i.come_leggerlo || "", notaStati(Object.keys(i.valori).reduce(function (o, c) { if (i.valori[c][0] === i.anno) o[c] = i.valori[c]; return o; }, {}), function (c) { return (D.nomi || {})[c] || c; }, "regioni")].filter(Boolean).join(" "),
          nota: esc(i.nota) + " Tabella Eurostat <code>" + esc(i.fonte.dataset) + "</code>, filtri " + esc(JSON.stringify(i.fonte.filtri)) + ". Serie disponibile dal " + esc(i.da) + '. <a href="' + esc(i.fonte.api_url) + '">Interrogazione esatta (JSON)</a>' +
            (i.regioni_ultimo_anno < Object.keys(D.nomi || {}).length ? " Per alcune aree il dato " + esc(i.anno) + " non c'è ancora: restano in grigio." : ""),
          fonteHtml: 'Fonte: <a href="' + esc(i.fonte.url) + '">' + esc(i.fonte.nome) + ", tabella " + esc(i.fonte.dataset) + "</a>; confini: Eurostat GISCO.",
          serie: function (c) { var s = {}; s[c] = i.serie[c] || []; if (i.italia && i.italia.length) s.IT = i.italia; if (i.ue && i.ue.length) s.EU27_2020 = i.ue; return s; } };
      }).map(function (x, k2, arr) { var f = x.serie; x.serie = undefined; x._s = f; return x; }),
      serie: function (c, d) { return d._s(c); },
      evidenzia: null
    });
  }

  // piccolo grafico: la regione (linea piena) e l'Italia (tratteggio)
  function minigrafico(s, it, dec) {
    if (s.length < 2) return "";
    var W = 240, H = 70, tutti = s.map(function (r) { return r[1]; }).concat(it.map(function (r) { return r[1]; }));
    var mn = Math.min.apply(null, tutti), mx = Math.max.apply(null, tutti); if (mx === mn) { mx += 1; mn -= 1; }
    var anni = s.map(function (r) { return r[0]; }), x = function (t) { var i = anni.indexOf(t); return i < 0 ? null : 4 + (W - 8) * i / (anni.length - 1); };
    var y = function (v) { return 6 + (H - 12) * (1 - (v - mn) / (mx - mn)); };
    var linea = function (serie) { return serie.map(function (r) { var xx = x(r[0]); return xx == null ? null : xx.toFixed(1) + "," + y(r[1]).toFixed(1); }).filter(Boolean).join(" "); };
    return '<svg class="reg-mini" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Andamento della regione e dell\'Italia"><polyline fill="none" stroke="var(--grigio)" stroke-width="1.5" stroke-dasharray="4 3" points="' + linea(it) + '"/>' +
      '<polyline fill="none" stroke="#24518F" stroke-width="2.2" points="' + linea(s) + '"/></svg><div class="legenda"><span><i style="background:#24518F"></i>Regione</span><span><i style="background:var(--grigio)"></i>Italia</span></div>';
  }

  // ---------------------------------------------------------- VERIFICA
  function paginaVerifica() {
    return '<h1 class="titolo-pagina">Stampa</h1>' +
      '<section class="sezione" id="in-evidenza">' + intestazione("In evidenza oggi", "I titoli delle ultime 24 ore, un vagone per titolo.", "orologio") + '<div id="rg-msg"></div><div id="rg-evidenza"><p class="caricamento">Caricamento…</p></div></section>' +
      '<section class="sezione" id="bologna">' + intestazione("Bologna · per argomento", "", "torri") + '<div id="rg-bologna"><p class="caricamento">Caricamento…</p></div></section>' +
      '<section class="sezione" id="bologna-chi-parla">' + intestazione("Bologna · chi parla", "", "voto") + '<div id="rg-bologna-chi"><p class="caricamento">Caricamento…</p></div></section>' +
      '<section class="sezione" id="bologna-temi-caldi">' + intestazione("Bologna · temi caldi", "", "bus") + '<div id="rg-bologna-caldi"><p class="caricamento">Caricamento…</p></div></section>' +
      '<section class="sezione" id="italia-argomento">' + intestazione("Italia · per argomento", "", "italiaeuropa") + '<div id="rg-it"><p class="caricamento">Caricamento…</p></div></section>' +
      '<section class="sezione" id="italia-temi-caldi">' + intestazione("Italia · temi caldi", "", "italiaeuropa") + '<div id="rg-it-caldi"><p class="caricamento">Caricamento…</p></div></section>' +
      '<section class="sezione" id="europa-argomento">' + intestazione("Europa · per argomento", "", "italiaeuropa") + '<div id="rg-eu"><p class="caricamento">Caricamento…</p></div></section>' +
      '<section class="sezione" id="europa-temi-caldi">' + intestazione("Europa · temi caldi", "", "italiaeuropa") + '<div id="rg-eu-caldi"><p class="caricamento">Caricamento…</p></div></section>' +
      '<section class="sezione" id="mondo">' + intestazione("Mondo · per argomento", "", "mondo") + '<div id="rg-mo"><p class="caricamento">Caricamento…</p></div></section>' +
      '<section class="sezione" id="mondo-temi-caldi">' + intestazione("Mondo · temi caldi", "", "mondo") + '<div id="rg-mo-caldi"><p class="caricamento">Caricamento…</p></div></section>' +
      '<section class="sezione" id="italia-e-mondo">' + intestazione("Italia e mondo", "Tutti gli altri titoli degli ultimi 7 giorni, dal più recente.", "mondo") + '<div id="rg-italia"><p class="caricamento">Caricamento…</p></div></section>';
  }

  // ---------------------------------------------------------- RADAR GIORNALISTICO
  var ESITI = { coincide: ["coincide", "Coincide con l'ultimo dato"], dato_precedente: ["precedente", "Coincide con un dato precedente"], coincide_ue: ["coincide", "Coincide con il dato UE"],
    diverso: ["controllare", "Da controllare"], non_confrontabile: ["neutro", "Non confrontabile"] };
  function unitaBreve(u) { return /%/.test(u) ? "%" : u === "punti base" ? " punti" : " " + u; }
  function testoConfronto(c) {
    var u = unitaBreve(c.unita), d = c.unita === "punti base" ? 0 : 1;
    var uff = esc(c.nome) + ", " + esc(periodo(c.periodo)) + ": " + numero(c.ultimo, d) + u;
    var dove = c.dove === "sommario" ? "Nel sommario dell'articolo" : "Nel titolo";
    var t = { coincide: dove + " " + numero(c.valore_titolo, d) + u + ". Ultimo dato ufficiale (" + uff + ").",
      dato_precedente: dove + " " + numero(c.valore_titolo, d) + u + ": è il dato di " + esc(periodo(c.periodo_trovato || "")) + ". L'ultimo è più recente (" + uff + ").",
      coincide_ue: dove + " " + numero(c.valore_titolo, d) + u + ": coincide con la media UE (" + esc(periodo(c.periodo_ue || "")) + "). Italia: " + uff + ".",
      diverso: dove + " " + numero(c.valore_titolo, d) + u + ". Ultimo dato ufficiale (" + uff + "). Non è detto che il titolo sbagli: può parlare di un'altra misura, di un altro periodo o di un altro territorio.",
      non_confrontabile: dove + " " + numero(c.valore_titolo, d) + u + ", ma " + esc(c.motivo || "non è confrontabile") + "." }[c.esito] || "";
    return t + (c.nota && c.esito !== "non_confrontabile" ? ' <span class="nota-misura">Attenzione: ' + esc(c.nota) + ".</span>" : "");
  }
  function fattoContesto(f) {
    var u = unitaBreve(f.unita), d = f.decimali;
    var t = "<b>" + esc(f.nome) + "</b>: " + numero(f.valore, d) + u + " (" + esc(periodo(f.periodo)) + ")";
    if (f.prima != null) {
      if (/%/.test(f.unita) || f.unita === "punti base") t += " · un anno prima " + numero(f.prima, d) + u;
      else t += " · un anno prima " + numero(f.prima, d) + u + " (" + (f.valore >= f.prima ? "+" : "−") + numero(Math.abs(100 * (f.valore / f.prima - 1)), 1) + "%)";
    }
    if (f.ue != null) t += " · media UE " + numero(f.ue, d) + u;
    return "<li>" + t + ' <span class="tipo">' + esc(f.fonte) + "</span></li>";
  }
  function oraRoma(s) { var d = new Date(s); return isNaN(d) ? "" : d.toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Rome" }); }
  function giornoRoma(s) { var d = new Date(s); return isNaN(d) ? "" : d.toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Rome" }); }
  function fattiTitolo(t, CONT) { var f = []; (t.temi || []).forEach(function (k) { (CONT[k] || []).forEach(function (x) { if (f.indexOf(x) < 0) f.push(x); }); }); return f; }
  function pillTemi(t, nomeTema) {
    return (t.temi || []).map(function (k) { return '<span class="pill neutro">' + esc(nomeTema[k] || k) + "</span>"; }).join(" ") +
      (t.dichiarazione ? ' <span class="pill dichiarazione">' + (t.chi ? "Dichiarazione: " + esc(t.chi) : "Contiene una dichiarazione") + "</span>" : "") +
      (t.altro_paese ? ' <span class="pill neutro">Altro paese</span>' : "");
  }
  // cabina del treno ad alta velocità (muso aerodinamico, colori M6)
  function rgCabina(dietro) {
    return '<svg class="rg-cab" width="150" height="78" viewBox="0 0 150 78" aria-hidden="true"' + (dietro ? ' style="transform:scaleX(-1)"' : "") + ">" +
      '<path d="M150 2H70C38 2 12 30 3 60Q0 74 14 76H150Z" fill="#FDFDFB" stroke="#9C9C96" stroke-width="2"/><path d="M64 8C44 10 28 24 18 38H72Z" fill="#1E2A2A"/>' +
      '<path d="M14 58H150V66H8Z" fill="#0F7A5F"/><path d="M6 66H150V76H14Q2 74 6 66Z" fill="#2B2B2B"/><path d="M30 49H150V52H24Z" fill="#FFC21A"/>' +
      '<rect x="92" y="14" width="40" height="15" rx="3" fill="#1E2A2A"/><circle cx="16" cy="60" r="3" fill="#FFE9A8"/>' +
      '<text x="112" y="46" font-family="Work Sans,sans-serif" font-size="13" font-weight="900" fill="#0F7A5F" text-anchor="middle"' + (dietro ? ' transform="translate(224 0) scale(-1 1)"' : "") + ">M6</text></svg>";
  }
  // i treni dei titoli: 2 treni (uno per binario, M6 - I e M6 - II) da lati alterni, 5 vagoni ciascuno; si fermano 5 secondi e ripartono con i titoli successivi.
  // Clic su un vagone: tutti i treni restano fermi, i vagoni vicini si scostano e sotto il binario si apre la scheda della notizia.
  function trenoRadar(box, lista, CONT, nomeTema, quanti) {
    if (!lista.length) { box.innerHTML = '<p class="avviso">Nessun titolo nelle ultime 24 ore: i treni ripartono con il prossimo aggiornamento.</p>'; return; }
    (box._timer || []).forEach(clearTimeout); box._timer = [];
    var fermo = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    var N = Math.max(1, Math.min(quanti || 2, Math.ceil(lista.length / 5))), SOSTA = 5000, VIAGGIO = 2200;
    var pos = 0, aperto = null, giro = 0;
    box.innerHTML = '<div class="rg-stazione">' + Array.apply(null, Array(N)).map(function (x, k) {
      return '<div class="rg-binario" data-k="' + k + '"><span class="rg-cartello">BINARIO M6 - ' + ["I", "II", "III"][k] + '</span><div class="rg-treno"></div></div>';
    }).join("") + '</div><div class="rg-comandi"><span class="rg-stato"></span></div>';
    var bin = [].slice.call(box.querySelectorAll(".rg-binario")), stato = box.querySelector(".rg-stato");
    var T = bin.map(function (b, k) { return { b: b, tr: b.querySelector(".rg-treno"), dir: k % 2 ? 1 : -1, gruppo: [] }; });
    function dopo(f, ms) { var t = setTimeout(f, ms); box._timer.push(t); return t; }
    function scala(t) { return Math.min(1, (t.b.clientWidth - 20) / (t.tr.scrollWidth || 1)); }
    function metti(t, x, anima) { if (!anima || fermo) t.tr.style.transition = "none"; t.tr.style.transform = "translateX(" + x + "px) scale(" + scala(t) + ")"; void t.tr.offsetWidth; t.tr.style.transition = ""; }
    function fuori(t, uscita) { var w = t.tr.scrollWidth * scala(t) + 30; return (t.dir < 0) === !uscita ? t.b.clientWidth + 20 : -w; }
    function carica(t) {
      t.gruppo = []; for (var r = 0; r < 5 && r < lista.length; r++) t.gruppo.push(lista[(pos + r) % lista.length]);
      pos = (pos + 5) % lista.length;
      t.tr.innerHTML = rgCabina(false) + t.gruppo.map(function (x, i) {
        return '<button type="button" class="rg-vagone" data-i="' + i + '" aria-label="' + esc(x.testata + ": " + x.titolo) + '"><span class="rg-dsp">' + esc(oraRoma(x.data) + " " + x.testata) + '</span><span class="rg-fin"></span><span class="rg-riga"></span><span class="rg-nr">' + (i + 1) + "</span></button>";
      }).join("") + rgCabina(true);
      t.tr.querySelectorAll(".rg-vagone").forEach(function (b) { b.addEventListener("click", function () { apri(t, +b.getAttribute("data-i")); }); });
    }
    function arriva() {
      if (aperto) return;
      T.forEach(function (t, k) { dopo(function () { carica(t); metti(t, fuori(t, false), false); metti(t, Math.max(10, (t.b.clientWidth - t.tr.scrollWidth * scala(t)) / 2), true); }, k * 500); });
      stato.textContent = lista.length > 5 * N ? "Ripartono tra 5 secondi con i titoli successivi · tocca un vagone per fermarli" : "Tocca un vagone per aprire la notizia";
      if (lista.length > 5 * N) dopo(parti, VIAGGIO + SOSTA + 500 * (N - 1));
    }
    function parti() { if (aperto) return; T.forEach(function (t, k) { dopo(function () { metti(t, fuori(t, true), true); }, k * 300); }); dopo(arriva, fermo ? 0 : VIAGGIO + 300 * N); }
    function apri(t, i) {
      chiudi(true);
      aperto = { t: t, i: i }; box._timer.forEach(clearTimeout); box._timer = [];
      box.classList.add("rg-aperto"); t.b.classList.add("rg-scelto");
      t.tr.querySelectorAll(".rg-vagone").forEach(function (b) { var j = +b.getAttribute("data-i"); b.classList.toggle("on", j === i); b.style.setProperty("--sposta", j < i ? "-18px" : j > i ? "18px" : "0px"); });
      stato.textContent = "Treni fermi finché la scheda è aperta";
      var x = t.gruppo[i], c = x.confronto, e = c ? ESITI[c.esito] || ESITI.non_confrontabile : null, f = fattiTitolo(x, CONT);
      var sk = document.createElement("div"); sk.className = "rg-scheda";
      sk.innerHTML = '<article class="rg-sk"><div class="rg-sk-testa"><span class="rg-targa"><i>M6</i>Binario ' + ["I", "II", "III"][T.indexOf(t)] + " · vagone " + (i + 1) + '</span><span class="rg-meta">' + esc(x.testata) + " · " + esc(giornoRoma(x.data)) + ", ore " + esc(oraRoma(x.data)) + "</span></div>" +
        '<h3 class="rg-sk-titolo">' + esc(x.titolo) + "</h3><div>" + pillTemi(x, nomeTema) + "</div>" +
        (c ? '<div class="radar-confronto esito-' + e[0] + '"><span class="pill ' + e[0] + '">' + esc(e[1]) + "</span> " + testoConfronto(c) + "</div>" : "") +
        (f.length ? '<div class="rg-dati"><b>I dati ufficiali su questo tema</b>' + (x.altro_paese ? '<p class="tipo">La notizia riguarda un altro paese: questi sono i dati dell\'Italia, per confronto.</p>' : "") + "<ul>" + f.slice(0, 3).map(fattoContesto).join("") + "</ul></div>" : "") +
        '<div class="rg-sk-testa"><a class="rg-vai" href="' + esc(x.link) + '" target="_blank" rel="noopener nofollow">Leggi l\'articolo su ' + esc(x.testata) + ' ↗</a><button type="button" class="rg-chiudi">Chiudi e fai ripartire</button></div></article>';
      t.b.insertAdjacentElement("afterend", sk);
      void sk.offsetWidth; sk.classList.add("su");
      sk.querySelector(".rg-chiudi").addEventListener("click", function () { chiudi(); });
    }
    function chiudi(senzaRipartire) {
      var sk = box.querySelector(".rg-scheda"); if (sk) sk.remove();
      box.classList.remove("rg-aperto"); bin.forEach(function (b) { b.classList.remove("rg-scelto"); });
      box.querySelectorAll(".rg-vagone").forEach(function (b) { b.classList.remove("on"); b.style.removeProperty("--sposta"); });
      var era = aperto; aperto = null;
      if (era && !senzaRipartire) { if (lista.length > 5 * N) parti(); else stato.textContent = "Tocca un vagone per aprire la notizia"; }
    }
    arriva();
  }
  // elenco dei titoli (Bologna, Italia e mondo) con filtri, raggruppati per giorno
  function elencoRadar(box, titoli, CONT, nomeTema, temi) {
    if (!box) return;
    var filtro = "tutti", quanti = 40;
    var presenti = temi.filter(function (tm) { return titoli.some(function (t) { return (t.temi || []).indexOf(tm.id) >= 0; }); }).slice(0, 8);
    box.innerHTML = '<div class="comandi-mappa radar-filtri"><button class="bottone-mappa attivo" data-f="tutti">Tutti (' + titoli.length + ')</button><button class="bottone-mappa" data-f="dichiarazioni">Dichiarazioni</button><button class="bottone-mappa" data-f="numeri">Con un numero</button>' +
      presenti.map(function (t) { return '<button class="bottone-mappa" data-f="t:' + esc(t.id) + '">' + esc(t.nome) + "</button>"; }).join("") + '</div><div class="rg-lista"></div>';
    function passa(t) {
      if (filtro === "tutti") return true;
      if (filtro === "numeri") return !!t.confronto;
      if (filtro === "dichiarazioni") return !!t.dichiarazione;
      return (t.temi || []).indexOf(filtro.slice(2)) >= 0;
    }
    function disegna() {
      var scelti = titoli.filter(passa), giorno = "", out = "";
      scelti.slice(0, quanti).forEach(function (t) {
        var g = giornoRoma(t.data);
        if (g !== giorno) { out += '<h4 class="radar-giorno">' + esc(g) + "</h4>"; giorno = g; }
        var c = t.confronto, e = c ? ESITI[c.esito] || ESITI.non_confrontabile : null, f = fattiTitolo(t, CONT);
        out += '<div class="radar-voce"><div class="radar-meta"><b>' + esc(t.testata) + "</b>" + (t.testate && t.testate.length > 1 ? " e altre" : "") + " · " + esc(oraRoma(t.data)) + " · " + pillTemi(t, nomeTema) + "</div>" +
          '<a class="radar-titolo" href="' + esc(t.link) + '" target="_blank" rel="noopener nofollow">' + esc(t.titolo) + "</a>" +
          (c ? '<div class="radar-confronto esito-' + e[0] + '"><span class="pill ' + e[0] + '">' + esc(e[1]) + "</span> " + testoConfronto(c) + "</div>" : "") +
          (f.length ? '<details class="radar-dati"><summary>' + (t.dichiarazione ? "Cosa dicono i dati ufficiali su questa affermazione" : "I dati ufficiali su questo tema") + "</summary>" +
            (t.altro_paese ? '<p class="tipo">La notizia riguarda un altro paese: questi sono i dati dell\'Italia, per confronto.</p>' : "") + "<ul>" + f.slice(0, 3).map(fattoContesto).join("") + "</ul></details>" :
            (t.temi || []).indexOf("comunali_bo") >= 0 ? '<p class="radar-link"><a href="elezioni.html#candidati">Candidati, partiti e dati del 2021 nella pagina Sindaco Bo. 2027 →</a></p>' : "") + "</div>";
      });
      if (!scelti.length) out = '<p class="avviso">Nessun titolo per questo filtro negli ultimi 7 giorni.</p>';
      if (scelti.length > quanti) out += '<button class="radar-altri">Mostra altri ' + Math.min(40, scelti.length - quanti) + " titoli (" + (scelti.length - quanti) + " in tutto)</button>";
      box.querySelector(".rg-lista").innerHTML = out;
      var b = box.querySelector(".radar-altri"); if (b) b.addEventListener("click", function () { quanti += 40; disegna(); });
    }
    box.querySelectorAll(".radar-filtri button").forEach(function (b) {
      b.addEventListener("click", function () {
        box.querySelectorAll(".radar-filtri button").forEach(function (x) { x.classList.remove("attivo"); });
        b.classList.add("attivo"); filtro = b.getAttribute("data-f"); quanti = 40; disegna();
      });
    });
    disegna();
  }
  // M6 Stampa: messaggio di benvenuto nella fermata «In evidenza oggi» come prima pagina di giornale che si apre
  var MSG_STAMPA = {
    tit: "Questa è la sezione Stampa!",
    testo: ["Qui trovi i titoli di 28 testate giornalistiche: otto italiane, dieci europee e dieci dal resto del mondo (l'elenco è nel bottone «Testate»). Abbiamo scelto testate accreditate e di accesso libero: siti e feed pubblici, senza abbonamento.",
      "I titoli delle testate estere vanno in Europa o in Mondo secondo dove ha sede la testata; se un titolo parla solo di paesi dell'altra area, passa lì. I titoli in inglese restano in lingua originale, con sotto la parola chiave tradotta.",
      "Si aggiornano ogni mattina e restano in linea per sette giorni: sono solo quelli che riguardano i temi dei dati raccolti nel sito o un tema caldo.",
      "Presto arriverà anche la sezione «Fact checking»: potrai caricare un articolo e i suoi numeri verranno confrontati con i dati delle altre stazioni della metro."],
    fine: "Intanto… scegli il tuo vagone!"
  };
  // elenco delle testate (stesso di scripts/radar.py, TESTATE e TESTATE_ESTERE), per il bottone «Testate» del messaggio
  var ELENCO_TESTATE = [
    ["Italia", [["ANSA", "https://www.ansa.it/"], ["Corriere della Sera", "https://www.corriere.it/"], ["la Repubblica", "https://www.repubblica.it/"], ["Il Sole 24 Ore", "https://www.ilsole24ore.com/"],
      ["La Stampa", "https://www.lastampa.it/"], ["Il Messaggero", "https://www.ilmessaggero.it/"], ["Il Fatto Quotidiano", "https://www.ilfattoquotidiano.it/"], ["il Resto del Carlino", "https://www.ilrestodelcarlino.it/"]]],
    ["Europa", [["Euronews (italiano)", "https://it.euronews.com/"], ["Eunews", "https://www.eunews.it/"], ["RFI (English)", "https://www.rfi.fr/en/"], ["Politico Europe", "https://www.politico.eu/"],
      ["Euractiv", "https://www.euractiv.com/"], ["DW", "https://www.dw.com/en/"], ["France 24", "https://www.france24.com/en/"], ["Le Monde (English)", "https://www.lemonde.fr/en/"],
      ["El País (English)", "https://english.elpais.com/"], ["The Guardian (Europa)", "https://www.theguardian.com/world/europe-news"]]],
    ["Mondo", [["BBC World", "https://www.bbc.com/news/world"], ["Sky News", "https://news.sky.com/world"], ["CNN International", "https://edition.cnn.com/world"], ["Al Jazeera English", "https://www.aljazeera.com/"],
      ["NPR", "https://www.npr.org/sections/world/"], ["The Guardian (Mondo)", "https://www.theguardian.com/world"], ["The Japan Times", "https://www.japantimes.co.jp/"], ["ABC Australia", "https://www.abc.net.au/news/world"],
      ["Africanews", "https://www.africanews.com/"], ["The Hindu", "https://www.thehindu.com/news/international/"]]]];
  function bottoneTestate() {
    return '<div class="m3-tst"><button type="button" class="m3-tst-b" aria-haspopup="true" aria-expanded="false">Testate <i aria-hidden="true">▾</i></button><div class="m3-tst-menu" role="menu">' +
      ELENCO_TESTATE.map(function (g) {
        return '<div class="m3-tst-g"><button type="button" class="m3-tst-area">' + esc(g[0]) + " <small>" + g[1].length + '</small><i aria-hidden="true">›</i></button><ul>' +
          g[1].map(function (t) { return '<li><a href="' + esc(t[1]) + '" target="_blank" rel="noopener">' + esc(t[0]) + "</a></li>"; }).join("") + "</ul></div>";
      }).join("") + "</div></div>";
  }
  function messaggioStampa(box) {
    if (!box) return;
    var M = MSG_STAMPA, fermo = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    box.className = "rg-msg";
    box.innerHTML = '<article class="m3-giornale' + (fermo ? "" : " apri") + '"><div class="m3-testata"><span>DataSubway · edizione del giorno</span><span>M6</span></div><div class="m3-riga"><h3 class="m3-tit">' + esc(M.tit) + '</h3>' + bottoneTestate() + '</div><div class="m3-col">' +
      M.testo.map(function (x) { return "<p>" + esc(x) + "</p>"; }).join("") + '</div><p class="m3-fine">' + esc(M.fine) + "</p></article>";
    // al tocco (telefono) si apre con un clic; col mouse basta passarci sopra
    var tb = box.querySelector(".m3-tst"), bb = box.querySelector(".m3-tst-b");
    bb.addEventListener("click", function () { var a = tb.classList.toggle("aperto"); bb.setAttribute("aria-expanded", a ? "true" : "false"); });
    tb.querySelectorAll(".m3-tst-g").forEach(function (g) {
      g.querySelector(".m3-tst-area").addEventListener("click", function () { tb.querySelectorAll(".m3-tst-g").forEach(function (x) { if (x !== g) x.classList.remove("aperto"); }); g.classList.toggle("aperto"); });
      g.addEventListener("mouseenter", function () { tb.querySelectorAll(".m3-tst-g").forEach(function (x) { x.classList.toggle("aperto", x === g); }); });
    });
    document.addEventListener("click", function (e) { if (!tb.contains(e.target)) { tb.classList.remove("aperto"); bb.setAttribute("aria-expanded", "false"); } });
  }
  // M6 Stampa, fermata Bologna: un titolo entra in un gruppo SOLO se nel titolo compare una delle parole del gruppo (o il tema del sito)
  var BO_CANDIDATI = [["Matteo Lepore", /lepore/i, "candidato dichiarato"], ["Elisabetta Gualmini", /gualmini/i, "candidata dichiarata"], ["Giovanni Favia", /favia/i, "candidato dichiarato"],
    ["Alberto Zanni", /zanni/i, "candidato dichiarato"], ["Luca Prodi", /luca prodi/i, "candidato dichiarato"], ["Elena Ugolini", /ugolini/i, "nome in discussione nel centrodestra"]];
  var BO_CALDI = [
    ["Tram", /\btram\b|tranvi/i, "bus"], ["Traffico", /traffic|ingorg|tangenziale|città 30|autovelox/i, "bus"], ["Cantieri", /cantier|lavori in corso|deviazion/i, "chiave"],
    ["Bus e Tper", /\bbus\b|autobus|\btper\b|filobus|navett/i, "bus"], ["Parcheggi", /parchegg|strisce blu/i, "mappa"], ["Bici e pedoni", /\bbici|ciclabil|monopattin|pedon/i, "mappa"],
    ["Treni e stazione", /stazione|\btren[io]\b|passante|aeroporto|people mover/i, "bus"], ["Sicurezza", /sicurezza|criminalit|rapin|furt[oi]|spaccio|aggre|accoltell/i, "sicurezza"],
    ["Casa e affitti", /affitt|case popolari|\bcasa\b|alloggi|studentat|sfratt/i, "casa"], ["Rifiuti e pulizia", /rifiut|raccolta differenziata|\bhera\b|degrado/i, "foglia"],
    ["Aria e clima", /smog|\baria\b|pm10|alluvion|maltempo|allerta/i, "foglia"], ["Scuole e nidi", /scuol|\bnid[io]\b|asil|refezione/i, "societa"]];
  var BO_M2 = [
    ["Società", /giovani|anzian|student|nascit|popolazione|famigli|scuol/i, ["natalita"]],
    ["Economia e casa", /affitt|\bcasa\b|lavor|stipend|turism|negoz|commerc|bilancio|bollett|reddit|povert|prezz/i, ["affitti", "case", "stipendi", "occupazione", "disoccupazione", "poverta", "pil", "inflazione", "inflazione_energia"]],
    ["Trasporti", /\btram\b|\bbus\b|autobus|\btper\b|traffic|parchegg|\bbici|stazione|\btren[io]\b|aeroporto|passante|cantier/i, []],
    ["Ambiente", /rifiut|smog|\baria\b|\bverde\b|alber|alluvion|clima|maltempo/i, []],
    ["Comunali 2027", /lepore|gualmini|favia|zanni|ugolini|comunali|candidat|sindaco|giunta|coalizion/i, ["comunali_bo"]]];
  // Italia: «Elezioni Gov. 2027» al posto di «Comunali 2027»; Europa e Mondo: senza elezioni
  var IE_M2 = BO_M2.slice(0, 4).concat([["Elezioni Gov. 2027", /elezioni politiche|politiche 2027|legge elettorale|premierato|campo largo|sondagg|elezioni 2027|voto 2027/i, []]]);
  // temi caldi di Italia ed Europa: un titolo entra SOLO se nel titolo c'è una di queste parole (stesse regole di scripts/radar.py, NAZIONALI)
  var IE_CALDI = [
    ["Armi e difesa", /\barm[ie]\b|riarm|difesa|militar|missil|\bnato\b|esercit|\bdron/i, "sicurezza"],
    ["Energia e bollette", /energi|bollett|\bgas\b|elettric|petroli|carburant|benzin|nucleare|rinnovabil/i, "fulmine"],
    ["Bruxelles e Strasburgo", /\bue\b|\bu\.e\.|commissione (europea|ue)|parlamento europeo|eurocamera|bruxelles|strasburgo|von der leyen|consiglio europeo|eurodeputat/i, "europa"],
    ["Manovra e tasse", /manovra|legge di bilancio|\btass[ae]\b|fisco|fiscal|irpef|\biva\b|cuneo|condono/i, "moneta"],
    ["Prezzi e carrello", /prezz|inflazion|carrello|rincar|carovita/i, "moneta"],
    ["Lavoro e salari", /salari|stipend|lavorator|occupazion|disoccup|sciopero|contratt/i, "grafico"],
    ["Pensioni", /pension/i, "societa"],
    ["Sanità", /sanit|ospedal|\bmedic|liste d.attesa|pronto soccorso/i, "societa"],
    ["Migranti", /migrant|sbarc|immigra|rimpatr|\bcpr\b|richiedent/i, "societa"],
    ["Tassi e BCE", /\bbce\b|tass[io] d.interesse|\btass[io]\b|lagarde|mutu/i, "moneta"],
    // Mondo: non c'è una sola banca centrale, quindi solo «Tassi d'interesse» (Fed, Banca del Giappone, BCE…)
    ["Tassi d'interesse", /tass[io] d.interesse|\btass[io]\b|banc[ah]e? central|\bfed\b|mutu/i, "moneta"]];
  // Europa: titoli (non su Bologna, non su altri paesi) che nominano l'Unione europea o le sue istituzioni; Italia: tutti gli altri
  var SU_EUROPA = /\bue\b|\bu\.e\.|europ|bruxelles|strasburgo|von der leyen|\bbce\b|eurozona|lagarde|eurodeputat|eurocamera/i;
  var IT_CALDI = ["Armi e difesa", "Energia e bollette", "Manovra e tasse", "Prezzi e carrello", "Lavoro e salari", "Pensioni", "Sanità", "Migranti", "Tassi e BCE"];
  var EU_CALDI = ["Bruxelles e Strasburgo", "Armi e difesa", "Energia e bollette", "Migranti", "Tassi e BCE", "Prezzi e carrello", "Lavoro e salari", "Sanità"];
  // testate estere (data/radar_estero.json): i temi arrivano già come chiavi da scripts/radar.py (CALDI_EN, ARGOMENTI_EN)
  var CHIAVE_CALDO = { armi: "Armi e difesa", energia: "Energia e bollette", ue: "Bruxelles e Strasburgo", manovra: "Manovra e tasse", prezzi: "Prezzi e carrello",
    lavoro: "Lavoro e salari", pensioni: "Pensioni", sanita: "Sanità", migranti: "Migranti", bce: "Tassi e BCE" };
  var CHIAVE_ARG = { societa: "Società", economia: "Economia e casa", trasporti: "Trasporti", ambiente: "Ambiente" };
  function nelGruppo(t, nome, rx, chiaviTemi) {
    if (t.area) return (t.caldi || []).some(function (k) { return CHIAVE_CALDO[k] === nome || (k === "bce" && nome === "Tassi d'interesse"); }) || (t.argomenti || []).some(function (k) { return CHIAVE_ARG[k] === nome; });
    return rx.test(t.titolo) || (t.temi || []).some(function (k) { return (chiaviTemi || []).indexOf(k) >= 0; });
  }
  function traduzione(t) { return t.parole && t.parole.length ? '<span class="pp-tr">EN · ' + t.parole.map(function (p) { return esc(p[0]) + " → " + esc(p[1]); }).join(", ") + "</span>" : ""; }
  function voceBreve(t, nomeTema, CONT) {
    var c = t.confronto, e = c ? ESITI[c.esito] || ESITI.non_confrontabile : null;
    return '<div class="radar-voce"><div class="radar-meta"><b>' + esc(t.testata) + "</b> · " + esc(giornoRoma(t.data)) + ", " + esc(oraRoma(t.data)) + "</div>" +
      '<a class="radar-titolo" href="' + esc(t.link) + '" target="_blank" rel="noopener nofollow">' + esc(t.titolo) + "</a>" +
      (c ? '<div class="radar-confronto esito-' + e[0] + '"><span class="pill ' + e[0] + '">' + esc(e[1]) + "</span> " + testoConfronto(c) + "</div>" : "") + "</div>";
  }
  function bolognaStampa(box, lista, CONT, nomeTema, temi, stile, area) {
    area = area || "bo";
    if (!box) return;
    var pre = ["", area + "-arg-", area + "-chi-", area + "-caldi-"][stile], CALDI = area === "it" ? IE_CALDI.filter(function (c) { return IT_CALDI.indexOf(c[0]) >= 0; }) : area === "eu" || area === "mo" ? (area === "eu" ? EU_CALDI : MO_CALDI).map(function (n) { return IE_CALDI.filter(function (c) { return c[0] === n; })[0]; }) : BO_CALDI,
      M2 = area === "it" ? IE_M2 : area === "bo" ? BO_M2 : BO_M2.slice(0, 4);
    var gruppi, testa = "";
    if (stile === 2) gruppi = BO_CANDIDATI.map(function (c) { return [c[0], lista.filter(function (t) { return c[1].test(t.titolo); }), c[2]]; });
    else if (stile === 3) gruppi = CALDI.map(function (c) { return [c[0], lista.filter(function (t) { return nelGruppo(t, c[0], c[1]); }), c[2]]; });
    else gruppi = M2.map(function (g) { return [g[0], lista.filter(function (t) { return nelGruppo(t, g[0], g[1], g[2]); })]; });
    var usati = {}; gruppi.forEach(function (g) { g[1].forEach(function (t) { usati[t.link] = 1; }); });
    var altri = lista.filter(function (t) { return !usati[t.link]; });
    if (stile !== 3) gruppi.push(["Altri titoli", altri, ""]);
    var luogo = { bo: "Bologna", it: "Italia", eu: "Europa", mo: "Mondo" }[area];
    var html = gruppi.map(function (g) { return primaPaginaBo(g, pre, stile, luogo, CALDI); }).join("");
    box.innerHTML = html;
    box.querySelectorAll(".pp-k").forEach(function (k) { k.addEventListener("click", function (ev) { if (ev.target.closest("a")) return; k.classList.toggle("girata"); }); });
  }
  // M6 · Bologna: una sotto fermata = la prima pagina di un giornale. I 5 titoli più recenti sono articoli che si girano
  // (sul retro testata, ora e link); gli altri li batte la telescrivente in fondo, così nessun titolo compare due volte.
  function primaPaginaBo(g, pre, stile, luogo, CALDI) {
    luogo = luogo || "Bologna"; CALDI = CALDI || BO_CALDI;
    var L = g[1], P = L.slice(0, 5), R = L.slice(5);
    var retro = function (t) { return '<div class="pp-re"><span class="pp-tes">' + esc(t.testata) + '</span><span class="pp-ora">' + esc(oraRoma(t.data)) + '</span><span class="pp-g">' + esc(giornoRoma(t.data)) + '</span><a href="' + esc(t.link) + '" target="_blank" rel="noopener nofollow">Leggi l\'articolo →</a></div>'; };
    var carta = function (t, cls, fronte) { return '<div class="pp-k ' + cls + '" tabindex="0"><div class="pp-in"><div class="pp-fa">' + fronte + '<span class="pp-giro" aria-hidden="true">↻ gira</span></div>' + retro(t) + "</div></div>"; };
    var nota = stile === 2 ? "Un titolo compare sotto un nome solo se il nome è scritto nel titolo. Contare i titoli non dice chi ha ragione: dice di chi scrivono i giornali questa settimana." :
      stile === 3 ? "Un titolo entra in questo tema solo se lo nomina. Parole cercate: " + String((CALDI.filter(function (c) { return c[0] === g[0]; })[0] || [0, ""])[1]).replace(/^\/|\/i$/g, "").replace(/\\b/g, "").replace(/\|/g, ", ") + "." + (luogo === "Europa" || luogo === "Mondo" ? " Per i titoli delle testate estere in inglese valgono le parole equivalenti in inglese: sotto ogni titolo c'è la parola trovata con la traduzione." : "") :
      "Un titolo può stare in più fermate. Entra in una fermata se ne nomina il tema o se il sito l'ha già collegato a un dato di quel gruppo.";
    var h = '<section class="bo-g" id="' + pre + slug(g[0]) + '"><h3 class="bo-g-tit"><span class="bo-pal">M6</span>' + esc(g[0]) + " <small>" + L.length + (L.length === 1 ? " titolo" : " titoli") + "</small></h3>" +
      '<div class="pp"><div class="pp-test"><div class="pp-riga"><span>Linea M6 · Stampa</span><span>' + (L[0] ? esc(giornoRoma(L[0].data)) : "") + '</span><span>Ultimi 7 giorni</span></div><h4>' + esc(luogo) + " · " + esc(g[0]) + "</h4>" + (stile === 2 ? presentaCandidato(g[0], g[2]) : "") + '<p class="pp-rass">LA RASSEGNA DEI TITOLI</p></div>';
    if (!L.length) h += '<p class="pp-vuoto">Nessun titolo questa settimana.</p>';
    else {
      h += carta(P[0], "pp-ap", '<span class="pp-occ">APERTURA</span><div class="pp-m">' + esc(P[0].testata) + " · " + esc(giornoRoma(P[0].data)) + ", " + esc(oraRoma(P[0].data)) + "</div><h5>" + esc(P[0].titolo) + "</h5>" + traduzione(P[0]));
      if (P.length > 1) h += '<div class="pp-cols">' + P.slice(1).map(function (t) { return carta(t, "", '<div class="pp-m">' + esc(t.testata) + "</div><h5>" + esc(t.titolo) + "</h5>" + traduzione(t)); }).join("") + "</div>";
      h += '<p class="pp-aiuto">Passa sopra a un articolo (o toccalo) per girarlo e leggerlo sul giornale.</p>';
    }
    // la telescrivente c'è sempre: scrive, una sotto l'altra, i titoli oltre i primi 5 (restano tutti); se non ce ne sono, tre puntini in attesa
    h += '<div class="pp-tel" data-tel="' + esc(JSON.stringify(R.map(function (t) { return [oraRoma(t.data) + " " + t.testata.toUpperCase(), t.titolo + (t.parole && t.parole.length ? "  (EN: " + t.parole.map(function (p) { return p[1]; }).join(", ") + ")" : ""), t.link]; }))) + '"><div class="pp-et"><span><i></i>TELESCRIVENTE · GLI ALTRI TITOLI</span><small>' + (R.length ? R.length + (R.length === 1 ? " titolo" : " titoli") : "in attesa di altri titoli") + '</small></div><div class="pp-sc">' + (R.length ? R.map(function () { return '<div class="pp-r" hidden></div>'; }).join("") : '<span class="pp-attesa" aria-label="in attesa"><i></i><i></i><i></i></span>') + "</div></div>";
    return h + '</div><p class="bo-nota">' + esc(nota) + "</p></section>";
  }
  var TIMER_TEL = [], CAND_INFO = {}, ESTERO = null;
  function presentaCandidato(nome, ruolo) {
    var c = CAND_INFO[nome];
    if (!c) return ruolo ? '<p class="pp-ruolo">' + esc(ruolo) + "</p>" : "";
    var loghi = c.sost.map(function (s) {
      var f = SIMBOLI_PARTITI[s.nome], dubbio = s.stato === "probabile", tit = s.nome + (dubbio ? " (probabile: non ancora formalizzato)" : "");
      return '<span class="pp-logo' + (dubbio ? " dubbio" : "") + '" title="' + esc(tit) + '">' + (f ? [].concat(f).map(function (x) { return '<img src="' + esc(x) + '" alt="' + esc(s.nome) + '" loading="lazy">'; }).join("") : "<b>" + esc(s.nome) + "</b>") + (dubbio ? "<small>probabile</small>" : "") + "</span>";
    }).join("");
    var agg = CAND_INFO._agg ? new Date(CAND_INFO._agg).toLocaleDateString("it-IT", { day: "numeric", month: "long", year: "numeric" }) : "";
    return '<div class="pp-pres"><p class="pp-som">' + esc(c.chi) + '</p><div class="pp-meta"><span class="pp-stato' + (c.att ? " att" : "") + '"><i></i>' + esc(c.stato) + "</span>" + (loghi ? '<span class="pp-sost">' + loghi + "</span>" : "") + "</div>" +
      (c.nota ? '<p class="pp-nota">' + esc(c.nota) + "</p>" : "") +
      (c.fonti.length ? '<p class="pp-fonti">Fonti: ' + c.fonti.map(function (f) { return '<a href="' + esc(f.url) + '" target="_blank" rel="noopener nofollow">' + esc(f.testata) + "</a>"; }).join(" · ") + (agg ? " <span>· aggiornato al " + esc(agg) + "</span>" : "") + "</p>" : "") + "</div>";
  }
  function avviaTelescriventi() {
    TIMER_TEL.forEach(clearTimeout); TIMER_TEL = [];
    var ridotto = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.querySelectorAll(".pp-tel").forEach(function (el) {
      var g = el.closest(".bo-g"), s = el.closest(".sezione");
      if ((g && g.style.display === "none") || (s && s.hidden)) return;
      var R = []; try { R = JSON.parse(el.getAttribute("data-tel")); } catch (e) { return; }
      var righe = el.querySelectorAll(".pp-r"), k = 0;
      var fatta = function (r) { return '<span class="h">» ' + esc(r[0]) + " — </span>" + esc(r[1]) + ' <a href="' + esc(r[2]) + '" target="_blank" rel="noopener nofollow">[leggi]</a>'; };
      if (ridotto) { R.forEach(function (r, i) { righe[i].hidden = false; righe[i].innerHTML = fatta(r); }); return; }
      var una = function () {
        if (k >= R.length) return;
        var r = R[k], el2 = righe[k], pre = '<span class="h">» ' + esc(r[0]) + " — </span>", p = 0;
        el2.hidden = false;
        (function batti() {
          p += 2;
          if (p >= r[1].length) { el2.innerHTML = fatta(r); k++; TIMER_TEL.push(setTimeout(una, 450)); return; }
          el2.innerHTML = pre + esc(r[1].slice(0, p)) + '<span class="pp-cur"></span>';
          TIMER_TEL.push(setTimeout(batti, 30));
        })();
      };
      TIMER_TEL.push(setTimeout(una, 900));
    });
  }
  function suBologna(t) { return !!t.bologna || (t.temi || []).indexOf("comunali_bo") >= 0 || /\/bologna\/|bologna\.repubblica\.it|corrieredibologna/.test(t.link || ""); }
  function avviaVerifica() {
    var hGr = decodeURIComponent((location.hash || window.ANTEPRIMA_HASH || "").slice(1));
    var padre = /^bo-arg-/.test(hGr) ? "bologna" : /^bo-chi-/.test(hGr) ? "bologna-chi-parla" : /^bo-caldi-/.test(hGr) ? "bologna-temi-caldi" :
      /^it-arg-/.test(hGr) ? "italia-argomento" : /^it-caldi-/.test(hGr) ? "italia-temi-caldi" : /^eu-arg-/.test(hGr) ? "europa-argomento" : /^eu-caldi-/.test(hGr) ? "europa-temi-caldi" : /^mo-arg-/.test(hGr) ? "mondo" : /^mo-caldi-/.test(hGr) ? "mondo-temi-caldi" : "in-evidenza";
    unaSezione(padre);
    messaggioStampa(document.getElementById("rg-msg"));
    var ev = document.getElementById("rg-evidenza");
    if (!ev) return;
    fetch("data/manuale.json", { cache: "no-cache" }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }).then(function (M) {
      // presentazioni dei candidati (Chi parla): schede di data/manuale.json, con le loro fonti
      var e27 = (M && M.elezioni_2027) || {}; CAND_INFO = {}; CAND_INFO._agg = e27.aggiornato || "";
      (e27.candidati || []).forEach(function (c) { CAND_INFO[c.nome] = { chi: c.chi, stato: "Candidato dichiarato" + (c.dal ? " dal " + c.dal : ""), att: false, nota: c.nota || "", sost: c.sostegni || [], fonti: c.fonti || [] }; });
      (e27.in_discussione || []).forEach(function (g) { (g.nomi || []).forEach(function (n) { if (n.chi) CAND_INFO[n.nome] = { chi: n.chi, stato: "Nome in discussione: nessuna candidatura annunciata", att: true, nota: n.dettaglio || "", sost: [], fonti: n.fonti || [] }; }); });
      // testate europee e del mondo (file a parte): se manca, le fermate restano con i soli titoli italiani
      return fetch("data/radar_estero.json", { cache: "no-cache" }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
    }).then(function (E) {
      ESTERO = E;
      return fetch("data/radar.json", { cache: "no-cache" });
    }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (R) {
      var temi = R.temi || [], CONT = R.contesto || {}, nomeTema = {};
      temi.forEach(function (t) { nomeTema[t.id] = t.nome; });
      var gen = new Date(R.generato || Date.now()).getTime();
      var sett = (R.titoli || []).filter(function (t) { return new Date(t.data).getTime() >= gen - 7 * 864e5; })
        .sort(function (a, b) { return a.data < b.data ? 1 : -1; });
      var oggi = sett.filter(function (t) { return new Date(t.data).getTime() >= gen - 864e5; }).slice(0, 30);
      if (!document.getElementById("in-evidenza").hidden) trenoRadar(ev, oggi, CONT, nomeTema, 2);
      var boLista = sett.filter(suBologna);
      bolognaStampa(document.getElementById("rg-bologna"), boLista, CONT, nomeTema, temi, 1);
      bolognaStampa(document.getElementById("rg-bologna-chi"), boLista, CONT, nomeTema, temi, 2);
      bolognaStampa(document.getElementById("rg-bologna-caldi"), boLista, CONT, nomeTema, temi, 3);
      var ieLista = sett.filter(function (t) { return !suBologna(t) && !t.altro_paese; }), moLista = sett.filter(function (t) { return !suBologna(t) && t.altro_paese; });
      var itLista = ieLista.filter(function (t) { return !SU_EUROPA.test(t.titolo); }), euLista = ieLista.filter(function (t) { return SU_EUROPA.test(t.titolo); });
      var est = ((ESTERO && ESTERO.titoli) || []).filter(function (t) { return new Date(t.data).getTime() >= gen - 7 * 864e5; });
      var piuRecenti = function (a, b) { return a.data < b.data ? 1 : -1; };
      euLista = euLista.concat(est.filter(function (t) { return t.area === "europa"; })).sort(piuRecenti);
      moLista = moLista.concat(est.filter(function (t) { return t.area === "mondo"; })).sort(piuRecenti);
      bolognaStampa(document.getElementById("rg-it"), itLista, CONT, nomeTema, temi, 1, "it");
      bolognaStampa(document.getElementById("rg-it-caldi"), itLista, CONT, nomeTema, temi, 3, "it");
      bolognaStampa(document.getElementById("rg-eu"), euLista, CONT, nomeTema, temi, 1, "eu");
      bolognaStampa(document.getElementById("rg-eu-caldi"), euLista, CONT, nomeTema, temi, 3, "eu");
      bolognaStampa(document.getElementById("rg-mo"), moLista, CONT, nomeTema, temi, 1, "mo");
      bolognaStampa(document.getElementById("rg-mo-caldi"), moLista, CONT, nomeTema, temi, 3, "mo");
      // una fermata alla volta: nella sezione si vede solo l'argomento scelto (se si arriva dalla macro fermata, il primo)
      [["rg-bologna", "bo-arg-"], ["rg-bologna-chi", "bo-chi-"], ["rg-bologna-caldi", "bo-caldi-"], ["rg-it", "it-arg-"], ["rg-it-caldi", "it-caldi-"], ["rg-eu", "eu-arg-"], ["rg-eu-caldi", "eu-caldi-"], ["rg-mo", "mo-arg-"], ["rg-mo-caldi", "mo-caldi-"]].forEach(function (p) {
        var bx = document.getElementById(p[0]); if (!bx) return;
        var tutti = [].filter.call(bx.querySelectorAll("[id]"), function (e) { return e.id.indexOf(p[1]) === 0; });
        var scelto = tutti.filter(function (e) { return e.id === hGr; })[0] || tutti[0];
        tutti.forEach(function (e) { e.style.display = e === scelto ? "" : "none"; });
        [].forEach.call(bx.querySelectorAll(".bo-altri"), function (e) { e.style.display = "none"; });
        if (scelto && !document.getElementById(hGr)) { var r0 = scelto.querySelector(".bo-r"); if (r0 && !r0.disabled) r0.click(); }
      });
      avviaTelescriventi();
      var gr = padre !== "in-evidenza" && document.getElementById(hGr);
      if (gr) { var r = gr.querySelector(".bo-r"); if (r && !r.disabled) r.click(); setTimeout(function () { gr.scrollIntoView({ block: "start" }); }, 50); }
      var it = document.getElementById("rg-italia");
      elencoRadar(it, sett.filter(function (t) { return !suBologna(t); }), CONT, nomeTema, temi);
      var max = Math.max.apply(null, temi.map(function (t) { return t.ultimi_7; }).concat([1]));
      it.insertAdjacentHTML("beforeend", '<h3 class="sottotitolo-tabella">Di cosa si parla negli ultimi 7 giorni</h3><div class="barre radar-temi">' +
        temi.filter(function (t) { return t.ultimi_7 > 0; }).slice(0, 10).map(function (t) {
          return '<div class="barra-riga"><span class="barra-nome"><a href="' + esc(t.pagina) + '">' + esc(t.nome) + '</a></span><span class="barra-traccia"><i style="width:' + (100 * t.ultimi_7 / max).toFixed(1) + '%"></i></span><span class="barra-val">' + t.ultimi_7 + "</span></div>";
        }).join("") + '</div><p class="periodo">Conta i titoli, non gli articoli letti: dice di cosa scrivono le testate, non quanto è importante un tema.</p>' +
        '<div class="solo-esperto"><h3 class="sottotitolo-tabella">Stato delle testate</h3><div class="tabella-scorre"><table class="tabella"><thead><tr><th>Testata</th><th>Stato</th><th>Titoli letti</th><th>Feed usati</th></tr></thead><tbody>' +
        Object.keys(R.testate || {}).map(function (n) { var s = R.testate[n]; return "<tr><td>" + esc(n) + "</td><td>" + (s.stato === "ok" ? "leggibile" : "non leggibile") + "</td><td>" + (s.titoli || 0) + "</td><td>" + (s.feed || []).map(function (u) { return '<a href="' + esc(u) + '" target="_blank" rel="noopener nofollow">' + esc(u.replace(/^https?:\/\//, "").slice(0, 50)) + "</a>"; }).join("<br>") + "</td></tr>"; }).join("") +
        '</tbody></table></div></div><p class="fonte-riga">Aggiornato il ' + esc(dataIt(String(R.generato || "").slice(0, 10))) + ". " + esc(R.regole || "") + " Bologna: titoli segnati come Bologna, sulle comunali 2027 o dalla cronaca di Bologna del Carlino.</p>");
    }).catch(function () { ev.innerHTML = '<p class="avviso">La pagina Stampa non è disponibile in questo momento: riprova più tardi.</p>'; });
  }

  // ---------------------------------------------------------- CHI DECIDE
  var LIVELLI = [
    { nome: "Comune", chi: "Sindaco, Giunta e Consiglio comunale (a Bologna anche i 6 Quartieri)", cosa: ["Trasporto pubblico urbano (con Città metropolitana e Regione)", "Raccolta rifiuti e pulizia (nell'ambito regionale)", "Nidi e scuole dell'infanzia comunali, servizi sociali", "Urbanistica: dove e quanto si costruisce", "Strade comunali, viabilità, limiti di velocità urbani", "Polizia locale: traffico, commercio, regolamenti comunali", "Case popolari (con ACER), cultura, sport, verde"], tasse: "IMU, TARI (rifiuti), addizionale comunale IRPEF entro i limiti di legge, imposta di soggiorno", non: "Non comanda Polizia di Stato e Carabinieri, non gestisce ospedali, non decide tasse nazionali, pensioni o regole del lavoro." },
    { nome: "Città metropolitana", chi: "Sindaco metropolitano (è il sindaco di Bologna) e Consiglio metropolitano", cosa: ["Strade provinciali", "Edifici delle scuole superiori", "Pianificazione del territorio e della mobilità dell'area metropolitana"], tasse: "Alcuni tributi minori (es. su assicurazione auto e trascrizioni)", non: "Ha competenze limitate: molte scelte restano a Comuni e Regione." },
    { nome: "Regione", chi: "Presidente, Giunta e Assemblea legislativa regionale", cosa: ["Sanità: ospedali, aziende sanitarie, prevenzione, liste d'attesa", "Treni regionali e finanziamento del trasporto pubblico locale", "Formazione professionale e centri per l'impiego", "Programmazione su ambiente e qualità dell'aria, politiche per la casa"], tasse: "Addizionale regionale IRPEF e IRAP, entro i limiti di legge; bollo auto", non: "Non decide pensioni, IRPEF nazionale, scuola statale, ordine pubblico." },
    { nome: "Stato", chi: "Governo e Parlamento", cosa: ["Fisco nazionale: IRPEF, IVA, accise", "Pensioni, sussidi e regole del lavoro", "Ordine pubblico: Polizia di Stato, Carabinieri; giustizia", "Scuola statale e università", "Livelli essenziali e fondo per la sanità", "Immigrazione, difesa, politica estera", "Bilancio dello Stato: deficit e debito"], tasse: "IRPEF, IVA, IRES, accise e la maggior parte delle entrate", non: "Deve rispettare la Costituzione e le regole europee di bilancio; non decide i tassi d'interesse." },
    { nome: "Unione europea", chi: "Commissione, Parlamento europeo e Consiglio (i governi)", cosa: ["Regole di bilancio per gli Stati", "Mercato unico e concorrenza, commercio con l'estero", "Fondi europei (es. PNRR, fondi di coesione), agricoltura", "Norme su ambiente e consumatori"], tasse: "Nessuna tassa diretta sui cittadini; regole comuni su IVA", non: "Non decide pensioni, scuola, sanità." },
    { nome: "BCE", chi: "Banca centrale europea (indipendente dai governi)", cosa: ["Tassi d'interesse dell'area euro", "Obiettivo: inflazione al 2% nel medio periodo", "Vigilanza sulle grandi banche"], tasse: "Nessuna", non: "Non prende ordini dai governi e non decide spesa o tasse." }
  ];
  function paginaChiDecide() {
    var html = '<h1 class="titolo-pagina">Chi decide cosa</h1><p class="intro-pagina">Prima di giudicare una promessa o una critica, la domanda da fare è: chi ha davvero il potere di cambiare questa cosa? Qui sotto i livelli di governo, dal più vicino al più lontano. È una sintesi: le competenze reali sono spesso condivise tra più livelli.</p>';
    html += '<div class="livelli">' + LIVELLI.map(function (l) {
      return '<article class="livello-scheda"><h2>' + esc(l.nome) + '</h2><p class="periodo">' + esc(l.chi) + "</p><h3>Decide o gestisce</h3><ul>" +
        l.cosa.map(function (c) { return "<li>" + esc(c) + "</li>"; }).join("") + "</ul><h3>Tasse</h3><p>" + esc(l.tasse) + '</p><p class="non"><b>Cosa non può fare</b> ' + esc(l.non) + "</p></article>";
    }).join("") + "</div>";
    var righe = (DATI.indicatori || []).filter(function (i) { return i.chi_decide && !i.nascosto; }).map(function (i) {
      return '<tr><td><a href="' + ("italia.html#" + slug(i.sezione)) + '">' + esc(i.titolo) + "</a></td><td><b>" + esc(i.chi_decide.chi) + "</b></td><td>" + esc(i.chi_decide.testo) + "</td></tr>";
    }).join("");
    html += '<section class="sezione">' + intestazione("Gli indicatori del sito: chi ci può fare qualcosa", "La leva principale per ogni dato. Lo trovi anche in fondo a ogni scheda.", "bilancia") +
      '<div class="tabella-scorre"><table class="tabella"><thead><tr><th>Dato</th><th>Chi decide</th><th>Perché</th></tr></thead><tbody>' + righe + "</tbody></table></div></section>";
    html += '<section class="sezione">' + intestazione("Tre esempi di promesse", "Come usare questa pagina quando senti una promessa elettorale.", "voto") +
      '<div class="esempi"><div><b>«Abbasseremo le bollette»</b> detto da un candidato sindaco: i prezzi dell\'energia dipendono dai mercati e dalle tasse nazionali. Il Comune può aiutare le famiglie in difficoltà con i servizi sociali, non abbassare le bollette di tutti.</div>' +
      '<div><b>«Più sicurezza: più agenti in strada»</b>: polizia e carabinieri dipendono dal Ministero dell\'Interno. Il sindaco può chiederli al Governo e potenziare la Polizia locale, che però ha compiti diversi.</div>' +
      '<div><b>«Più nidi e meno liste d\'attesa»</b>: qui il Comune ha la leva vera. La domanda giusta diventa: quanto costa e con quali fondi?</div></div></section>';
    html += collegati([["elezioni.html#candidati", "Sindaco Bo. 2027", "voto", "le promesse a confronto"], ["italia.html", "Italia", "italia", ""]]);
    return html;
  }

  // ---------------------------------------------------------- BOLOGNA
  function barre(per) {
    var voci = Object.keys(per).map(function (k) { return [k, per[k]]; }).sort(function (a, b) { return b[1] - a[1]; });
    var max = Math.max.apply(null, voci.map(function (v) { return v[1]; }));
    return '<div class="barre">' + voci.map(function (v) {
      return '<div class="barra"><span class="barra-nome">' + esc(v[0]) + '</span><span class="barra-traccia"><span style="width:' + (100 * v[1] / max).toFixed(1) + '%"></span></span><span class="barra-valore">' + numero(v[1], 0) + "</span></div>";
    }).join("") + "</div>";
  }
  function serieSemplice(serie, titolo) {
    return grafico({ titolo: titolo, decimali: 0, serie: { BO: serie } });
  }
  var MISURE = {
    residenti: ["Residenti", "", 0],
    stranieri: ["Residenti stranieri", "%", 1],
    over65: ["Over 65", "%", 1],
    under15: ["Under 15", "%", 1],
    under18: ["Minorenni (under 18)", "%", 1],
    abitazioni: ["Abitazioni", "", 0],
    res_abit: ["Residenti per abitazione", "", 2],
    reddito_medio: ["Reddito medio per contribuente (area statistica)", " euro", 0],
    reddito_mediano: ["Reddito mediano (area statistica)", " euro", 0],
    idise: ["Indice di disagio sociale IDISE (area statistica)", "", 1]
  };
  function rigaBologna(righe, col) {
    var t = { quartiere: "Bologna (totale e media)", totale: true, residenti: 0 };
    righe.forEach(function (r) { t.residenti += r.residenti || 0; });
    col.forEach(function (m) {
      if (m === "abitazioni") { t.abitazioni = righe.reduce(function (a, r) { return a + (r.abitazioni || 0); }, 0); return; }
      if (m === "res_abit") { if (t.abitazioni) t.res_abit = t.residenti / t.abitazioni; return; }
      var n = righe.reduce(function (a, r) { return a + (r[m + "_n"] || 0); }, 0);
      if (n && t.residenti) { t[m + "_n"] = n; t[m] = 100 * n / t.residenti; }
    });
    return t;
  }
  function righeQuartieri() {
    var b = DATI.bologna || {}, pop = b.popolazione || {}, ab = b.abitazioni || {};
    var righe = (pop.zone && pop.zone.livelli && pop.zone.livelli.quartieri) ? pop.zone.livelli.quartieri.map(function (r) { return Object.assign({}, r); }) :
      Object.keys(pop.per_quartiere || {}).map(function (k) { return { quartiere: k, residenti: pop.per_quartiere[k] }; });
    if (ab.per_quartiere) {
      Object.keys(ab.per_quartiere).forEach(function (k) {
        var r = righe.filter(function (x) { return simile(slug(x.quartiere), slug(k)); })[0];
        if (!r) { r = { quartiere: k }; righe.push(r); }
        r.abitazioni = ab.per_quartiere[k];
        if (r.residenti) r.res_abit = r.residenti / r.abitazioni;
      });
    }
    return righe;
  }
  // ---------------------------------------------------------- BOLOGNA: schede delle fermate (dati in DATI.bologna.schede)
  ICONE.bus = '<rect x="4" y="3" width="16" height="14" rx="2"/><path d="M4 11h16"/><path d="M8 17v3M16 17v3"/>';
  var SEZIONI_BO = [
    ["popolazione", "Popolazione", "societa", "Quanti siamo e come cambiamo: serie Eurostat dal 1991, con le altre grandi città italiane.", "nuova"],
    ["nascite-e-morti", "Nascite e morti", "societa", "Nati e morti ogni 1000 abitanti, confrontati con le grandi città.", "nuova"],
    ["residenti", "Residenti per quartiere", "citta", "Quante persone vivono in ogni quartiere, per età e cittadinanza.", "vecchia"],
    ["redditi", "Redditi", "moneta", "Il reddito dichiarato dai contribuenti di Bologna, dal 2009.", "nuova"],
    ["lavoro-e-prezzi", "Lavoro e prezzi", "lavoro", "Posti di lavoro, disoccupazione e inflazione in città.", "nuova"],
    ["abitazioni", "Casa", "casa", "Quante abitazioni ci sono in ogni quartiere e quanti residenti per abitazione.", "vecchia"],
    ["turismo", "Turismo", "citta", "Le notti passate dai turisti negli alberghi e nelle altre strutture.", "nuova"],
    ["trasporto-pubblico", "Trasporto pubblico", "bus", "Viaggi e chilometri dei bus urbani, bike sharing.", "nuova"],
    ["auto-e-strade", "Auto e strade", "sicurezza", "Auto per abitante, incidenti, feriti e morti sulle strade.", "nuova"],
    ["rifiuti", "Rifiuti", "foglia", "Raccolta differenziata e rifiuti per abitante.", "nuova"],
    ["clima", "Clima", "foglia", "La temperatura media di ogni anno a Bologna.", "nuova"],
    ["quartieri", "Mappa dei quartieri", "mappa", "Quartieri, zone e aree statistiche sulla mappa: scegli cosa colorare e clicca per i dettagli.", "vecchia"]
  ];
  var ALIAS_BO = { incidenti: "auto-e-strade" };
  var DEF_BO = {
    residenti: "Sono le persone che hanno la residenza nel Comune di Bologna, cioè sono iscritte all'anagrafe comunale. Non comprende chi vive in città senza la residenza, per esempio molti studenti fuori sede.",
    variazione_residenti: "È la variazione percentuale dei residenti rispetto a un anno prima. Conta ogni cambiamento, qualunque sia il motivo: nascite e morti, chi arriva e chi se ne va, aggiornamenti dell'anagrafe.",
    stranieri: "È la quota di residenti che non hanno la cittadinanza italiana, sul totale dei residenti. Chi è nato all'estero ma è diventato cittadino italiano non è contato.",
    eta_mediana: "L'età mediana divide i residenti in due metà uguali: metà ha meno anni di questo valore, metà ne ha di più.",
    natalita: "Il tasso di natalità è il numero di bambini nati vivi in un anno ogni 1000 residenti.",
    mortalita: "Il tasso di mortalità è il numero di morti in un anno ogni 1000 residenti. Dipende molto dall'età della popolazione: una città con più anziani ha più morti a parità di salute.",
    reddito_medio: "È il reddito imponibile Irpef medio per contribuente: la somma dei redditi dichiarati su cui si calcola l'imposta, divisa per il numero di chi presenta la dichiarazione. Non è il reddito delle famiglie e non comprende i redditi esenti.",
    disoccupazione: "Il tasso di disoccupazione è la quota di disoccupati sulle forze di lavoro, cioè su chi lavora più chi cerca lavoro, tra i residenti della città.",
    posti_lavoro: "Sono i posti di lavoro che si trovano in città, contati dove si lavora e non dove si abita: comprendono anche chi viene a lavorare a Bologna da fuori.",
    inflazione: "È la variazione dei prezzi al consumo rispetto allo stesso mese dell'anno prima, misurata sui prezzi rilevati a Bologna (indice per l'intera collettività). Accanto c'è lo stesso dato per l'Italia.",
    pernottamenti: "Sono le notti passate dai turisti in alberghi, B&B, campeggi e altre strutture ricettive della città in un anno. Gli affitti brevi non registrati come strutture ricettive possono mancare.",
    validazioni_bus: "Sono le validazioni dei biglietti e degli abbonamenti sui bus della rete urbana di Bologna in un anno: ogni volta che un titolo di viaggio viene timbrato o letto a bordo.",
    km_bus: "Sono i chilometri percorsi in un anno dai bus della rete urbana di Bologna. Misurano quanto servizio viene offerto.",
    bike_sharing: "È il numero di noleggi del servizio di biciclette condivise (muscolari ed elettriche) in un anno.",
    auto: "È il numero di automobili private registrate ogni 1000 residenti.",
    morti_strade: "È il numero di persone morte in incidenti stradali in città in un anno, ogni 10.000 residenti.",
    incidenti: "Sono gli incidenti stradali con feriti o morti rilevati in città in un anno, sommati su tutte le zone.",
    feriti_strade: "Sono le persone ferite negli incidenti stradali rilevati in città in un anno.",
    differenziata: "È la quota dei rifiuti urbani raccolti in modo separato (carta, plastica, vetro, organico e altri) sul totale dei rifiuti urbani raccolti.",
    rifiuti_abitante: "Sono i chilogrammi di rifiuti urbani raccolti in un anno, divisi per gli abitanti.",
    temperatura: "È la media delle temperature medie giornaliere dell'anno, misurate a Bologna."
  };
  function unitaBo(s) { return s.unita === "%" ? "%" : ""; }
  function nBo(s, v) { return numero(v, s.decimali) + (s.unita === "%" ? "%" : s.unita === "°C" ? " °C" : s.unita === "euro" ? " euro" : ""); }
  function classificaBo(s) {
    var c = s.citta, nomi = Object.keys(c.valori).sort(function (a, b) { return c.valori[b].v - c.valori[a].v; });
    var vals = nomi.map(function (n) { return c.valori[n].v; }), lo = Math.min(0, Math.min.apply(null, vals)), hi = Math.max(0, Math.max.apply(null, vals));
    if (hi === lo) hi = lo + 1;
    var X = function (v) { return (v - lo) / (hi - lo) * 100; }, u = unitaBo(s);
    return '<div class="g-titolo">Classifica delle grandi città <span>' + esc(periodo(c.anno)) + "</span></div>" +
      '<div class="classifica cl-bo">' + nomi.map(function (n, i) {
        var x = c.valori[n], v = x.v, a = X(Math.min(v, 0)), w = Math.abs(X(v) - X(0));
        return '<div class="cl-riga' + (n === "Bologna" ? " bo" : "") + (x.allargata ? " all" : "") + (v < 0 ? " neg" : "") + '"><span class="cl-pos">' + (i + 1) + '</span><span class="cl-nome">' + esc(n) + (x.allargata ? "*" : "") + '</span><span class="cl-bar">' +
          '<i class="cl-zero" style="left:' + X(0).toFixed(1) + '%"></i>' + (c.mediana != null ? '<i class="cl-cento" style="left:' + X(c.mediana).toFixed(1) + '%"></i>' : "") +
          '<b style="left:' + a.toFixed(1) + "%;width:" + Math.max(w, 0.5).toFixed(1) + '%"></b></span><span class="cl-val">' + numero(v, s.decimali) + u + "</span></div>";
      }).join("") + "</div>" +
      '<p class="g-nota">' + (c.mediana != null ? "La linea gialla è la mediana delle " + c.n_mediana + " città misurate sul Comune (" + nBo(s, c.mediana) + "), calcolata dal sito. " : "") +
      (nomi.some(function (n) { return c.valori[n].allargata; }) ? "* Area urbana allargata (greater city): la città più i comuni attorno. Non conta nella mediana e non compare negli anni in cui i suoi confini cambiano." : "") + "</p>";
  }
  function schedaBologna(s) {
    var serie = s.serie || [], ult = serie[serie.length - 1];
    if (!ult) return "";
    var t = ult[0], v = ult[1], prima = trova(serie, annoPrima(t)), u = unitaBo(s), dec = s.decimali;
    var unitaLunga = s.unita && s.unita !== "%" ? s.unita : "";
    var terzo = null, frasi = [];
    frasi.push((/-/.test(t) ? "A " : "Nel ") + periodo(t) + " il valore è " + nBo(s, v) + (unitaLunga && s.unita !== "euro" && s.unita !== "°C" ? " (" + unitaLunga + ")" : "") + ".");
    if (prima) frasi.push("Un anno prima era " + nBo(s, prima[1]) + ": il valore è " + (v > prima[1] ? "salito" : v < prima[1] ? "sceso" : "uguale") + (v !== prima[1] ? " di " + nBo(s, Math.abs(v - prima[1])).replace("%", " punti") : "") + ".");
    if (s.citta && s.citta.mediana != null && s.citta.anno === t) {
      var m = s.citta.mediana, d = v - m;
      terzo = { chi: "Mediana grandi città", quando: periodo(s.citta.anno) + ", calcolata dal sito", v: m, cls: "ue" };
      frasi.push("La mediana delle " + s.citta.n_mediana + " grandi città misurate sul Comune è " + nBo(s, m) + ": il valore di Bologna è " + (Math.abs(d) < Math.pow(10, -dec) / 2 ? "uguale." : "più " + (d > 0 ? "alto" : "basso") + " di " + numero(Math.abs(d), dec) + (u ? " punti." : ".")));
    }
    if (s.italia) {
      var it = trova(s.italia, t);
      if (it) { terzo = { chi: "Italia", quando: "stesso mese", v: it[1], cls: "ue" }; frasi.push("In Italia, nello stesso mese, era " + nBo(s, it[1]) + "."); }
    }
    var cfr = barreConfronto([{ chi: "Bologna", quando: periodo(t), v: v, cls: "it" },
      prima ? { chi: "Bologna, un anno prima", quando: periodo(prima[0]), v: prima[1], cls: "prima" } : null, terzo], dec, u);
    var f = s.fonte || {};
    var fonte = '<div class="fonte">Fonte: <a href="' + esc(f.url || "") + '">' + esc(f.nome || "") + ", tabella " + esc(f.tabella || "") + "</a>" + (f.codice ? ", indicatore " + esc(f.codice) + ", città Bologna (IT009C)" : "") +
      (f.api ? '<span class="solo-esperto-inline"> · <a href="' + esc(f.api) + '">Interrogazione esatta (JSON)</a></span>' : "") + "</div>";
    var righe = serie.slice(-6).reverse().map(function (r) { return "<tr><td>" + esc(periodo(r[0])) + "</td><td>" + numero(r[1], dec) + u + "</td></tr>"; }).join("");
    var pq = s.per_quartiere && Object.keys(s.per_quartiere.valori || {}).length ? '<div class="g-titolo">Per quartiere <span>' + esc(s.per_quartiere.anno) + "</span></div>" +
      '<div class="barre">' + Object.keys(s.per_quartiere.valori).sort(function (a, b) { return s.per_quartiere.valori[b] - s.per_quartiere.valori[a]; }).map(function (k) {
        var x = s.per_quartiere.valori[k];
        return '<div class="barra"><span class="barra-nome">' + esc(k) + '</span><span class="barra-traccia"><span style="width:' + Math.max(0, Math.min(100, x)).toFixed(1) + '%"></span></span><span class="barra-valore">' + numero(x, 1) + "%</span></div>";
      }).join("") + "</div>" : "";
    return '<article class="scheda" id="' + esc(s.id) + '"><h3>' + esc(s.titolo) + "</h3>" +
      (s.stato === "non_aggiornato" ? '<div><span class="etichetta">Non aggiornato</span> <span class="periodo">la fonte oggi non ha risposto: è il dato dell\'ultimo scarico riuscito</span></div>' : "") +
      '<div class="' + clsValore(numero(v, dec)) + '">' + led(numero(v, dec)) + (u ? '<span class="pc">' + u + "</span>" : "") + (unitaLunga ? "<small>" + esc(unitaLunga) + "</small>" : "") + "</div>" +
      '<div class="periodo">' + esc(periodo(t)) + "</div>" +
      (DEF_BO[s.id] ? '<p class="definizione"><b>Che cos\'è</b> ' + esc(DEF_BO[s.id]) + "</p>" : "") +
      cfr + periodoSchema(serie, dec, u, t) + pq + (s.citta ? classificaBo(s) : "") +
      '<div class="come lettura"><b>Come leggerlo</b><ul>' + frasi.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul></div>" +
      '<div class="solo-esperto esperto-blocco"><div class="esperto-etichetta">Per esperti</div>' +
      (serie.length > 2 ? '<div class="g-titolo">La serie storica <span>' + esc(periodo(serie[0][0])) + " → " + esc(periodo(t)) + "</span></div>" + grafico({ titolo: s.titolo, decimali: dec, serie: { BO: serie }, principale: "BO", nomi: { BO: "Bologna" } }) : "") +
      '<div class="dettagli">' + (s.nota ? '<p class="nota-dati"><b>I dati</b> ' + esc(s.nota) + "</p>" : "") +
      '<p class="nota-dati"><b>Periodo</b> ' + serie.length + " dati da " + esc(periodo(serie[0][0])) + " a " + esc(periodo(t)) + (serie.length && /^\d{4}$/.test(serie[0][0]) && (+t - +serie[0][0] + 1) > serie.length ? ": alcuni anni mancano nella fonte." : ".") + "</p>" +
      "<table><tr><th>Ultimi valori, Bologna</th><th></th></tr>" + righe + "</table></div></div>" + fonte + "</article>";
  }
  function sezioneSchedeBo(nome) {
    var lista = ((DATI.bologna || {}).schede || []).filter(function (s) { return s.sezione === nome && s.serie && s.serie.length; });
    if (!lista.length) return '<p class="avviso">I dati di questa fermata arriveranno da soli con il prossimo aggiornamento automatico (ogni notte).</p>';
    return '<div class="griglia">' + lista.map(schedaBologna).join("") + "</div>";
  }

  function paginaBologna() {
    var b = DATI.bologna || {};
    var pop = b.popolazione || {};
    var zone = pop.zone || null;
    var html = "";

    var misure = ["residenti"].concat((zone && zone.misure) || []).concat(b.abitazioni && b.abitazioni.per_quartiere ? ["abitazioni", "res_abit"] : []);
    var hasZone = !!(zone && zone.livelli && zone.livelli.zone);
    var rq = righeQuartieri();
    var SOTTO = SEZIONI_BO;
    var scelta = decodeURIComponent((location.hash || "").slice(1));
    scelta = ALIAS_BO[scelta] || scelta;
    var att = SOTTO.filter(function (x) { return x[0] === scelta; })[0] || SOTTO[0];
    var tabSchede = '<div class="schede-argomento" role="tablist" aria-label="Argomenti">' + SOTTO.map(function (x) {
      return '<a role="tab" href="#' + x[0] + '" aria-selected="' + (x === att) + '">' + icona(x[2]) + esc(x[1]) + "</a>";
    }).join("") + "</div>";
    var testaPagina = '<h1 class="titolo-pagina">Bologna</h1><p class="intro-pagina">La città nei numeri ufficiali: Eurostat (statistiche delle città), Comune e Città metropolitana di Bologna. Ogni scheda dice da dove viene il dato e che periodo copre.</p>' + tabSchede;
    if (att[4] === "nuova" && att[0] !== "auto-e-strade") html += '<section class="sezione pannello">' + intestazione(att[1], att[3], att[2]) + sezioneSchedeBo(att[1]) + "</section>";
    var colonnePop = ["stranieri", "over65", "under15", "under18"];
    var colonneAbit = ["abitazioni", "res_abit"];
    var tabella = function (righe, conZona, scelte) {
        var col = misure.filter(function (m) { return m !== "residenti" && scelte.indexOf(m) >= 0; });
        var cz = conZona ? col.filter(function (m) { return m !== "abitazioni" && m !== "res_abit"; }) : col;
        return '<div class="tabella-scorre"><table class="tabella"><thead><tr><th>Quartiere</th>' + (conZona ? "<th>Zona</th>" : "") + "<th>Residenti</th>" +
          cz.map(function (m) { return "<th>" + esc(MISURE[m][0]) + "</th>"; }).join("") + "</tr></thead><tbody>" +
          righe.concat(conZona ? [] : [rigaBologna(righe, cz)]).map(function (r) { return "<tr" + (r.totale ? ' class="riga-totale"' : "") + "><td>" + esc(r.quartiere) + "</td>" + (conZona ? "<td>" + esc(r.zona) + "</td>" : "") + "<td>" + (r.residenti != null ? numero(r.residenti, 0) : "–") + "</td>" +
            cz.map(function (m) {
              if (r[m] == null) return "<td>–</td>";
              if (MISURE[m][1] !== "%") return "<td>" + numero(r[m], MISURE[m][2]) + "</td>";
              return "<td>" + numero(r[m], 1) + "%" + (r[m + "_n"] != null ? '<small class="conteggio">' + numero(r[m + "_n"], 0) + " persone</small>" : "") + "</td>";
            }).join("") + "</tr>"; }).join("") + "</tbody></table></div>";
      };
    var fontePop = '<div class="fonte">Fonte: <a href="' + esc(pop.url) + '">Comune di Bologna, open data</a></div>';
    var ab = b.abitazioni || {};
    if (att[0] === "residenti") {
    html += '<section class="sezione pannello">' + intestazione("Residenti per quartiere", att[3], "citta");
    if (pop.serie_totale) {
      var ult = pop.serie_totale[pop.serie_totale.length - 1];
      var storica = pop.serie_storica || { serie: pop.serie_totale, url: pop.url };
      var primo = storica.serie[0];
      html += '<div class="griglia"><article class="scheda"><h3>Residenti nel Comune</h3>' + (pop.stato === "non_aggiornato" ? '<div><span class="etichetta">Non aggiornato</span></div>' : "") +
        '<div class="valore">' + numero(ult[1], 0) + '</div><div class="periodo">' + esc(ult[0]) + "</div>" +
        (storica.serie.length > 1 ? '<p class="frase">Nel ' + esc(primo[0]) + " erano " + numero(primo[1], 0) + ".</p>" : "") +
        '<p class="come"><b>Come leggerlo</b>Sono i residenti registrati all\'anagrafe. Bologna vive anche di chi non vi risiede: studenti fuori sede e pendolari usano la città ogni giorno senza comparire qui.</p>' +
        (storica.serie.length > 1 ? '<div class="solo-esperto">' + serieSemplice(storica.serie, "Residenti a Bologna") + "</div>" : "") +
        '<div class="dettagli solo-esperto">Campi usati: ' + esc(JSON.stringify(pop.campi_usati || {})) + ". Il totale è controllato: deve risultare tra 330mila e 450mila e coincidere con la somma dei quartieri." +
        (pop.serie_storica ? ' Serie storica da un\'altra tabella del Comune: <a href="' + esc(pop.serie_storica.url) + '">fonte</a>.' : "") + "</div>" +
        '<div class="fonte">Fonte: <a href="' + esc(pop.url) + '">Comune di Bologna, open data</a></div></article>' +
        '<article class="scheda"><h3>Residenti per quartiere</h3><div class="periodo">' + esc(pop.anno) + "</div>" + barre(pop.per_quartiere) +
        '<div class="fonte">Fonte: <a href="' + esc(pop.url) + '">Comune di Bologna, open data</a></div></article></div>';
    } else {
      html += '<p class="avviso">I dati sui residenti non sono ancora disponibili: il collegamento al portale del Comune è in verifica.</p>' +
        '<div class="dettagli solo-esperto avviso-tecnico">' + esc((pop.note || []).join(" · ")) + "</div>";
    }
      if (rq.length) {
        html += '<h3 class="sottotitolo-tabella">Quartieri a confronto</h3>' + tabella(rq, false, colonnePop) +
          (hasZone ? '<div class="solo-esperto"><h3 class="sottotitolo-tabella">Zone</h3>' + tabella(zone.livelli.zone, true, colonnePop) + "</div>" : "") +
          '<p class="come"><b>Come leggerlo</b>Dati ' + esc(pop.anno) + '. Stranieri: residenti senza cittadinanza italiana (chi l\'ha acquisita conta come italiano). Over 65, under 15 e under 18: quota sulla popolazione residente. In modalità Esperto trovi la tabella per zona. Gli stessi dati sono colorati sulla mappa in «Quartieri e zone».</p>' + fontePop;
      }
      html += "</section>";
    }
    if (att[0] === "quartieri") {
    html += '<section class="sezione pannello">' + intestazione("Mappa dei quartieri", att[3], "mappa") +
      '<div id="mappa-bologna" class="mappa-regioni mappa-bo"><p class="caricamento">Caricamento della mappa…</p></div>';

      html += "</section>";
    }
    if (att[0] === "abitazioni") {
      html += '<section class="sezione pannello">' + intestazione("Casa", att[3], "casa");
      if (ab.per_quartiere && rq.length) {
        var tot = rq.reduce(function (t, r) { return t + (r.abitazioni || 0); }, 0);
        html += '<div class="griglia"><article class="scheda"><h3>Abitazioni nel Comune</h3><div class="valore">' + numero(ab.totale || tot, 0) + '</div><div class="periodo">' + esc(dataIt(ab.data || "")) + "</div>" +
          '<p class="frase">Unità immobiliari a uso abitativo registrate dal Comune.</p>' +
          '<div class="fonte">Fonte: <a href="' + esc(ab.url || pop.url) + '">Comune di Bologna, patrimonio abitativo</a></div></article>' +
          '<article class="scheda"><h3>Abitazioni per quartiere</h3><div class="periodo">' + esc(dataIt(ab.data || "")) + "</div>" + barre(ab.per_quartiere) +
          '<div class="fonte">Fonte: <a href="' + esc(ab.url || pop.url) + '">Comune di Bologna, patrimonio abitativo</a></div></article></div>' +
          '<h3 class="sottotitolo-tabella">Abitazioni e residenti</h3>' + tabella(rq, false, colonneAbit) +
          '<p class="come"><b>Come leggerlo</b>«Residenti per abitazione» divide i residenti del quartiere per le abitazioni registrate: è un indicatore approssimato, perché conta anche le case vuote, quelle affittate a studenti non residenti e quelle usate come affitti brevi.</p>';
      } else {
        html += '<p class="avviso">I dati sulle abitazioni non sono disponibili in questo aggiornamento.</p>';
      }
      html += "</section>";
    }
    if (att[0] === "auto-e-strade") {
      html += '<section class="sezione pannello">' + intestazione(att[1], att[3], att[2]) + sezioneSchedeBo(att[1]) + "</section>";
    var man = (DATI.manuale && DATI.manuale.bologna) || [];
    if (man.length) {
      html += '<section class="sezione pannello">' + intestazione("Sicurezza stradale", "Dati inseriti a mano da documenti ufficiali, con data di verifica.", "sicurezza") +
        '<div class="griglia">' + man.map(schedaManuale).join("") + "</div></section>";
    }
      if (!man.length) html += '<p class="avviso">Nessun dato disponibile.</p>';
    }
    html += collegati([["italia.html#casa", "Casa", "casa", ""], ["verifica.html#bologna", "Stampa", "torri", "le notizie su Bologna"], ["elezioni.html#candidati", "Sindaco Bo. 2027", "voto", ""], ["chi-decide.html", "Chi decide cosa", "bilancia", "cosa può fare il Comune"]]);
    return testaPagina + html;
  }

  function scalaColori(vals, scala) {
    var min = Math.min.apply(null, vals), max = Math.max.apply(null, vals);
    return { min: min, max: max, colore: function (v) {
      if (v == null || !vals.length) return "#C9D2DC";
      var i = max === min ? Math.floor(scala.length / 2) : Math.min(scala.length - 1, Math.floor(scala.length * (v - min) / (max - min + 1e-9)));
      return scala[i];
    } };
  }

  // Mappa di Bologna: stesso motore della mappa delle regioni (mappaInterattiva), confini disegnati dal sito
  // a partire dalle 90 aree statistiche del Comune. Due livelli: quartieri (6) e aree statistiche (90).
  function avviaMappaBologna() {
    var box = document.getElementById("mappa-bologna"); if (!box) return;
    fetch("data/quartieri.geojson", { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (gj) { disegnaBologna(box, gj, "quartieri"); })
      .catch(function () { box.innerHTML = '<p class="avviso">I confini delle aree statistiche non sono ancora disponibili: la mappa si completerà da sola al prossimo aggiornamento.</p>'; });
  }
  function disegnaBologna(box, gj, livello) {
    var b = DATI.bologna || {}, pop = b.popolazione || {}, AS = b.aree_statistiche || {}, aree = AS.aree || {}, info = AS.info || {};
    var feats = (gj.features || []).filter(function (f) { return f.geometry; });
    var k = Math.cos(44.5 * Math.PI / 180), minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
    var giro = function (c, f) { if (typeof c[0] === "number") f(c); else c.forEach(function (x) { giro(x, f); }); };
    feats.forEach(function (ft) { giro(ft.geometry.coordinates, function (p) { var x = p[0] * k, y = -p[1]; if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }); });
    var W = 520, sc = W / (maxX - minX), H = Math.round((maxY - minY) * sc);
    var P = function (p) { return [((p[0] * k - minX) * sc).toFixed(1), ((-p[1] - minY) * sc).toFixed(1)]; };
    var percorso = function (g) { var poli = g.type === "Polygon" ? [g.coordinates] : g.coordinates, d = ""; poli.forEach(function (pol) { pol.forEach(function (an) { d += "M" + an.map(function (p) { return P(p).join(","); }).join("L") + "Z"; }); }); return d; };
    var fonteCom = function (url, cosa) { return 'Fonte: <a href="' + esc(url || "") + '">Comune di Bologna, open data</a>' + (cosa ? ", " + esc(cosa) : "") + ". Confini: aree statistiche del Comune, disegnate dal sito."; };
    var ind = [], gruppi = [], nomi = {}, forme;
    if (livello === "quartieri") {
      var rq = righeQuartieri(), tot = rigaBologna(rq, ["stranieri", "over65", "under15", "under18", "abitazioni", "res_abit"]);
      var cod = function (q) { var r = rq.filter(function (x) { return simile(slug(x.quartiere), slug(q || "")); })[0]; return r ? r.quartiere : null; };
      forme = feats.map(function (f) { var c = cod(f.properties.quartiere_dati || f.properties.nome); return { c: c || "?", d: percorso(f.geometry), attiva: !!c }; });
      rq.forEach(function (r) { nomi[r.quartiere] = r.quartiere; });
      var perQ = function (m) { var v = {}; rq.forEach(function (r) { if (r[m] != null) v[r.quartiere] = [pop.anno || "", r[m]]; }); return v; };
      var def = [["residenti", "Residenti", "persone che hanno la residenza nel quartiere", 0, ""], ["stranieri", "Residenti stranieri", "quota di residenti senza cittadinanza italiana", 1, "%"],
        ["under18", "Minorenni (under 18)", "quota di residenti con meno di 18 anni", 1, "%"], ["over65", "Over 65", "quota di residenti con 65 anni o più", 1, "%"],
        ["abitazioni", "Abitazioni", "unità immobiliari a uso abitativo registrate dal Comune", 0, ""], ["res_abit", "Residenti per abitazione", "residenti divisi per le abitazioni registrate (indicatore approssimato: conta anche case vuote e affittate a non residenti)", 2, ""]];
      def.forEach(function (x) {
        var v = perQ(x[0]); if (!Object.keys(v).length) return;
        ind.push({ id: x[0], titolo: x[1], frase: x[2], dec: x[3], unita: x[4], periodo: pop.anno || "", valori: v,
          rif: tot[x[0]] != null && x[0] !== "residenti" && x[0] !== "abitazioni" ? [["Bologna", tot[x[0]], "ita"]] : [],
          fonteHtml: fonteCom(x[0] === "abitazioni" || x[0] === "res_abit" ? (b.abitazioni || {}).url : pop.url, x[0] === "abitazioni" ? "patrimonio abitativo" : "anagrafe") });
      });
      var dif = ((b.schede || []).filter(function (s) { return s.id === "differenziata"; })[0]) || null;
      if (dif && dif.per_quartiere) {
        var vd = {}; Object.keys(dif.per_quartiere.valori).forEach(function (q) { var c = cod(q); if (c) vd[c] = [dif.per_quartiere.anno, dif.per_quartiere.valori[q]]; });
        var ud = dif.serie[dif.serie.length - 1];
        if (Object.keys(vd).length) ind.push({ id: "differenziata", titolo: "Raccolta differenziata", frase: "quota dei rifiuti urbani raccolti in modo separato", dec: 1, unita: "%", periodo: dif.per_quartiere.anno, valori: vd,
          rif: [["Bologna", ud[1], "ita"]], nota: "Il gestore pubblica anche il «centro storico» come zona a sé: non è un quartiere e qui non compare.", fonteHtml: fonteCom(dif.fonte.url, "indicatori raccolta differenziata (dati HERA)") });
      }
      var pos = {}; ind.forEach(function (x, i) { pos[x.id] = i; });
      gruppi = [["Persone", ["residenti", "stranieri", "under18", "over65"]], ["Casa", ["abitazioni", "res_abit"]], ["Ambiente", ["differenziata"]]]
        .map(function (g) { return [g[0], g[1].filter(function (id) { return id in pos; }).map(function (id) { return pos[id]; })]; }).filter(function (g) { return g[1].length; });
    } else {
      forme = feats.map(function (f) { var c = String(f.properties.area || ""); return { c: c, d: percorso(f.geometry), attiva: !!aree[c] }; });
      Object.keys(aree).forEach(function (c) { var n = aree[c].nome || c; nomi[c] = n === n.toUpperCase() ? n.toLowerCase().replace(/(^|[\s'(-])\S/g, function (x) { return x.toUpperCase(); }) : n; });
      var rm = ((b.schede || []).filter(function (s) { return s.id === "reddito_medio"; })[0]) || null;
      var def2 = [["reddito_medio", "Reddito medio per contribuente", "reddito imponibile Irpef diviso per il numero di contribuenti dell'area", 0, "euro", "Redditi", "redditi per area statistica"],
        ["reddito_mediano", "Reddito mediano", "reddito imponibile che divide a metà i contribuenti residenti nell'area: metà dichiara meno, metà di più", 0, "euro", "Redditi", "reddito mediano per area statistica"],
        ["idise", "Indice di disagio sociale (IDISE)", "indice calcolato dal Comune su più indicatori (lavoro, istruzione, famiglia, reddito): più è alto, più l'area è in difficoltà rispetto alla media della città", 1, "", "Disagio sociale", "IDISE per area statistica"]];
      def2.forEach(function (x) {
        var v = {}, i = info[x[0]] || {}; Object.keys(aree).forEach(function (c) { if (aree[c][x[0]] != null) v[c] = [i.anno || "", aree[c][x[0]]]; });
        if (!Object.keys(v).length) return;
        var rif = x[0] === "reddito_medio" && rm ? (function () { var r = trova(rm.serie, i.anno); return r ? [["Bologna", r[1], "ita"]] : []; })() : [];
        ind.push({ id: x[0], titolo: x[1], frase: x[2], dec: x[3], unita: x[4], periodo: i.anno || "", valori: v, rif: rif, fonteHtml: fonteCom(i.url, x[6]), grp: x[5] });
      });
      var gg = {}; ind.forEach(function (x, i) { (gg[x.grp] = gg[x.grp] || []).push(i); });
      gruppi = Object.keys(gg).map(function (g) { return [g, gg[g]]; });
    }
    var bo = P(BOLOGNA_LL);
    box.innerHTML = "";
    var interr = document.createElement("div");
    interr.className = "interruttore piccolo bo-livello"; interr.setAttribute("role", "group"); interr.setAttribute("aria-label", "Livello della mappa");
    interr.innerHTML = '<button type="button" data-l="quartieri" aria-pressed="' + (livello === "quartieri") + '">Quartieri (6)</button><button type="button" data-l="aree" aria-pressed="' + (livello === "aree") + '">Aree statistiche (90)</button>';
    var corpo = document.createElement("div");
    box.appendChild(interr); box.appendChild(corpo);
    [].forEach.call(interr.querySelectorAll("button"), function (x) { x.addEventListener("click", function () { if (x.getAttribute("data-l") !== livello) disegnaBologna(box, gj, x.getAttribute("data-l")); }); });
    if (!ind.length) { corpo.innerHTML = '<p class="avviso">I dati per questo livello arriveranno da soli con il prossimo aggiornamento automatico.</p>'; return; }
    mappaInterattiva(corpo, {
      forme: forme, viewBox: "-6 -6 " + (W + 12) + " " + (H + 12), W: W, H: H,
      extra: '<g class="citta" aria-hidden="true"><g class="cit forte"><circle cx="' + bo[0] + '" cy="' + bo[1] + '" r="4"/></g></g>',
      pal: ["#FBE3E6", "#F4B3BC", "#E57A89", "#D2435A", "#A80F2A"],
      nomi: nomi, area: livello === "quartieri" ? "quartiere" : "area statistica", aree: livello === "quartieri" ? "i quartieri" : "le aree statistiche",
      unArea: livello === "quartieri" ? "un quartiere" : "un'area statistica", tabellaTit: livello === "quartieri" ? "i quartieri" : "le aree statistiche",
      notaTutti: ind.length + " indicatori del Comune di Bologna" + (livello === "aree" ? " per area statistica" : " per quartiere"), linea: "M2", gruppi: gruppi, ind: ind
    });
    corpo.classList.toggle("liv-quartieri", livello === "quartieri");
  }

  // ---------------------------------------------------------- EUROPA
  var NOMI_UE = { AT: "Austria", BE: "Belgio", BG: "Bulgaria", CY: "Cipro", CZ: "Cechia", DE: "Germania", DK: "Danimarca", EE: "Estonia", EL: "Grecia", ES: "Spagna", FI: "Finlandia", FR: "Francia", HR: "Croazia", HU: "Ungheria", IE: "Irlanda", IT: "Italia", LT: "Lituania", LU: "Lussemburgo", LV: "Lettonia", MT: "Malta", NL: "Paesi Bassi", PL: "Polonia", PT: "Portogallo", RO: "Romania", SE: "Svezia", SI: "Slovenia", SK: "Slovacchia", EU27_2020: "Media UE" };
  // Chi decide, a livello europeo e nazionale (sintesi semplificata: molte competenze sono condivise)
  var CHI_UE = {
    inflazione: ["BCE e Stati", "Per i paesi dell'euro la politica monetaria (i tassi d'interesse) la decide la BCE; gli altri paesi UE hanno la propria banca centrale. IVA e accise le decide ogni Stato, dentro regole comuni UE."],
    inflazione_fondo: ["BCE e Stati", "Per i paesi dell'euro conta la politica monetaria della BCE; gli altri paesi hanno la propria banca centrale. Salari e costi delle imprese si formano in ogni paese."],
    inflazione_alimentari: ["Mercati e Stati", "I prezzi agricoli sono in parte internazionali; l'UE ha una politica agricola comune (PAC). L'IVA sugli alimentari la decide ogni Stato, dentro regole comuni."],
    inflazione_energia: ["Mercati e Stati", "I prezzi all'ingrosso di gas e petrolio sono internazionali. L'UE fissa le regole del mercato dell'energia; accise, IVA e aiuti sulle bollette li decide ogni Stato."],
    prezzo_luce: ["Mercati e Stati", "Il mercato all'ingrosso dell'elettricità ha regole europee; tasse, oneri e aiuti in bolletta li decide ogni Stato."],
    prezzo_gas: ["Mercati e Stati", "Il gas si compra su mercati internazionali; l'UE fissa regole comuni e obiettivi di stoccaggio. Tasse e aiuti li decide ogni Stato."],
    reddito_mediano: ["Stati e mercato", "I redditi dipendono da lavoro, pensioni e trasferimenti: tasse e sussidi li decide ogni Stato. L'UE fissa obiettivi comuni sulla povertà e finanzia programmi sociali."],
    stipendio_netto: ["Imprese, sindacati e Stati", "I salari si contrattano in ogni paese; tasse e contributi li decide ogni Stato. L'UE ha una direttiva sui salari minimi adeguati."],
    risparmio_famiglie: ["Famiglie", "Sono scelte delle famiglie; incidono i tassi d'interesse (BCE per i paesi dell'euro) e il fisco di ogni Stato."],
    prezzi_case: ["Stati, enti locali e BCE", "Urbanistica, fisco sulla casa ed edilizia pubblica sono decisi da ogni Stato e dai suoi enti locali; nei paesi dell'euro i tassi della BCE incidono sui mutui."],
    affitti: ["Stati ed enti locali", "Regole sugli affitti, fisco ed edilizia pubblica sono decisi da ogni Stato e dai suoi enti locali."],
    pil_trimestre: ["Nessuno da solo", "Dipende da imprese, famiglie e commercio mondiale. Ogni Stato con tasse e spesa; l'UE con il mercato unico, regole di bilancio comuni e fondi come quelli per la ripresa."],
    pil_anno: ["Nessuno da solo", "Dipende da imprese, famiglie e commercio mondiale. Ogni Stato con tasse e spesa; l'UE con il mercato unico, regole di bilancio comuni e fondi come quelli per la ripresa."],
    pil_pro_capite: ["Nessuno da solo", "Riflette decenni di scelte e di andamento economico di ogni paese, non un singolo governo."],
    fiducia_consumatori: ["Nessuno", "È un'opinione delle famiglie raccolta con un sondaggio: nessuno la decide direttamente."],
    disoccupazione: ["Stati", "Regole del lavoro, sussidi e centri per l'impiego li decide ogni Stato. L'UE coordina le politiche e le finanzia in parte (Fondo sociale europeo)."],
    disoccupazione_giovani: ["Stati", "Scuola, formazione e regole del lavoro li decide ogni Stato. L'UE coordina e finanzia programmi per i giovani."],
    occupazione: ["Stati", "Regole del lavoro, fisco e servizi come i nidi li decide ogni Stato. L'UE si è data un obiettivo comune: 78% di occupati tra 20 e 64 anni entro il 2030."],
    neet: ["Stati", "Scuola, formazione e lavoro li decide ogni Stato. L'UE si è data un obiettivo comune: meno del 9% di NEET entro il 2030."],
    debito: ["Stati, con regole UE", "Ogni Stato decide entrate e spese; l'UE fissa regole comuni di bilancio (soglie di riferimento: 3% del PIL per il deficit, 60% per il debito) e ne controlla il rispetto."],
    deficit: ["Stati, con regole UE", "Ogni Stato decide entrate e spese; l'UE fissa regole comuni di bilancio (soglie di riferimento: 3% del PIL per il deficit, 60% per il debito) e ne controlla il rispetto."],
    btp10: ["Mercati", "Lo decidono i mercati, in base ai tassi della banca centrale e a quanto considerano rischioso prestare a ogni Stato."],
    natalita: ["Stati", "Servizi per l'infanzia, congedi e aiuti alle famiglie li decide ogni Stato."],
    mortalita: ["Stati", "La sanità la organizza ogni Stato; l'UE ha competenze limitate."],
    speranza_vita: ["Stati", "La sanità la organizza ogni Stato; l'UE ha competenze limitate."],
    poverta: ["Stati, con obiettivi UE", "Pensioni, sussidi e tasse li decide ogni Stato. L'UE si è data l'obiettivo di ridurre di 15 milioni le persone a rischio di povertà o esclusione entro il 2030."],
    gini: ["Stati", "Tasse, pensioni e sussidi, che riducono le differenze tra i redditi, li decide ogni Stato."],
    omicidi: ["Stati", "Polizia e giustizia sono di ogni Stato; l'UE coordina la cooperazione tra le polizie (Europol)."],
    mix_energia: ["Stati, con obiettivi UE", "Ogni Stato sceglie da quali fonti prendere l'energia; l'UE fissa obiettivi comuni su rinnovabili ed emissioni e le regole del mercato."],
    produzione_energia: ["Stati, con obiettivi UE", "Ogni Stato decide quali fonti sviluppare in casa; l'UE fissa obiettivi comuni e regole del mercato."],
    rinnovabili: ["Stati, con obiettivi UE", "L'UE si è data l'obiettivo del 42,5% di rinnovabili sui consumi entro il 2030; ogni Stato decide come arrivarci."],
    rinnovabili_elettricita: ["Stati, con obiettivi UE", "Ogni Stato autorizza e incentiva gli impianti; l'UE fissa obiettivi comuni sulle rinnovabili."],
    dipendenza_energetica: ["Stati e UE", "Ogni Stato sceglie fonti e fornitori; l'UE coordina acquisti e scorte comuni di gas."],
    riciclo_rifiuti: ["UE, Stati ed enti locali", "L'UE fissa gli obiettivi (55% di rifiuti urbani riciclati al 2025, 60% al 2030); Stati ed enti locali organizzano raccolta e impianti."],
    rifiuti_abitante: ["UE, Stati ed enti locali", "L'UE fissa regole e obiettivi comuni; Stati ed enti locali organizzano raccolta e impianti."],
    emissioni_abitante: ["UE e Stati", "L'UE fissa l'obiettivo comune (-55% di emissioni nette al 2030 rispetto al 1990) e il mercato delle emissioni; ogni Stato le politiche su trasporti, case e agricoltura."]
  };

  var SEZ_MAPPA_UE = "Mappa dei 27 paesi";
  function sezioniUE() {
    var ue = DATI.europa || {};
    var gruppi = {};
    Object.keys(ue).forEach(function (id) { (gruppi[ue[id].sezione] = gruppi[ue[id].sezione] || []).push(id); });
    var ordine = ORDINE_SEZIONI.filter(function (x) { return gruppi[x]; }).concat(Object.keys(gruppi).filter(function (x) { return ORDINE_SEZIONI.indexOf(x) < 0; }));
    // stesso ordine delle schede della pagina Italia
    var pos = {}; (DATI.indicatori || []).forEach(function (i, k) { pos[i.id] = k; });
    Object.keys(gruppi).forEach(function (s) { gruppi[s].sort(function (a, b) { return (pos[a] || 0) - (pos[b] || 0); }); });
    var scelta = decodeURIComponent((location.hash || window.ANTEPRIMA_HASH || "").slice(1));
    var attiva = scelta === "mappa-ue" ? SEZ_MAPPA_UE : ordine.filter(function (x) { return slug(x) === scelta; })[0] || ordine[0];
    return { gruppi: gruppi, ordine: ordine, attiva: attiva };
  }
  function indIT(id) { return (DATI.indicatori || []).filter(function (i) { return i.id === id; })[0] || null; }
  function paesiUE(d) { return Object.keys(d.valori).filter(function (p) { return p !== "EU27_2020"; }); }
  function mediana(v) { var s = v.slice().sort(function (a, b) { return a - b; }), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; }

  // Come leggerlo (Europa): frasi costruite con i valori dei 27 paesi; descrivono, non spiegano
  function letturaUE(id, d, c, centro, centroNome) {
    var paesi = paesiUE(d), ord = paesi.slice().sort(function (a, b) { return d.valori[b][1] - d.valori[a][1]; });
    var f = [], diMedia = centroNome === "La media UE";
    if (centroNome === "Il totale UE") {
      f.push("Al 1° gennaio " + periodo(centro.t) + " nell'UE a 27 avevano la residenza " + c.N(centro.v) + "." + (c.p != null ? " Un anno prima erano " + c.N(c.p) + "." : ""));
      if (ord.length > 1) f.push("Tra i " + paesi.length + " paesi si va da " + c.N(d.valori[ord[ord.length - 1]][1]) + " (" + (NOMI_UE[ord[ord.length - 1]] || ord[ord.length - 1]) + ") a " + c.N(d.valori[ord[0]][1]) + " (" + (NOMI_UE[ord[0]] || ord[0]) + ").");
      if (d.valori.IT) f.push("L'Italia, con " + c.N(d.valori.IT[1]) + " (" + periodo(d.valori.IT[0]) + "), è " + (ord.indexOf("IT") + 1) + "ª su " + paesi.length + ": vive in Italia il " + numero(d.valori.IT[1] / centro.v * 100, 1) + "% dei residenti dell'UE.");
      return f;
    }
    if (id === "pil_pro_capite") f.push("La media UE è per definizione 100: ogni paese è misurato rispetto a quella.");
    else if (centro) f.push(centroNome + " è " + c.N(centro.v) + " (" + periodo(centro.t) + ")." + (c.p != null ? " Un anno prima era " + c.N(c.p) + ": " + (centro.v > c.p + c.eps ? "è salita." : centro.v < c.p - c.eps ? "è scesa." : "quasi uguale.") : ""));
    if (ord.length > 1) {
      var a = ord[0], b = ord[ord.length - 1], va = d.valori[a][1], vb = d.valori[b][1];
      f.push("Tra i " + paesi.length + " paesi con il dato si va da " + c.N(vb) + " (" + (NOMI_UE[b] || b) + ") a " + c.N(va) + " (" + (NOMI_UE[a] || a) + "): una distanza di " + c.P(va - vb) + ".");
    }
    if (centro) {
      var sopra = paesi.filter(function (p) { return d.valori[p][1] > centro.v + c.eps; }).length;
      f.push("Sono sopra " + (diMedia ? "la media UE" : "la mediana") + " " + sopra + " paesi su " + paesi.length + ".");
    }
    if (d.valori.IT) {
      var vi = d.valori.IT[1], pos = ord.indexOf("IT") + 1, s = "L'Italia, con " + c.N(vi) + " (" + periodo(d.valori.IT[0]) + "), è " + pos + "ª su " + paesi.length + " contando dal valore più alto";
      if (centro) { var df = vi - centro.v; s += Math.abs(df) < c.eps ? ", uguale " + (diMedia ? "alla media UE." : "alla mediana.") : ", " + c.P(Math.abs(df)) + (df > 0 ? " sopra " : " sotto ") + (diMedia ? "la media UE." : "la mediana."); }
      else s += ".";
      f.push(s);
    }
    // periodo di riferimento: quello della media UE (o, senza media, il più frequente)
    var tp = {}; paesi.forEach(function (p) { tp[d.valori[p][0]] = (tp[d.valori[p][0]] || 0) + 1; });
    var rif = centro && !/mediana/.test(centroNome) ? centro.t : Object.keys(tp).sort(function (x, y) { return tp[y] - tp[x]; })[0];
    var altri = {}; paesi.forEach(function (p) { if (d.valori[p][0] !== rif) (altri[d.valori[p][0]] = altri[d.valori[p][0]] || []).push(p); });
    Object.keys(altri).sort().forEach(function (t) {
      var g = altri[t], chi = g.length <= 6 ? g.map(function (p) { return NOMI_UE[p] || p; }).join(", ") : g.length + " paesi";
      f.push("Per " + chi + " l'ultimo dato è di " + periodo(t) + ", " + (t > rif ? "più recente" : "meno recente") + " di quello di riferimento (" + periodo(rif) + "): in classifica e sulla mappa si usa l'ultimo dato di ogni paese, quindi il confronto è indicativo.");
    });
    var ns = notaStati(paesi.reduce(function (o, p) { o[p] = d.valori[p]; return o; }, {}), function (p) { return NOMI_UE[p] || p; }, "paesi");
    if (ns) f.push(ns);
    if (d.mancanti && d.mancanti.length) f.push("Senza dato: " + d.mancanti.map(function (p) { return NOMI_UE[p] || p; }).join(", ") + ".");
    return f;
  }

  // Classifica dei paesi (barre orizzontali), Italia evidenziata, linea sulla media UE
  function classificaUE(d, dec, u) {
    var paesi = paesiUE(d).sort(function (a, b) { return d.valori[b][1] - d.valori[a][1]; });
    var vals = paesi.map(function (p) { return d.valori[p][1]; }), lo = Math.min(0, Math.min.apply(null, vals)), hi = Math.max(0, Math.max.apply(null, vals));
    if (hi === lo) hi = lo + 1;
    var X = function (v) { return (v - lo) / (hi - lo) * 100; }, med = d.valori.EU27_2020;
    var eurP = function (p) { var a = d.assoluto && d.assoluto.cosa && d.assoluto.valori ? d.assoluto.valori[p] : null; return a && a[0] === d.valori[p][0] ? (Math.abs(a[1]) >= 1e9 ? mld(a[1]) + " mld €" : migliaia(Math.round(a[1]), 0) + " €") : ""; };
    return '<div class="g-titolo">Classifica dei paesi <span>' + esc(periodo(d.valori[paesi[0]][0])) + "</span></div>" +
      '<div class="classifica">' + paesi.map(function (p, i) {
        var v = d.valori[p][1], a = X(Math.min(v, 0)), w = Math.abs(X(v) - X(0));
        return '<div class="cl-riga' + (p === "IT" ? " it" : "") + (v < 0 ? " neg" : "") + '"><span class="cl-pos">' + (i + 1) + '</span><span class="cl-nome">' + esc(NOMI_UE[p] || p) + '</span><span class="cl-bar">' + '<i class="cl-zero" style="left:' + X(0).toFixed(1) + '%"></i>' +
          (med ? '<i class="cl-cento" style="left:' + X(med[1]).toFixed(1) + '%"></i>' : "") + '<b style="left:' + a.toFixed(1) + "%;width:" + Math.max(w, 0.5).toFixed(1) + '%"></b></span><span class="cl-val">' + numero(v, dec) + u + (eurP(p) ? '<small class="cl-eur">' + eurP(p) + "</small>" : "") + "</span></div>";
      }).join("") + "</div>" + (med ? '<p class="g-nota">La linea verticale è la media UE (' + numero(med[1], dec) + u + ").</p>" : "");
  }
  // Mix energetico di ogni paese (barre impilate), in ordine di quota fossile
  function classificaMix(d) {
    var comp = d.componenti || [], m = d.mix || {};
    var paesi = paesiUE(d).filter(function (p) { return m[p]; }).sort(function (a, b) { return d.valori[b][1] - d.valori[a][1]; });
    if (!paesi.length) return "";
    var riga = function (p) {
      var q = m[p][1], acc = 0, pezzi = comp.map(function (c) { var v = Math.max(0, q[c.id] || 0); acc += v; return v ? '<span style="width:' + v.toFixed(2) + "%;background:" + COLORI_MIX[c.id] + '" title="' + esc(c.etichetta) + ": " + numero(v, 1) + '%"></span>' : ""; }).join("");
      if (acc < 100) pezzi += '<span style="width:' + (100 - acc).toFixed(2) + "%;background:" + COLORI_MIX.altro + '" title="Altro"></span>';
      return '<div class="mix-riga' + (p === "IT" ? " it" : "") + '"><div class="mix-chi">' + esc(NOMI_UE[p] || p) + " · " + esc(periodo(m[p][0])) + '</div><div class="mix-barra">' + pezzi + "</div></div>";
    };
    return '<div class="g-titolo">Da dove arriva l\'energia, paese per paese <span>dal più fossile</span></div><div class="mix mix-paesi">' + paesi.map(riga).join("") +
      '<div class="mix-legenda">' + comp.map(function (c) { return '<span><i style="background:' + COLORI_MIX[c.id] + '"></i>' + esc(c.etichetta) + "</span>"; }).join("") + '<span><i style="background:' + COLORI_MIX.altro + '"></i>Altro</span></div></div>';
  }

  // Serie storiche di tutti i paesi (file a parte, caricato solo quando serve)
  var SERIE_UE = null, ATTESA_SERIE = null;
  function serieUE() {
    if (SERIE_UE) return Promise.resolve(SERIE_UE);
    if (!ATTESA_SERIE) ATTESA_SERIE = fetch("data/europa_serie.json", { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (j) { SERIE_UE = j; return j; });
    return ATTESA_SERIE;
  }
  function graficoPaese(id, paese, box) {
    var d = DATI.europa[id];
    serieUE().then(function (S) {
      var s = (S.indicatori || {})[id];
      if (!s || !s.geo[paese]) { box.innerHTML = '<p class="g-nota">Serie non disponibile per questo paese.</p>'; return; }
      var serie = {};
      [paese, "EU27_2020", "IT"].forEach(function (g) { if (s.geo[g] && !serie[g]) serie[g] = s.t.map(function (t, i) { return [t, s.geo[g][i]]; }).filter(function (r) { return r[1] != null; }); });
      var copia = { titolo: (NOMI_UE[paese] || paese) + " · " + d.titolo, decimali: +d.decimali, serie: serie, principale: paese };
      box.innerHTML = grafico(copia) + '<p class="g-nota">Tutto il periodo disponibile, ' + esc(periodo(serie[paese][0][0])) + " → " + esc(periodo(serie[paese][serie[paese].length - 1][0])) + ". Stessa tabella e stessi filtri usati per l'Italia.</p>";
    }).catch(function () { box.innerHTML = '<p class="g-nota">Le serie storiche dei singoli paesi saranno disponibili dopo il prossimo aggiornamento automatico dei dati.</p>'; });
  }

  function schedaUE(id) {
    var d = DATI.europa[id], ii = indIT(id) || {}, dec = +d.decimali;
    var unita = d.unita || "", ub = /^%/.test(unita) ? "%" : "", ul = unita && unita !== "%" ? unita.replace(/^%\s*/, "") : "";
    var paesi = paesiUE(d), med = d.valori.EU27_2020;
    var centro = med ? { v: med[1], t: med[0] } : null, centroNome = "La media UE", stima = false;
    var tot = d.totale_ue;   // indicatori che sono totali (popolazione): al centro il totale UE, non una media
    if (tot) { centro = { v: tot[1], t: tot[0] }; centroNome = "Il totale UE"; }
    if (!centro && paesi.length) { centro = { v: mediana(paesi.map(function (p) { return d.valori[p][1]; })), t: d.valori[paesi[0]][0] }; centroNome = "La mediana dei paesi"; stima = true; }
    var prima = med ? med[3] : tot ? tot[3] : null;
    var ctx = { p: prima, eps: Math.pow(10, -(dec || 0)) / 2,
      N: function (x) { return numero(x, dec) + (id in UNITA_N ? UNITA_N[id] : (ub || (ul ? " " + ul : ""))); },
      P: function (x) { if (DIFF[id]) return DIFF[id](x); var s = numero(x, dec > 1 ? 2 : 1); return s + (s === "1" || s === "1,0" ? " punto" : " punti"); } };
    var cfr = barreConfronto([
      centro ? { chi: tot ? "Totale UE" : stima ? "Mediana dei paesi" : "Media UE", quando: periodo(centro.t), v: centro.v, cls: "it" } : null,
      prima != null ? { chi: (tot ? "Totale UE" : "Media UE") + ", un anno prima", quando: periodo(annoPrima(centro.t)), v: prima, cls: "prima" } : null,
      d.valori.IT ? { chi: "Italia", quando: periodo(d.valori.IT[0]) + (centro && d.valori.IT[0] !== centro.t ? " · periodo diverso" : ""), v: d.valori.IT[1], cls: "ita" } : null
    ], dec, ub);
    var sUE = (ii.serie || {}).EU27_2020;
    var lettura = letturaUE(id, d, ctx, centro, centroNome);
    var def = DEFINIZIONI[id] ? '<p class="definizione"><b>Che cos\'è</b> ' + esc(DEFINIZIONI[id]) + "</p>" : '<p class="frase">' + esc((d.frase || "").charAt(0).toUpperCase() + (d.frase || "").slice(1)) + ".</p>";
    var mixBase = d.mix && d.componenti ? barreMix({ mix: { EU27_2020: d.mix.EU27_2020 ? [d.mix.EU27_2020] : [], IT: d.mix.IT ? [d.mix.IT] : [] }, componenti: d.componenti, soloUltimo: true }) : "";
    var chi = CHI_UE[id];
    var copiaRecente = sUE && (ii.serie || {}).IT ? { titolo: d.titolo, decimali: dec, serie: { EU27_2020: sUE, IT: ii.serie.IT }, principale: "EU27_2020" } : null;
    var opz = paesi.slice().sort(function (a, b) { return (NOMI_UE[a] || a).localeCompare(NOMI_UE[b] || b); }).map(function (p) { return '<option value="' + p + '"' + (p === "DE" ? " selected" : "") + ">" + esc(NOMI_UE[p] || p) + "</option>"; }).join("");
    var dispUE = '<div class="' + (centro ? clsValore(numero(centro.v, dec)) : "valore") + '">' + (centro ? led(numero(centro.v, dec)) + (ub ? '<span class="pc">' + ub + "</span>" : "") + (ul ? "<small>" + esc(ul) + "</small>" : "") : "n.d.") + "</div>";
    var perUE = '<div class="periodo">' + (tot ? "totale UE a 27" : stima ? "mediana dei " + paesi.length + " paesi, calcolata dal sito (Eurostat non pubblica la media UE)" : "media UE") + (centro ? " · " + esc(periodo(centro.t)) : "") + (!stima && (tot || med) && (tot || med)[2] ? '<span class="dato-stato"> · dato ' + esc(statoTesto((tot || med)[2])) + "</span>" : "") + "</div>";
    var eurUE = null, aUE = d.assoluto && d.assoluto.cosa && centro && !stima ? d.assoluto.valori.EU27_2020 : null, qUE = d.unita === "% del PIL";
    if (aUE && aUE[0] === centro.t) eurUE = { pc: centro.v, dec: dec, eur: aUE[1], t: centro.t, pil: qUE ? pilAnno("EU27_2020", centro.t) : null, pop: qUE ? popAnno("EU27_2020", centro.t) : null,
      cosa: d.assoluto.cosa + " nell'UE", cosa_neg: d.assoluto.cosa_neg ? d.assoluto.cosa_neg + " nell'UE" : null, quota: qUE, dataset: d.dataset };
    return '<article class="scheda scheda-ue2" id="' + esc(id) + '">' +
      "<h3>" + esc(d.titolo) + "</h3>" +
      (eurUE ? bloccoEuro(eurUE, dispUE, perUE) : dispUE + perUE) +
      def + cfr + mixBase + (sUE ? periodoSchema(sUE, dec, ub, sUE[sUE.length - 1][0]).replace("Nel periodo <span>", "Nel periodo · media UE <span>") : "") +
      '<div class="come lettura"><b>Come leggerlo</b><ul>' + lettura.map(function (x) { return "<li>" + esc(articoli(x)) + "</li>"; }).join("") + "</ul></div>" +
      '<div class="solo-esperto esperto-blocco"><div class="esperto-etichetta">Per esperti</div>' +
      (chi ? '<p class="chi"><span>Chi decide:</span> <b>' + esc(chi[0]) + "</b> — " + esc(chi[1]) + "</p>" : "") +
      (copiaRecente ? graficoRecente(copiaRecente) : "") +
      (sUE && id !== "pil_pro_capite" && id !== "pil_trimestre" ? graficoStorico({ id: id + "_ue", titolo: d.titolo, decimali: dec, serie: { EU27_2020: sUE, IT: (ii.serie || {}).IT || [] }, principale: "EU27_2020" }) : "") +
      classificaUE(d, dec, ub) + (d.mix ? classificaMix(d) : "") +
      '<div class="g-titolo">Un paese nel tempo <span><select class="ue-paese" data-ind="' + esc(id) + '" aria-label="Scegli un paese">' + opz + "</select></span></div>" +
      '<div class="ue-paese-grafico" data-ind="' + esc(id) + '"><p class="g-nota">Caricamento…</p></div>' +
      '<div class="dettagli"><p class="nota-dati"><b>I dati</b> ' + esc(ii.nota_esperto || "") + " Per gli altri paesi si usano la stessa tabella e gli stessi filtri dell'Italia.</p>" +
      (d.come_leggerlo ? '<p class="nota-dati"><b>Da sapere</b> ' + esc(d.come_leggerlo) + "</p>" : "") + "</div>" +
      radarMini({ id: id }, "estero") + "</div>" +
      '<div class="fonte">Fonte: <a href="' + esc(d.url) + '">Eurostat, tabella ' + esc(d.dataset) + "</a>" +
      (ii.api_url ? '<span class="solo-esperto-inline"> · <a href="' + esc(ii.api_url) + '">Interrogazione esatta per Italia e UE (JSON)</a></span>' : "") + "</div></article>";
  }

  function paginaEuropa() {
    var ue = DATI.europa || {};
    if (!Object.keys(ue).length) return '<h1 class="titolo-pagina">Europa</h1><p class="avviso">Il confronto con i paesi UE non è ancora disponibile: si attiverà da solo al prossimo aggiornamento dei dati.</p>';
    var st = sezioniUE();
    var tutte = st.ordine.concat([SEZ_MAPPA_UE]);
    var linguette = '<div class="schede-argomento" role="tablist" aria-label="Argomenti">' + tutte.map(function (x) {
      var h = x === SEZ_MAPPA_UE ? "mappa-ue" : slug(x);
      return '<a role="tab" href="#' + h + '" aria-selected="' + (x === st.attiva) + '">' + icona(ICONE_SEZIONI[x] || "mappa") + esc(x) + "</a>";
    }).join("") + "</div>";
    if (st.attiva === SEZ_MAPPA_UE) {
      return '<h1 class="titolo-pagina">Europa</h1>' + linguette +
        '<section class="sezione pannello">' + intestazione(SEZ_MAPPA_UE, "I 27 paesi dell'Unione europea a confronto, indicatore per indicatore. Dati Eurostat.", "mappa") +
        '<div id="mappa-ue27" class="mappa-regioni mappa-ue27"><p class="caricamento">Caricamento della mappa…</p></div></section>';
    }
    return '<h1 class="titolo-pagina">Europa</h1>' + linguette +
      '<section class="sezione pannello">' + intestazione(st.attiva, ((DESCRIZIONI[st.attiva] || "").replace("Italia e media UE.", "").trim() + " I 27 paesi UE a confronto.").trim(), ICONE_SEZIONI[st.attiva]) +
      '<div class="griglia">' + st.gruppi[st.attiva].map(schedaUE).join("") + "</div>" +
      collegati([["italia.html#" + slug(st.attiva), "Italia: " + st.attiva, "italia", "la serie storica italiana"], ["europa.html#mappa-ue", SEZ_MAPPA_UE, "mappa", "la mappa interattiva"], ["chi-decide.html", "Chi decide cosa", "bilancia", "cosa decide l'UE e cosa no"]]) + "</section>";
  }

  function avviaEuropa() {
    // grafico «un paese nel tempo»: si carica solo in modalità esperto, quando serve
    var sel = document.querySelectorAll(".ue-paese");
    var carica = function () {
      if (!document.body.classList.contains("esperto")) return;
      [].forEach.call(sel, function (s) { var b = document.querySelector('.ue-paese-grafico[data-ind="' + s.getAttribute("data-ind") + '"]'); if (b && !b.getAttribute("data-fatto")) { b.setAttribute("data-fatto", "1"); graficoPaese(s.getAttribute("data-ind"), s.value, b); } });
    };
    [].forEach.call(sel, function (s) { s.addEventListener("change", function () { graficoPaese(s.getAttribute("data-ind"), s.value, document.querySelector('.ue-paese-grafico[data-ind="' + s.getAttribute("data-ind") + '"]')); }); });
    carica();
    var be = document.getElementById("btn-esperto"); if (be) be.addEventListener("click", function () { setTimeout(carica, 30); });
    riempiRadarMini();
    var box = document.getElementById("mappa-ue27"); if (!box) return;
    fetch("data/europa.geojson", { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (gj) { disegnaEuropa(box, gj); })
      .catch(function () { box.innerHTML = '<p class="avviso">La mappa non è disponibile in questo momento.</p>'; });
  }

  // Mappa dei 27 paesi disegnata dal sito (confini Eurostat GISCO): stessa mappa interattiva delle regioni
  function disegnaEuropa(box, gj) {
    var ue = DATI.europa, st = sezioniUE();
    var k = Math.cos(52 * Math.PI / 180), minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
    var giro = function (c, f) { if (typeof c[0] === "number") f(c); else c.forEach(function (x) { giro(x, f); }); };
    var LON = [-12, 35], LAT = [34, 71.5];
    var dentro = function (p) { return p[0] >= LON[0] && p[0] <= LON[1] && p[1] >= LAT[0] && p[1] <= LAT[1]; };
    gj.features.forEach(function (ft) { if (!ft.properties.ue) return; giro(ft.geometry.coordinates, function (p) { if (!dentro(p)) return; var x = p[0] * k, y = -p[1]; if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }); });
    var W = 620, sc = W / (maxX - minX), H = Math.round((maxY - minY) * sc);
    var P = function (p) { return ((p[0] * k - minX) * sc).toFixed(1) + "," + ((-p[1] - minY) * sc).toFixed(1); };
    var percorso = function (g) {
      var poli = g.type === "Polygon" ? [g.coordinates] : g.coordinates, d = "";
      poli.forEach(function (pol) { if (!pol[0].some(dentro)) return; pol.forEach(function (an) { d += "M" + an.map(P).join("L") + "Z"; }); });
      return d;
    };
    var ids = [], gruppi = [];
    st.ordine.forEach(function (s) { gruppi.push([s, st.gruppi[s].map(function (id) { ids.push(id); return ids.length - 1; })]); });
    mappaInterattiva(box, {
      forme: gj.features.map(function (ft) { return { c: ft.properties.id, d: percorso(ft.geometry), attiva: !!ft.properties.ue }; }).filter(function (f) { return f.d; }),
      W: W, H: H, pal: ["#E6ECFA", "#B5C6F0", "#7A97E0", "#3F63C7", "#1B3A8C"],
      extra: cittaSvg(CAPITALI, function (lo, la) { return P([lo, la]).split(","); }, ""),
      nomi: NOMI_UE, area: "paese", aree: "i paesi", evidenzia: "IT", gruppi: gruppi,
      ind: ids.map(function (id) {
        var d = ue[id], med = d.valori.EU27_2020, paesi = paesiUE(d).sort(function (a, b) { return d.valori[b][1] - d.valori[a][1]; });
        return { id: id, titolo: d.titolo, frase: d.frase || "", dec: d.decimali, unita: d.unita, periodo: med ? med[0] : null, valori: d.valori,
          rif: [med ? ["Media UE", med[1], "ue", periodo(med[0])] : null, d.valori.IT ? ["Italia", d.valori.IT[1], "it", (paesi.indexOf("IT") + 1) + "ª su " + paesi.length] : null].filter(Boolean),
          come: "", nota: "",
          fonteHtml: 'Fonte: <a href="' + esc(d.url) + '">Eurostat, tabella ' + esc(d.dataset) + "</a>; confini: Eurostat GISCO." };
      }),
      serie: function (c, d) {
        return serieUE().then(function (S) {
          var x = (S.indicatori || {})[d.id]; if (!x || !x.geo[c]) return null;
          var s = {}; [c, "IT", "EU27_2020"].forEach(function (g) { if (x.geo[g] && !s[g]) s[g] = x.t.map(function (t, i) { return [t, x.geo[g][i]]; }).filter(function (r) { return r[1] != null; }); });
          return s;
        });
      }
    });
  }

  // ---------------------------------------------------------- CASA
  function paginaCasa() {
    var lista = (DATI.indicatori || []).filter(function (i) { return i.sezione === "Casa"; });
    return '<h1 class="titolo-pagina">Casa</h1><p class="intro-pagina">Comprare o affittare casa: come cambiano i prezzi e chi può intervenire. Per ora i dati sono nazionali; i dati di Bologna per zona sono in preparazione.</p>' +
      '<section class="sezione">' + intestazione("Italia", "Prezzi delle case e affitti, con il confronto con la media UE dove disponibile.", "casa") + grigliaIndicatori(lista) + "</section>" +
      casaBologna() +
      '<section class="sezione">' + intestazione("Chi decide sulla casa", "Le leve sono divise tra più livelli.", "bilancia") +
      '<div class="esempi"><div><b>Comune</b>: urbanistica (dove e quanto costruire), IMU, case popolari con ACER, accordi locali per i canoni concordati.</div><div><b>Regione</b>: programmi e fondi per l\'edilizia sociale e il sostegno all\'affitto.</div><div><b>Stato</b>: fisco sugli immobili e sugli affitti, bonus edilizi, regole sui contratti e, in gran parte, sugli affitti brevi.</div></div></section>' +
      collegati([["calcolatrice.html", "Calcolatrice", "calcolatrice", "affitto e stipendio di ieri e di oggi"], ["bologna.html#quartieri", "Mappa dei quartieri", "mappa", ""], ["chi-decide.html", "Chi decide cosa", "bilancia", ""]]);
  }

  function casaBologna() {
    var ab = (DATI.bologna || {}).abitazioni || {};
    var html = '<section class="sezione">' + intestazione("Bologna, quartiere per quartiere", "Quante abitazioni ci sono e quanti residenti per abitazione.", "citta");
    if (ab.per_quartiere) {
      var rq = righeQuartieri().filter(function (r) { return r.abitazioni; });
      html += '<div class="tabella-scorre"><table class="tabella"><thead><tr><th>Quartiere</th><th>Abitazioni</th><th>Residenti</th><th>Residenti per abitazione</th></tr></thead><tbody>' +
        rq.map(function (r) { return "<tr><td>" + esc(r.quartiere) + "</td><td>" + numero(r.abitazioni, 0) + "</td><td>" + (r.residenti ? numero(r.residenti, 0) : "–") + "</td><td>" + (r.res_abit ? numero(r.res_abit, 2) : "–") + "</td></tr>"; }).join("") +
        '<tr><td><b>Totale</b></td><td><b>' + numero(ab.totale, 0) + "</b></td><td></td><td></td></tr></tbody></table></div>" +
        '<p class="come"><b>Come leggerlo</b>Le abitazioni sono le unità immobiliari a uso abitativo registrate' + (ab.data ? " (rilevazione " + esc(ab.data) + ")" : "") + '. Un numero basso di residenti per abitazione può voler dire case più grandi, più persone che vivono sole, ma anche case vuote o affittate a chi non ha la residenza (per esempio studenti o affitti brevi).</p>' +
        '<div class="fonte">Fonte: <a href="' + esc(ab.url) + '">Comune di Bologna, patrimonio abitativo</a>. Vedi anche la <a href="bologna.html#quartieri">mappa dei quartieri</a>.</div>';
    } else {
      html += '<p class="avviso">I dati sulle abitazioni per quartiere non sono ancora disponibili.</p>';
    }
    html += '<p class="periodo">Affitti e prezzi di compravendita per zona: in preparazione, servono fonti ufficiali verificabili (Agenzia delle Entrate, Osservatorio del mercato immobiliare).</p></section>';
    return html;
  }

  // ---------------------------------------------------------- ANALISI
  var BREVE = {
    phillips: { x: "disoccupazione", y: "inflazione", ux: "punto di disoccupazione", uy: "punti di inflazione" },
    okun: { x: "crescita del PIL", y: "variazione della disoccupazione", ux: "punto di crescita del PIL", uy: "punti di variazione della disoccupazione" },
    energia: { x: "aumento del prezzo dell'elettricità", y: "inflazione", ux: "punto percentuale di aumento del prezzo dell'elettricità", uy: "punti di inflazione" }
  };
  var NOMI_MODELLI = { pooled: "Tutti i dati insieme", fe: "Effetti fissi per paese", fe2: "Effetti fissi per paese e anno" };
  function paginaAnalisi() {
    return '<h1 class="titolo-pagina">Analisi</h1><p class="intro-pagina">Relazioni classiche dell\'economia verificate sui dati ufficiali dei 27 paesi UE. Analisi già fatte, aggiornate ogni notte, replicabili in Stata.</p>' +
      '<section class="regole"><h2>Le regole di queste analisi</h2><ul>' +
      "<li><b>Solo dati completi.</b> Si usano solo le coppie paese-anno in cui entrambi i valori esistono. Con meno di 100 osservazioni o meno di 20 paesi l'analisi non viene pubblicata.</li>" +
      "<li><b>Procedure standard.</b> Regressione su tutti i dati, con effetti fissi per paese e con effetti fissi per paese e anno; errori standard robusti per paese (cluster); intervalli e p-value con la t di Student.</li>" +
      "<li><b>Associazione, non causa.</b> Una correlazione non dimostra che una cosa provochi l'altra. Il testo lo dice ogni volta, insieme ai limiti specifici di ogni analisi.</li>" +
      "<li><b>Se il risultato cambia con la specificazione, lo diciamo.</b> E se una stima non è distinguibile da zero, la conclusione è che i dati non mostrano un legame netto.</li>" +
      "<li><b>Tutto replicabile.</b> Per ogni analisi puoi scaricare i dati (CSV) e il file .do per Stata che rifà le stesse stime.</li></ul></section>" +
      '<div id="analisi-elenco"><p class="caricamento">Caricamento delle analisi…</p></div>';
  }
  function segno(v, d) { return (v > 0 ? "+" : v < 0 ? "−" : "") + numero(Math.abs(v), d); }
  function dispersione(a, pooled) {
    var W = 640, H = 380, ml = 52, mr = 14, mt = 14, mb = 46;
    var xs = a.punti.map(function (p) { return p[2]; }), ys = a.punti.map(function (p) { return p[3]; });
    function lim(v) { var s = v.slice().sort(function (p, q) { return p - q; }); var lo = s[Math.floor(s.length * 0.01)], hi = s[Math.ceil(s.length * 0.99) - 1]; var pad = (hi - lo) * 0.08 || 1; return [lo - pad, hi + pad]; }
    var lx = lim(xs), ly = lim(ys);
    var X = function (v) { return ml + (W - ml - mr) * (v - lx[0]) / (lx[1] - lx[0]); };
    var Y = function (v) { return mt + (H - mt - mb) * (1 - (v - ly[0]) / (ly[1] - ly[0])); };
    var dentro = function (p) { return p[2] >= lx[0] && p[2] <= lx[1] && p[3] >= ly[0] && p[3] <= ly[1]; };
    var fuori = a.punti.filter(function (p) { return !dentro(p); }).length;
    var tick = function (lo, hi) { var passo = Math.pow(10, Math.floor(Math.log10((hi - lo) / 4))); var m = (hi - lo) / passo > 20 ? 5 : (hi - lo) / passo > 8 ? 2 : 1; passo *= m; var t = []; for (var v = Math.ceil(lo / passo) * passo; v <= hi; v += passo) t.push(Math.abs(v) < passo / 1e6 ? 0 : Math.round(v / passo) * passo); return t; };
    var g = "";
    tick(lx[0], lx[1]).forEach(function (t) { g += '<line x1="' + X(t) + '" x2="' + X(t) + '" y1="' + mt + '" y2="' + (H - mb) + '" class="griglia-linea"/><text x="' + X(t) + '" y="' + (H - mb + 16) + '" text-anchor="middle" class="asse-testo">' + numero(t, Math.abs(t) < 10 && t % 1 ? 1 : 0) + "</text>"; });
    tick(ly[0], ly[1]).forEach(function (t) { g += '<line x1="' + ml + '" x2="' + (W - mr) + '" y1="' + Y(t) + '" y2="' + Y(t) + '" class="griglia-linea"/><text x="' + (ml - 6) + '" y="' + (Y(t) + 4) + '" text-anchor="end" class="asse-testo">' + numero(t, Math.abs(t) < 10 && t % 1 ? 1 : 0) + "</text>"; });
    var punti = a.punti.filter(dentro).sort(function (p) { return p[0] === "IT" ? 1 : -1; }).map(function (p) {
      var it = p[0] === "IT";
      return '<circle cx="' + X(p[2]).toFixed(1) + '" cy="' + Y(p[3]).toFixed(1) + '" r="' + (it ? 4.2 : 3) + '" class="' + (it ? "punto-it" : "punto-ue") + '"><title>' + esc((NOMI_UE[p[0]] || p[0]) + " " + p[1] + ": " + numero(p[2], 1) + " ; " + numero(p[3], 1)) + "</title></circle>";
    }).join("");
    var retta = "";
    if (pooled && pooled.costante != null) {
      var x1 = lx[0], x2 = lx[1];
      retta = '<line x1="' + X(x1) + '" y1="' + Y(pooled.costante + pooled.coef * x1) + '" x2="' + X(x2) + '" y2="' + Y(pooled.costante + pooled.coef * x2) + '" class="retta"/>';
    }
    return '<figure class="dispersione"><svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(a.titolo + ": grafico a dispersione, " + a.punti.length + " osservazioni paese-anno") + '"><defs><clipPath id="clip-' + a.id + '"><rect x="' + ml + '" y="' + mt + '" width="' + (W - ml - mr) + '" height="' + (H - mt - mb) + '"/></clipPath></defs>' + g +
      '<g clip-path="url(#clip-' + a.id + ')">' + punti + retta + "</g>" +
      '<text x="' + ((W + ml) / 2) + '" y="' + (H - 6) + '" text-anchor="middle" class="asse-titolo">' + esc(a.x_label) + "</text>" +
      '<text transform="translate(14,' + ((H - mb + mt) / 2) + ') rotate(-90)" text-anchor="middle" class="asse-titolo">' + esc(a.y_label) + "</text></svg>" +
      '<figcaption><span><i class="pallino ue"></i>Paesi UE, un punto per anno</span><span><i class="pallino it"></i>Italia</span><span><i class="linea"></i>Retta su tutti i dati</span>' +
      (fuori ? "<span>" + fuori + " valori estremi fuori dal riquadro (inclusi nelle stime)</span>" : "") + "</figcaption></figure>";
  }
  function schedaAnalisi(a) {
    if (a.stato !== "ok") {
      return '<article class="analisi"><h2>' + esc(a.titolo) + '</h2><p class="avviso">Analisi non pubblicata: dati insufficienti. ' + esc(a.motivo || "") + "</p></article>";
    }
    var b = BREVE[a.id] || { x: a.x_label, y: a.y_label, ux: "punto", uy: "punti" };
    var sp = a.specifiche.filter(function (s) { return s.risultato; });
    var princ = a.specifiche[a.principale] && a.specifiche[a.principale].risultato;
    if (!princ) return '<article class="analisi"><h2>' + esc(a.titolo) + '</h2><p class="avviso">La stima principale non è stata calcolata in questo aggiornamento: nessun risultato pubblicato.</p></article>';
    var pooled = (a.specifiche.filter(function (s) { return s.modello === "pooled" && s.risultato; })[0] || {}).risultato;
    var sig = princ.p < 0.05;
    var stesse = a.specifiche.filter(function (s) { return s.risultato && s.y === a.specifiche[a.principale].y; });
    var segniDiversi = stesse.some(function (s) { return (s.risultato.coef > 0) !== (princ.coef > 0); });
    var sigDiverse = stesse.some(function (s) { return (s.risultato.p < 0.05) !== sig; });
    var testo = "<p>Nella stima principale (" + esc(NOMI_MODELLI[a.specifiche[a.principale].modello]).toLowerCase() + ", " + princ.n + " osservazioni da " + princ.cluster + " paesi, " + princ.periodo[0] + "–" + princ.periodo[1] + "), <b>1 " + esc(b.ux) + " in più si accompagna in media a " + segno(princ.coef, 2) + " " + esc(b.uy) + "</b> (intervallo di confidenza al 95%: da " + numero(princ.ic95[0], 2) + " a " + numero(princ.ic95[1], 2) + ").</p>" +
      "<p>" + (sig ? "La stima è <b>statisticamente diversa da zero</b> al livello del 5% (p = " + numero(princ.p, 3) + "): i dati mostrano un\'associazione. Questo non dice che una cosa causi l\'altra." :
        "La stima <b>non è distinguibile da zero</b> al livello del 5% (p = " + numero(princ.p, 3) + "): con questi dati non si può affermare che esista un legame netto.") + "</p>" +
      (segniDiversi || sigDiverse ? '<p class="avviso">Il risultato cambia a seconda della specificazione (vedi la tabella in modalità Esperto): va letto con cautela.</p>' : "<p>Il segno e la significatività sono gli stessi in tutte le specificazioni della tabella.</p>");
    var it = a.italia ? '<p class="periodo">Solo Italia, ' + a.italia.periodo[0] + "–" + a.italia.periodo[1] + " (" + a.italia.n + " anni, dato descrittivo): correlazione r = " + numero(a.italia.r, 2) + ", pendenza " + segno(a.italia.coef, 2) + ". Con una sola serie storica i residui sono spesso correlati nel tempo: non trarne conclusioni.</p>" : "";
    var tab = '<div class="tabella-scorre"><table class="tabella"><thead><tr><th>Specificazione</th><th>Variabile dipendente</th><th>Coefficiente</th><th>Err. std. (cluster)</th><th>IC 95%</th><th>p</th><th>R²' + "</th><th>N</th><th>Paesi</th><th>Periodo</th></tr></thead><tbody>" +
      a.specifiche.map(function (s, i) {
        var r = s.risultato;
        if (!r) return '<tr><td colspan="10">' + esc(s.descrizione) + ": non stimabile (" + esc(s.errore || "") + ")</td></tr>";
        return "<tr" + (i === a.principale ? ' class="riga-totale"' : "") + "><td>" + esc(s.descrizione) + (i === a.principale ? " <b>(principale)</b>" : "") + "</td><td><code>" + esc(s.y) + "</code></td><td>" + segno(r.coef, 3) + "</td><td>" + numero(r.se, 3) + "</td><td>" + numero(r.ic95[0], 3) + " ; " + numero(r.ic95[1], 3) + "</td><td>" + numero(r.p, 3) + "</td><td>" + numero(r.r2, 3) + (s.modello !== "pooled" ? " (within)" : "") + "</td><td>" + r.n + "</td><td>" + r.cluster + "</td><td>" + r.periodo[0] + "–" + r.periodo[1] + "</td></tr>";
      }).join("") + "</tbody></table></div>";
    return '<article class="analisi" id="' + esc(a.id) + '"><h2>' + esc(a.titolo) + '</h2><p class="domanda">' + esc(a.domanda) + "</p>" +
      dispersione(a, pooled) + '<div class="risultato-analisi"><h3>Cosa dicono i dati</h3>' + testo + it + "</div>" +
      '<div class="solo-esperto"><h3 class="sottotitolo-tabella">Tutte le stime</h3>' + tab + '<p class="periodo">Errori standard robusti per paese con correzione per campioni piccoli; p-value e intervalli con la t di Student a (paesi − 1) gradi di libertà, come <code>xtreg, fe vce(cluster)</code> in Stata. R² within per i modelli a effetti fissi.</p></div>' +
      '<div class="come"><b>Limiti di questa analisi</b><ul>' + a.avvertenze.map(function (t) { return "<li>" + esc(t) + "</li>"; }).join("") + "</ul></div>" +
      '<p class="scarica">Replica: <a href="' + esc(a.csv) + '" download>dati (CSV)</a> · <a href="' + esc(a.do) + '" download>file .do per Stata</a> · fonte dei dati: Eurostat</p></article>';
  }
  function avviaAnalisi() {
    fetch("data/analisi.json", { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (d) {
      setTimeout(function () { var el = location.hash && document.getElementById(location.hash.slice(1)); if (el) el.scrollIntoView(); }, 30);
      document.getElementById("analisi-elenco").innerHTML = d.analisi.map(schedaAnalisi).join("") +
        '<p class="periodo">Analisi calcolate il ' + esc(String(d.generato || "").slice(0, 10)) + ". Serie usate: " + esc((d.note || []).join(" · ")) + "</p>";
    }).catch(function () {
      document.getElementById("analisi-elenco").innerHTML = '<p class="avviso">Le analisi non sono ancora disponibili: si calcolano al prossimo aggiornamento dei dati.</p>';
    });
  }

  // ---------------------------------------------------------- CALCOLATRICE
  function paginaCalcolatrice() {
    var ind = perId().indice_prezzi;
    if (!ind || !ind.serie || !ind.serie.IT) {
      return '<h1 class="titolo-pagina">Calcolatrice</h1><p class="avviso">L\'indice dei prezzi non è ancora disponibile: la calcolatrice si attiverà da sola appena il dato sarà scaricato e verificato.</p>';
    }
    var serie = ind.serie.IT;
    var opzioni = serie.map(function (r) { return '<option value="' + esc(r[0]) + '">' + esc(periodo(r[0])) + "</option>"; }).join("");
    var ultimo = serie[serie.length - 1][0];
    return '<h1 class="titolo-pagina">Calcolatrice</h1><p class="intro-pagina">Due strumenti per capire da soli che effetto ha l\'inflazione. Si usa l\'indice dei prezzi al consumo armonizzato (IPCA) per l\'Italia, aggiornato ogni mese. Ultimo dato: ' + esc(periodo(ultimo)) + ".</p>" +
      '<div class="calcolatrici"><section class="calcolo"><h2>Quanto valgono oggi i soldi di ieri</h2>' +
      '<label>Importo (€)<input id="c1-importo" type="number" min="0" step="any" value="1000"></label>' +
      '<label>Data di partenza<select id="c1-da">' + opzioni + "</select></label>" +
      '<label>Data di arrivo<select id="c1-a">' + opzioni + "</select></label>" +
      '<div class="risultato" id="c1-out" aria-live="polite"></div></section>' +
      '<section class="calcolo"><h2>Il mio stipendio è cresciuto davvero?</h2>' +
      '<label>Stipendio netto mensile allora (€)<input id="c2-prima" type="number" min="0" step="any" value="1400"></label>' +
      '<label>Mese<select id="c2-da">' + opzioni + "</select></label>" +
      '<label>Stipendio netto mensile oggi (€)<input id="c2-dopo" type="number" min="0" step="any" value="1500"></label>' +
      '<label>Mese<select id="c2-a">' + opzioni + "</select></label>" +
      '<div class="risultato" id="c2-out" aria-live="polite"></div></section></div>' +
      '<p class="come"><b>Come leggerlo</b>È una media nazionale: l\'inflazione di ciascuno dipende da cosa compra (chi paga un affitto alto o usa molto l\'auto ha un\'inflazione diversa). Per le rivalutazioni ufficiali (affitti, assegni) per legge si usa un altro indice Istat, il FOI, che dà risultati simili ma non identici.</p>' +
      '<div class="fonte">Fonte: <a href="' + esc(ind.fonte.url) + '">Eurostat, tabella ' + esc(ind.fonte.dataset) + "</a> (indice armonizzato dei prezzi al consumo, Italia)</div>" +
      collegati([["italia.html#prezzi", "Prezzi", "prezzi", "l'inflazione mese per mese"], ["italia.html#casa", "Casa", "casa", ""]]);
  }
  function avviaCalcolatrice() {
    var ind = perId().indice_prezzi;
    if (!ind || !ind.serie || !ind.serie.IT) return;
    var mappaIdx = {};
    ind.serie.IT.forEach(function (r) { mappaIdx[r[0]] = r[1]; });
    var tempi = ind.serie.IT.map(function (r) { return r[0]; });
    var ultimo = tempi[tempi.length - 1];
    var diecianni = annoPrima(ultimo); for (var k = 0; k < 9; k++) diecianni = annoPrima(diecianni);
    function imposta(id, v) { var el = document.getElementById(id); if (mappaIdx[v] != null) el.value = v; else el.value = tempi[0]; }
    imposta("c1-da", diecianni); imposta("c1-a", ultimo); imposta("c2-da", diecianni); imposta("c2-a", ultimo);
    function euro(v) { return v.toLocaleString("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }); }
    function c1() {
      var imp = parseFloat(document.getElementById("c1-importo").value), da = document.getElementById("c1-da").value, a = document.getElementById("c1-a").value;
      var out = document.getElementById("c1-out");
      if (!(imp >= 0)) { out.textContent = "Inserisci un importo."; return; }
      var r = mappaIdx[a] / mappaIdx[da];
      out.innerHTML = "<b>" + euro(imp) + "</b> di " + esc(periodo(da)) + " hanno lo stesso potere d'acquisto di <b>" + euro(imp * r) + "</b> a " + esc(periodo(a)) + ".<br><small>Prezzi " + (r >= 1 ? "aumentati" : "diminuiti") + " del " + numero(Math.abs(r - 1) * 100, 1) + "% nel periodo.</small>";
    }
    function c2() {
      var p = parseFloat(document.getElementById("c2-prima").value), d = parseFloat(document.getElementById("c2-dopo").value);
      var da = document.getElementById("c2-da").value, a = document.getElementById("c2-a").value;
      var out = document.getElementById("c2-out");
      if (!(p > 0) || !(d >= 0)) { out.textContent = "Inserisci i due stipendi."; return; }
      var r = mappaIdx[a] / mappaIdx[da];
      var nominale = (d / p - 1) * 100, reale = (d / (p * r) - 1) * 100;
      out.innerHTML = "In euro il tuo stipendio è cambiato del <b>" + (nominale >= 0 ? "+" : "") + numero(nominale, 1) + "%</b>. I prezzi sono cambiati del " + (r >= 1 ? "+" : "") + numero((r - 1) * 100, 1) + "%.<br>" +
        "Quindi il tuo <b>potere d'acquisto</b> è " + (reale >= 0 ? "aumentato" : "diminuito") + " del <b>" + numero(Math.abs(reale), 1) + "%</b>: per comprare oggi quello che compravi allora ti servirebbero " + euro(p * r) + " al mese.";
    }
    ["c1-importo", "c1-da", "c1-a"].forEach(function (id) { document.getElementById(id).addEventListener("input", c1); });
    ["c2-prima", "c2-dopo", "c2-da", "c2-a"].forEach(function (id) { document.getElementById(id).addEventListener("input", c2); });
    c1(); c2();
  }

  // ---------------------------------------------------------- ELEZIONI 2027
  function paginaElezioni() {
    var E = (DATI.manuale && DATI.manuale.elezioni_2027) || {};
    var prom = (DATI.manuale && DATI.manuale.promesse) || [];
    var STATO = { annunciato: "sostegno annunciato", probabile: "probabile, non formalizzato", no: "non lo sostiene" };
    function fonti(f) {
      return '<ul class="fonti-elenco">' + (f || []).map(function (x) {
        return '<li><a href="' + esc(x.url) + '" target="_blank" rel="noopener">' + esc(x.titolo) + "</a> · " + esc(x.testata) + (x.data ? ", " + esc(dataIt(x.data)) : "") + "</li>";
      }).join("") + "</ul>";
    }
    var html = '<h1 class="titolo-pagina">Elezioni comunali 2027</h1>';
    html += '<nav class="sottomenu" aria-label="Sezioni della pagina"><a href="#candidati">Candidati</a><a href="#partiti">Partiti</a><a href="#dati-2021">Voto 2021</a><a href="#programmi">Programmi</a><a href="#confronto">Confronto</a></nav>';
    html += bannerVoto("S", E.data_voto);
    // candidati
    html += '<section class="sezione" id="candidati">' + intestazione("Chi si candida", "Aggiornato a mano al " + esc(dataIt(E.aggiornato || "")) + ". Non sono ancora le liste ufficiali.", "voto");
    html += '<div class="candidati">' + (E.candidati || []).map(function (c) {
      return '<article class="candidato"><div class="etichetta-stato ok">Candidatura annunciata' + (c.dal ? " · " + esc(c.dal) : "") + "</div><h3 class=\"cand-led\"><span>" + esc(c.nome) + '</span></h3><div class="cand-chi"><span class="cc-et">Chi è</span><p class="chi">' + esc(c.chi) + "</p></div>" +
        '<div class="cand-sost"><b class="cs-tab">Chi lo sostiene</b><ul class="sostegni">' + c.sostegni.map(function (s) {
          return '<li><span class="pill ' + esc(s.stato) + '">' + esc(STATO[s.stato] || s.stato) + "</span> <b>" + esc(s.nome) + "</b> <span class=\"tipo\">" + esc(s.tipo) + "</span>" + (s.nota ? '<div class="nota-sost">' + esc(s.nota) + "</div>" : "") + "</li>";
        }).join("") + "</ul></div>" + (c.nota ? '<p class="nota-cand">' + esc(c.nota) + "</p>" : "") +
        '<details><summary>Fonti (' + c.fonti.length + ")</summary>" + fonti(c.fonti) + "</details></article>";
    }).join("") + "</div>";
    html += (E.in_discussione || []).map(function (d) {
      var tt = d.titolo.split(":"), nome = tt[0].trim(), stato = (tt[1] || "candidato sindaco non indicato").trim();
      var ferm = d.partiti.map(function (p) {
        var f = SIMBOLI_PARTITI[p], im = f ? [].concat(f).map(function (x) { return '<img src="' + esc(x) + '" alt="" loading="lazy">'; }).join("") : '<span class="dl-vuoto"></span>';
        return '<li class="dl-fermata"><span class="dl-simb">' + im + "</span><i>" + esc(p) + "</i></li>";
      }).join("");
      return '<article class="in-discussione disc">' +
        '<div class="disc-etichetta">In discussione · non sono candidature</div>' +
        '<div class="disc-display"><h3 class="dd-nome">' + esc(nome) + '</h3><div class="dd-scorre"><span>' + esc(stato) + " · " + esc(stato) + " · </span><span>" + esc(stato) + " · " + esc(stato) + " · </span></div></div>" +
        '<ul class="disc-linea">' + ferm + '<li class="dl-fine"><span class="dl-simb">?</span><i>Candidato sindaco</i></li></ul>' +
        '<div class="disc-cosa"><span class="cc-et">Cosa sappiamo</span><p>' + esc(d.testo) + "</p></div>" +
        '<details><summary>Fonti (' + d.fonti.length + ")</summary>" + fonti(d.fonti) + "</details></article>";
    }).join("");
    html += '<p class="periodo">' + esc(E.regole || "") + "</p></section>";
    // partiti
    var righe = [];
    (E.candidati || []).forEach(function (c) { c.sostegni.forEach(function (s) { righe.push([s.nome, s.tipo, c.nome, STATO[s.stato] || s.stato, s.stato]); }); });
    (E.in_discussione || []).forEach(function (d) { d.partiti.forEach(function (p) { righe.push([p, "", null, d.titolo.split(":")[0], "nd"]); }); });
    righe.sort(function (a, b) { return a[0].localeCompare(b[0], "it"); });
    // tabellone partenze: ogni candidato ha una sigla colorata (colori solo per distinguerli, non sono i colori dei partiti)
    var COL_CAND = ["#E07B00", "#0E7C86", "#C8102E", "#2F6DB5", "#7A9A01", "#B5179E", "#6B4F2A", "#008F5A"], colCand = {};
    (E.candidati || []).forEach(function (c, i) { colCand[c.nome] = COL_CAND[i % COL_CAND.length]; });
    var nonAncora = '<span class="tp-scorre" aria-label="Candidato non ancora indicato"><span aria-hidden="true">' + new Array(5).join("CANDIDATO NON ANCORA INDICATO · ") + "</span></span>";
    html += '<section class="sezione" id="partiti">' + intestazione("Partiti e liste: con chi stanno", "Ordine alfabetico. Ricavato dalle schede dei candidati, con le stesse fonti.", "bilancia") +
      '<div class="tab-partiti"><div class="tp-testa"><span class="tp-m4">M4</span><b>Partenze · Sindaco 2027</b><span class="tp-ora" id="tp-ora"></span></div>' +
      '<div class="tp-riga tp-h"><span>Sottolinea</span><span>Partito o lista</span><span>Candidato sindaco</span><span>Stato</span></div>' +
      righe.map(function (r) {
        var c = r[2], k = r[4] || (/annunciato/.test(r[3]) ? "annunciato" : /probabile/.test(r[3]) ? "probabile" : "");
        // simbolo del partito (file in img/partiti/, caricato a mano) dentro una fermata col colore del candidato;
        // se il file manca restano le iniziali del partito
        var ini = r[0].replace(/\(.*?\)/g, "").split(/[\s\/–-]+/).filter(function (w) { return /^[A-ZÀ-Ü0-9!]/.test(w); }).map(function (w) { return w.charAt(0); }).join("").slice(0, 3) || r[0].charAt(0);
        var file = SIMBOLI_PARTITI[r[0]];
        var tondo = function (f) { return '<span class="tp-simbolo' + (c ? "" : " nd") + '"' + (c ? ' style="--cc:' + colCand[c] + '"' : "") + ">" +
          (f ? '<img src="' + esc(f) + '" alt="Simbolo: ' + esc(r[0]) + '" loading="lazy">' : '<b aria-hidden="true">' + esc(ini) + "</b>") + "</span>"; };
        var simbolo = [].concat(file || [null]).map(tondo).join("");
        return '<div class="tp-riga"><span class="tp-sotto">' + simbolo + "</span>" +
          '<span class="tp-pa">' + esc(r[0]) + (r[1] ? "<small>" + esc(r[1]) + "</small>" : "") + "</span>" +
          "<span>" + (c ? '<span class="tp-flap" data-t="' + esc(c.toUpperCase()) + '">' + esc(c.toUpperCase()) + "</span>" : nonAncora) + "</span>" +
          '<span class="tp-st ' + k + '">' + esc(r[3]) + "</span></div>";
      }).join("") + "</div></section>";
    // dati ufficiali (riempiti da avviaElezioni)
    html += '<section class="sezione" id="dati-2021">' + intestazione("Voto 2021", "Risultati ufficiali delle ultime comunali (3 e 4 ottobre 2021), pubblicati dal Comune di Bologna e scaricati in automatico ogni notte.", "citta") + '<div id="el-2021" class="griglia el-griglia"><p class="caricamento">Caricamento…</p></div></section>';
    // programmi e confronto
    var progr = E.programmi || [], prop = E.proposte || [];
    var nomiCand = (E.candidati || []).map(function (c) { return c.nome; });
    html += sezioneProgrammi(progr, "Il documento di ogni candidato o coalizione, appena viene pubblicato. Prima di allora, i punti già descritti dai giornali.",
      nomiCand.filter(function (n) { return !progr.some(function (x) { return x.candidato === n; }); }));
    // confronto
    var TEMI = ["Casa", "Mobilità e trasporti", "Sicurezza", "Ambiente e verde", "Scuola e servizi per l'infanzia", "Lavoro ed economia", "Sociale e salute", "Tasse locali e bilancio", "Cultura, turismo e università"];
    var CRITERI = [["misurabile", "Misurabile", "Dice un numero o un risultato che si può controllare dopo (es. «1.000 posti nei nidi»), non solo un'intenzione."],
      ["scadenza", "Ha una scadenza", "Dice entro quando."], ["copertura", "Dice con quali soldi", "Indica il costo e da dove arrivano i fondi."],
      ["competenza", "Lo decide il Comune", "Il Comune ha il potere di farlo da solo, oppure servono Regione, Stato o altri."], ["dato_oggi", "Punto di partenza", "Il dato ufficiale di oggi, per misurare il cambiamento."]];
    html += '<section class="sezione" id="confronto">' + intestazione("Confronto dei programmi", "Le proposte dei candidati, tema per tema, con gli stessi criteri per tutti.", "bilancia");
    html += '<div class="criteri">' + CRITERI.map(function (c) { return '<div><b>' + esc(c[1]) + "</b><span>" + esc(c[2]) + "</span></div>"; }).join("") + "</div>" +
      '<p class="periodo">Non diamo voti alle idee: se una proposta sia giusta lo decide chi vota. Verifichiamo se è <b>controllabile</b> (misura, scadenza, costo, chi decide) e mettiamo accanto il dato ufficiale di partenza. Le proposte sono riassunte con parole nostre, con il numero di pagina del programma.</p>';
    if (!prop.length) {
      html += '<p class="avviso">Il confronto partirà quando almeno due candidati avranno pubblicato il programma.</p>' +
        '<div class="tabella-scorre"><table class="tabella confronto"><thead><tr><th>Tema</th>' + nomiCand.map(function (n) { return "<th>" + esc(n) + "</th>"; }).join("") + "</tr></thead><tbody>" +
        TEMI.map(function (t) { return "<tr><td><b>" + esc(t) + "</b></td>" + nomiCand.map(function () { return '<td class="vuoto">—</td>'; }).join("") + "</tr>"; }).join("") + "</tbody></table></div>";
    } else {
      html += TEMI.filter(function (t) { return prop.some(function (x) { return x.tema === t; }); }).map(function (t) {
        return '<details class="tema-confronto" open><summary>' + esc(t) + '</summary><div class="colonne-confronto">' + nomiCand.map(function (n) {
          var ps = prop.filter(function (x) { return x.tema === t && x.candidato === n; });
          return '<div class="col-cand"><h4>' + esc(n) + "</h4>" + (ps.length ? ps.map(function (x) {
            return '<div class="proposta"><b>' + esc(x.titolo) + "</b><p>" + esc(x.testo) + (x.pagina ? ' <span class="tipo">(p. ' + esc(String(x.pagina)) + ")</span>" : "") + '</p><ul class="spunte">' +
              CRITERI.map(function (c) { var v = x[c[0]]; var ok = v && v !== "no" && (c[0] !== "competenza" || /^comune/i.test(v)); return '<li class="' + (ok ? "si" : "no") + '">' + (ok ? "✓ " : "✗ ") + esc(c[1]) + (typeof v === "string" && v !== "no" && v !== "Comune" ? ": " + esc(v) : "") + "</li>"; }).join("") + "</ul></div>";
          }).join("") : '<p class="tipo">Nessuna proposta su questo tema nel programma.</p>') + "</div>";
        }).join("") + "</div></details>";
      }).join("");
    }
    html += "</section>";
    if (!progr.length) html = html.replace(/<section class="sezione" id="programmi">[\s\S]*?<\/section>/, cantiere("programmi", "I programmi", "lente",
      "Qui ci sarà il programma ufficiale di ogni candidato sindaco, con il link alla fonte e una copia archiviata. Apre quando il primo candidato pubblica il suo.",
      ["Candidato", "Programma", "Pubblicato il", "Copia archiviata", "Proposte schedate"], nomiCand));
    if (!prop.length) html = html.replace(/<section class="sezione" id="confronto">[\s\S]*?<\/section>/, cantiere("confronto", "Confronto dei programmi", "bilancia",
      "Qui le proposte dei candidati, tema per tema, con gli stessi criteri per tutti: è misurabile, ha una scadenza, dice con quali soldi, lo decide il Comune, qual è il dato di partenza. Apre quando almeno due candidati avranno pubblicato il programma.",
      ["Tema"].concat(nomiCand), TEMI));
    return html;
  }
  function dataIt(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || "");
    if (!m) return s || "";
    var mesi = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];
    return +m[3] + " " + mesi[+m[2] - 1] + " " + m[1];
  }
  function nomeBello(s) {
    s = String(s || "");
    if (s !== s.toUpperCase()) return s;
    return s.toLowerCase().replace(/(^|[\s'’\-\/])([a-zàèéìòù])/g, function (m, a, b) { return a + b.toUpperCase(); })
      .replace(/(\s)(D|Dell|Della|Di|Del|E|Per|Con|Il|La|Le|Lo|In)(?=[\s'’])/g, function (m, sp, w) { return sp + w.toLowerCase(); });
  }
  function qCanon(n) {
    var s = slug(n || "");
    var regole = [["borgo-panigale", "Borgo Panigale-Reno"], ["reno", "Borgo Panigale-Reno"], ["navile", "Navile"], ["porto", "Porto-Saragozza"], ["saragozza", "Porto-Saragozza"],
      ["san-donato", "San Donato-San Vitale"], ["san-vitale", "San Donato-San Vitale"], ["santo-stefano", "Santo Stefano"], ["savena", "Savena"]];
    for (var i = 0; i < regole.length; i++) if (s.indexOf(regole[i][0]) >= 0) return regole[i][1];
    return null;
  }
  // ---- Voto 2021: schede nello stile di Italia/Europa (display, «Che cos'è», barre, «Come leggerlo», fonte)
  function classificaEl(righe, dec, rif, rifNome, titolo, evid) {
    var hi = Math.max.apply(null, righe.map(function (r) { return r[1]; }).concat([rif || 0])) || 1;
    return '<div class="g-titolo">' + esc(titolo) + "</div>" + '<div class="classifica cl-bo">' + righe.map(function (r, i) {
      return '<div class="cl-riga' + (r[0] === evid ? " bo" : "") + '"><span class="cl-pos">' + (i + 1) + '</span><span class="cl-nome">' + esc(r[0]) + '</span><span class="cl-bar">' +
        (rif != null ? '<i class="cl-cento" style="left:' + (rif / hi * 100).toFixed(1) + '%"></i>' : "") +
        '<b style="left:0;width:' + Math.max(r[1] / hi * 100, 0.5).toFixed(1) + '%"></b></span><span class="cl-val">' + numero(r[1], dec) + "%</span></div>";
    }).join("") + "</div>" + (rif != null ? '<p class="g-nota">La linea gialla è ' + esc(rifNome) + " (" + numero(rif, dec) + "%).</p>" : "");
  }
  function schedaEl(o) {
    return '<article class="scheda" id="' + o.id + '"><h3>' + esc(o.titolo) + "</h3>" +
      '<div class="' + clsValore(numero(o.v, o.dec)) + '">' + led(numero(o.v, o.dec)) + '<span class="pc">%</span>' + (o.sotto ? "<small>" + esc(o.sotto) + "</small>" : "") + "</div>" +
      '<div class="periodo">' + esc(o.periodo) + "</div>" +
      '<p class="definizione"><b>Che cos\'è</b> ' + esc(o.def) + "</p>" + (o.corpo || "") +
      '<div class="come lettura"><b>Come leggerlo</b><ul>' + o.frasi.filter(Boolean).map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul></div>" +
      (o.esperto ? '<div class="solo-esperto esperto-blocco"><div class="esperto-etichetta">Per esperti</div><div class="dettagli">' + o.esperto + "</div></div>" : "") +
      '<div class="fonte">Fonte: ' + o.fonti.map(function (u) { return '<a href="' + esc(u[1]) + '" target="_blank" rel="noopener">' + esc(u[0]) + "</a>"; }).join(" · ") + "</div></article>";
  }
  // simboli dei partiti: file caricati a mano dai siti ufficiali, ritagliati tondi 96x96 in img/partiti/
  var SIMBOLI_PARTITI = {
    "Azione": "img/partiti/azione.png",
    "Coalizione civica / AVS": "img/partiti/coalizione-civica.png",
    "Europa Verde": "img/partiti/europa-verde.png",
    "Forza Italia": "img/partiti/forza-italia.png",
    "Fratelli d'Italia": "img/partiti/fratelli-ditalia.png",
    "Lega": "img/partiti/lega.png",
    "Italia Viva": "img/partiti/italia-viva.png",
    "Movimento 5 Stelle": "img/partiti/movimento-5-stelle.png",
    "Noi Moderati": "img/partiti/noi-moderati.png",
    "Ora! (Alberto Forchielli)": "img/partiti/ora.png",
    "Partito Democratico": "img/partiti/partito-democratico.png",
    "Prospettiva Comune per Bologna 2027": "img/partiti/prospettiva-comune.png",
    "Sindaci d'Italia – Sud chiama Nord (Cateno De Luca)": ["img/partiti/sindaci-ditalia.png", "img/partiti/sud-chiama-nord.png"],
    "Socialisti in Movimento (sezione di Bologna)": "img/partiti/socialisti-in-movimento.png",
    "Una Nuova Bologna": "img/partiti/una-nuova-bologna.png",
    "Uniti per Bologna": "img/partiti/uniti-per-bologna.png"
  };
  // tabellone Partiti: orologio e nomi che girano a palette
  function avviaTabPartiti() {
    var ora = document.getElementById("tp-ora");
    if (!ora) return;
    var t = function () { var d = new Date(); ora.textContent = ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2); };
    t(); setInterval(t, 10000);
    if (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    var L = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    [].forEach.call(document.querySelectorAll(".tp-flap"), function (el, k) {
      var s = el.getAttribute("data-t");
      var giro = function () { var n = 0, tm = setInterval(function () { el.textContent = n < 8 ? s.replace(/[^ ]/g, function () { return L[Math.floor(Math.random() * 26)]; }) : s; if (++n > 8) clearInterval(tm); }, 55); };
      setTimeout(function () { giro(); setInterval(giro, 9000); }, k * 250);
    });
  }
  function avviaElezioni() {
    avviaTabPartiti();
    unaSezione("candidati");
    var box = document.getElementById("el-2021");
    fetch("data/elezioni.json", { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (d) {
      var c = d.comunali_2021 || {}, st = d.affluenza_storica || [];
      if (c.stato !== "ok") { box.innerHTML = '<p class="avviso">Risultati 2021 non disponibili in questo aggiornamento.</p>'; return; }
      var dataset = function (u) { return u.split("/dataset/")[1].replace(/\/$/, ""); };
      var fComune = function (parola) { return c.fonti.filter(function (u) { return u.indexOf(parola) >= 0; }).map(function (u) { return ["Comune di Bologna, open data: " + dataset(u), u]; }); };
      var Q = (c.quartieri || []).slice(), h = "";
      // 1. affluenza
      var p2011 = st.filter(function (a) { return a.anno === 2011; })[0];
      var qa = Q.slice().sort(function (a, b) { return b.affluenza - a.affluenza; });
      var fr = ["Al primo turno del 2021 ha votato il " + numero(c.affluenza, 2) + "% degli elettori: " + numero(c.votanti, 0) + " votanti su " + numero(c.elettori, 0) + " iscritti."];
      if (p2011) fr.push("Alle comunali del 2011 era il " + numero(p2011.affluenza, 2) + "%: nel 2021 " + numero(Math.abs(c.affluenza - p2011.affluenza), 2) + " punti in " + (c.affluenza < p2011.affluenza ? "meno" : "più") + ".");
      if (qa.length) fr.push("Il quartiere con l'affluenza più alta è " + qa[0].quartiere + " (" + numero(qa[0].affluenza, 1) + "%), quello con la più bassa " + qa[qa.length - 1].quartiere + " (" + numero(qa[qa.length - 1].affluenza, 1) + "%).");
      h += schedaEl({ id: "affluenza", titolo: "Affluenza", v: c.affluenza, dec: 2, sotto: "degli elettori", periodo: c.data + ", primo turno",
        def: "È la quota degli elettori iscritti nelle liste del Comune che sono andati a votare. Si conta alla chiusura dei seggi; il ballottaggio, se c'è, è un voto a parte.",
        corpo: barreConfronto([{ chi: "Bologna", quando: "2021", v: c.affluenza, cls: "it" }, p2011 ? { chi: "Bologna", quando: "2011", v: p2011.affluenza, cls: "prima" } : null], 2, "%") +
          (qa.length ? classificaEl(qa.map(function (q) { return [q.quartiere, q.affluenza]; }), 1, c.affluenza, "l'affluenza di tutta Bologna", "Per quartiere · 2021", null) : ""),
        frasi: fr,
        esperto: '<table><tr><th>Anno</th><th>Elettori</th><th>Votanti</th><th>Affluenza</th></tr>' + st.map(function (a) { return "<tr><td>" + a.anno + "</td><td>" + numero(a.elettori, 0) + "</td><td>" + numero(a.votanti, 0) + "</td><td>" + numero(a.affluenza, 2) + "%" + (a.ricostruito ? " *" : "") + "</td></tr>"; }).join("") + "</table>" +
          '<p class="nota-dati"><b>I dati</b> Solo gli anni in cui il Comune pubblica l\'affluenza per sezione; per ora 2011 e 2021.' + (st.some(function (a) { return a.ricostruito; }) ? " * Anno ricostruito sommando le sezioni." : "") +
          (c.quartieri_non_attribuiti ? " " + numero(c.quartieri_non_attribuiti.elettori, 0) + " elettori di sezioni speciali (ospedali, luoghi di cura) sono nel totale di Bologna ma in nessun quartiere." : "") + "</p>",
        fonti: fComune("affluenza").concat(st.filter(function (a) { return a.anno !== 2021; }).map(function (a) { return ["Comune di Bologna, open data: " + dataset(a.fonte), a.fonte]; })) });
      // 2. sindaco
      var S = c.sindaci, primo = S[0], secondo = S[1];
      var frS = [nomeBello(primo.nome) + " ha avuto il " + numero(primo.perc, 2) + "% dei voti validi (" + numero(primo.voti, 0) + " voti su " + numero(c.voti_validi_sindaco, 0) + ")."];
      if (secondo) frS.push("Il secondo, " + nomeBello(secondo.nome) + ", ha avuto il " + numero(secondo.perc, 2) + "%: " + numero(primo.perc - secondo.perc, 2) + " punti di distanza.");
      frS.push(primo.perc > 50 ? "Con più del 50% dei voti validi il sindaco è eletto al primo turno, senza ballottaggio." : "Nessuno ha superato il 50%: si è andati al ballottaggio tra i primi due.");
      var top2 = S.slice(0, 2).map(function (x) { return x.nome; });
      h += schedaEl({ id: "sindaco-2021", titolo: "Il voto per il sindaco", v: primo.perc, dec: 2, sotto: nomeBello(primo.nome), periodo: c.data + ", primo turno",
        def: "È la percentuale dei voti validi andata a ogni candidato sindaco. Sono esclusi schede bianche e nulle. Nei Comuni sopra i 15.000 abitanti chi supera il 50% è eletto subito.",
        corpo: classificaEl(S.map(function (x) { return [nomeBello(x.nome), x.perc]; }), 2, 50, "la soglia del 50%", "Tutti i candidati · % dei voti validi", nomeBello(primo.nome)),
        frasi: frS,
        esperto: "<table><tr><th>Candidato</th><th>Voti</th><th>%</th></tr>" + S.map(function (x) { return "<tr><td>" + esc(nomeBello(x.nome)) + "</td><td>" + numero(x.voti, 0) + "</td><td>" + numero(x.perc, 2) + "%</td></tr>"; }).join("") + "</table>" +
          (Q.length ? "<table><tr><th>Quartiere</th>" + top2.map(function (n) { return "<th>" + esc(nomeBello(n)) + "</th>"; }).join("") + "</tr>" + Q.map(function (q) { return "<tr><td>" + esc(q.quartiere) + "</td>" + top2.map(function (n) { return "<td>" + (q.sindaci[n] != null ? numero(q.sindaci[n], 1) + "%" : "–") + "</td>"; }).join("") + "</tr>"; }).join("") + "</table>" : ""),
        fonti: fComune("sindaci") });
      // 3. liste
      if (c.liste && c.liste.length) {
        var Li = c.liste, sum3 = Li.slice(0, 3).reduce(function (t, l) { return t + l.perc; }, 0);
        h += schedaEl({ id: "liste-2021", titolo: "Il voto alle liste", v: Li[0].perc, dec: 2, sotto: nomeBello(Li[0].nome), periodo: c.data + ", Consiglio comunale",
          def: "È la percentuale dei voti validi andata a ogni lista per il Consiglio comunale. Si può votare solo il sindaco senza scegliere una lista: per questo i voti alle liste sono meno di quelli ai sindaci.",
          corpo: classificaEl(Li.slice(0, 10).map(function (l) { return [nomeBello(l.nome), l.perc]; }), 2, null, "", "Le prime " + Math.min(10, Li.length) + " liste su " + Li.length + " · % dei voti validi", nomeBello(Li[0].nome)),
          frasi: ["La prima lista ha avuto il " + numero(Li[0].perc, 2) + "% dei voti validi alle liste (" + numero(Li[0].voti, 0) + " voti su " + numero(c.voti_validi_liste, 0) + ").",
            "Le prime tre liste insieme fanno il " + numero(sum3, 2) + "%.", "Voti validi alle liste: " + numero(c.voti_validi_liste, 0) + "; ai candidati sindaco: " + numero(c.voti_validi_sindaco, 0) + "."],
          esperto: "<table><tr><th>Lista</th><th>Voti</th><th>%</th></tr>" + Li.map(function (l) { return "<tr><td>" + esc(nomeBello(l.nome)) + "</td><td>" + numero(l.voti, 0) + "</td><td>" + numero(l.perc, 2) + "%</td></tr>"; }).join("") + "</table>",
          fonti: fComune("liste") });
      }
      box.innerHTML = h;
    }).catch(function () { box.innerHTML = '<p class="avviso">Dati non ancora disponibili: arrivano con il prossimo aggiornamento notturno.</p>'; });
  }

  // ---- Banner «Quando si vota» con due timer piccoli (comunali e politiche)
  // Comunali: turno ordinario tra il 15 aprile e il 15 giugno (legge 182/1991, art. 1); il timer conta fino all'apertura della finestra.
  // Politiche: le Camere durano 5 anni dalla prima riunione (13 ottobre 2022, art. 60 Cost.); si vota entro 70 giorni dalla fine (art. 61).
  var DATE_VOTO = { S: ["2027-04-15", "Comunali Bologna", "all'apertura della finestra del voto (15 aprile 2027)"],
    G: ["2027-10-13", "Politiche", "alla fine naturale della legislatura (13 ottobre 2027)"] };
  function giorniA(iso) { var p = iso.split("-"), oggi = new Date(), t = new Date(+p[0], +p[1] - 1, +p[2]); oggi.setHours(0, 0, 0, 0); return Math.round((t - oggi) / 864e5); }
  // conto alla rovescia fino alla mezzanotte (ora del browser) del giorno indicato
  function tempoA(iso) {
    var p = iso.split("-"), ms = new Date(+p[0], +p[1] - 1, +p[2]) - new Date();
    if (ms <= 0) return "0";
    var min = Math.floor(ms / 6e4), g = Math.floor(min / 1440), h = Math.floor(min / 60) % 24, m = min % 60;
    var due = function (n) { return (n < 10 ? "0" : "") + n; };
    return led(numero(g, 0)) + '<small>g</small> ' + due(h) + '<small>h</small> ' + due(m) + '<small>m</small>';
  }
  var timerVotoAvviato = false;
  function avviaTimerVoto() {
    if (timerVotoAvviato) return; timerVotoAvviato = true;
    setInterval(function () {
      [].forEach.call(document.querySelectorAll(".tv-led[data-a]"), function (el) { var t = tempoA(el.dataset.a); if (el.innerHTML !== t) el.innerHTML = t; });
    }, 1000);
  }
  function bannerVoto(chi, testo) {
    var timer = ["S", "G"].map(function (k) {
      var d = DATE_VOTO[k], g = giorniA(d[0]);
      return '<div class="timer-voto' + (k === chi ? " qui" : "") + '"><span class="tv-chi">' + esc(d[1]) + '</span><span class="tv-led" data-a="' + d[0] + '">' + tempoA(d[0]) + '</span><span class="tv-cosa">giorni, ore e minuti ' + esc(d[2]) + "</span></div>";
    }).join("");
    setTimeout(avviaTimerVoto, 0);
    return '<div class="data-voto"><b>Quando si vota</b><div class="dv-testo">' + esc(testo) + '</div><div class="dv-timer">' + timer + "</div>" +
      '<p class="dv-nota">Le date esatte non sono ancora fissate: i timer contano fino alla prima data prevista dalle regole. Fonti: <a href="https://www.normattiva.it/eli/id/1991/06/18/091G0220/CONSOLIDATED/20210309" target="_blank" rel="noopener">legge 182/1991, art. 1</a> · <a href="https://www.senato.it/istituzione/la-costituzione/parte-ii/titolo-i/sezione-i" target="_blank" rel="noopener">Costituzione, art. 60 e 61</a>.</p></div>';
  }
  // ---- Fermata «in costruzione»: cantiere animato + la tabella che ci sarà, ancora vuota
  function cantiere(id, titolo, ic, testo, colonne, righe) {
    var gru = '<svg class="gru" viewBox="0 0 220 150" aria-hidden="true"><rect x="40" y="20" width="10" height="126" fill="#2B2218"/>' +
      [0, 1, 2, 3, 4, 5, 6].map(function (i) { return '<path d="M40 ' + (30 + i * 16) + 'l10 8M50 ' + (30 + i * 16) + 'l-10 8" stroke="#FFC21A" stroke-width="2"/>'; }).join("") +
      '<g class="gru-braccio"><rect x="10" y="14" width="190" height="8" fill="#534AB7"/><rect x="14" y="22" width="22" height="14" fill="#2B2218"/>' +
      '<g class="gru-gancio"><line x1="160" y1="22" x2="160" y2="70" stroke="#2B2218" stroke-width="1.5"/><rect x="138" y="70" width="44" height="22" rx="2" fill="#FFFDF8" stroke="#2B2218" stroke-width="2"/>' +
      '<path d="M138 77h44M138 84h44M153 70v22M168 70v22" stroke="#2B2218" stroke-width="1"/></g></g><circle class="gru-luce" cx="45" cy="12" r="5" fill="#FF8A00"/>' +
      '<rect x="20" y="140" width="200" height="8" fill="#2B2218"/><path d="M110 140l8-22l8 22z" fill="#FF8A00"/><path d="M113 132h10M115 125h6" stroke="#fff" stroke-width="2.5"/></svg>';
    return '<section class="sezione" id="' + id + '">' + intestazione(titolo, "Fermata in costruzione", ic) +
      '<div class="cantiere"><div class="nastro"><span>LAVORI IN CORSO · LAVORI IN CORSO · LAVORI IN CORSO · LAVORI IN CORSO · LAVORI IN CORSO · LAVORI IN CORSO · </span></div>' +
      '<div class="cantiere-corpo">' + gru + '<div><div class="cartello-lavori">LAVORI IN CORSO</div><p>' + esc(testo) + "</p></div></div>" +
      '<div class="g-titolo">Cosa ci sarà qui</div><div class="tabella-scorre"><table class="tabella futura"><thead><tr>' + colonne.map(function (c) { return "<th>" + esc(c) + "</th>"; }).join("") + "</tr></thead><tbody>" +
      (righe && righe.length ? righe : [1, 2, 3, 4]).map(function (r) { return "<tr>" + colonne.map(function (c, i) { return "<td>" + (i === 0 && typeof r === "string" ? "<b>" + esc(r) + "</b>" : "<i></i>") + "</td>"; }).join("") + "</tr>"; }).join("") +
      '</tbody></table></div><div class="nastro basso"><span>LAVORI IN CORSO · LAVORI IN CORSO · LAVORI IN CORSO · LAVORI IN CORSO · LAVORI IN CORSO · LAVORI IN CORSO · </span></div></div></section>';
  }
  // una fermata alla volta, come Italia, Europa e Bologna: si vede solo la sezione scelta dall'indirizzo
  function unaSezione(prima) {
    var sez = [].slice.call(document.querySelectorAll("#contenuto section.sezione[id]"));
    var h = decodeURIComponent((location.hash || window.ANTEPRIMA_HASH || "").slice(1)), scelta = sez.filter(function (x) { return x.id === h; })[0] || document.getElementById(prima) || sez[0];
    sez.forEach(function (x) { x.hidden = x !== scelta; });
    document.querySelectorAll(".sottomenu a").forEach(function (a) { a.classList.toggle("attivo", a.getAttribute("href") === "#" + (scelta && scelta.id)); });
  }

  // ---- programmi: documento ufficiale se c'è, altrimenti i punti riportati dalla stampa (sempre con le fonti).
  // Mosaico: il nome su un cartello di stazione, una tessera per ogni punto, colore fisso per tema.
  var TEMI_COL = [["casa", /casa|urbanistic|abitar/i], ["sicurezza", /sicurezz|decoro/i], ["mobilita", /mobilit|trasport|traffic/i], ["ambiente", /ambient|verde|clima/i],
    ["economia", /economi|lavoro|tasse|fisco|turismo|aeroport/i], ["istituzioni", /giunta|nomine|appalti|giustizia|opere/i], ["quartieri", /quartier|cultura/i],
    ["welfare", /sanit|scuola|welfare/i], ["mondo", /immigra|cittadinanza|esteri|difesa/i]];
  var LEGENDA_TEMI = [["casa", "Casa"], ["sicurezza", "Sicurezza"], ["mobilita", "Mobilità"], ["ambiente", "Ambiente"], ["economia", "Economia e lavoro"], ["istituzioni", "Istituzioni"], ["quartieri", "Quartieri e cultura"], ["welfare", "Sanità e scuola"], ["mondo", "Esteri e immigrazione"], ["altro", "Altro"]];
  function colTema(t) { for (var i = 0; i < TEMI_COL.length; i++) if (TEMI_COL[i][1].test(t || "")) return TEMI_COL[i][0]; return "altro"; }
  function statoProgr(p) { return p.stato === "documento" ? "UFFICIALE" : p.stato === "preparazione" ? "IN PREPARAZIONE" : "DA CONFERMARE"; }
  function puntiProgr(p) { return (p.punti || []).length ? p.punti : [{ tema: "In preparazione", testo: p.descrizione || "" }]; }
  function fontiProgr(p) { return (p.fonti || []).length ? '<p class="pm-fonti">Fonti: ' + p.fonti.map(function (f) { return '<a href="' + esc(f.url) + '" target="_blank" rel="noopener">' + esc(f.testata) + (f.data ? ", " + esc(dataIt(f.data)) : "") + "</a>"; }).join(" · ") + "</p>" : ""; }
  function corpoProgrammi(lista, mancanti) {
    var usati = {}; lista.forEach(function (p) { puntiProgr(p).forEach(function (x) { usati[colTema(x.tema)] = 1; }); });
    return '<div class="pm-leg">' + LEGENDA_TEMI.filter(function (l) { return usati[l[0]]; }).map(function (l) { return '<span class="t-' + l[0] + '">' + l[1] + "</span>"; }).join("") + '</div><div class="pm">' +
      lista.map(function (p) {
        return '<div class="pm-g"><div class="pm-cart"><b>' + esc(p.chi) + "</b><small>" + esc(statoProgr(p)) + (p.data ? " · " + esc(dataIt(p.data)) : "") + "</small></div>" +
          (p.url ? '<p class="pm-doc"><a href="' + esc(p.url) + '" target="_blank" rel="noopener">' + esc(p.titolo || "Leggi il programma") + "</a></p>" : "") +
          '<div class="pm-t">' + puntiProgr(p).map(function (x) { return '<div class="pm-c t-' + colTema(x.tema) + '"><b>' + esc(x.tema || "") + "</b><span>" + esc(x.testo) + "</span></div>"; }).join("") + "</div>" +
          (p.nota ? '<p class="pm-nota">' + esc(p.nota) + "</p>" : "") + fontiProgr(p) + "</div>";
      }).join("") +
      (mancanti || []).map(function (n) { return '<div class="pm-g manca"><div class="pm-cart cant"><b>' + esc(n) + '</b><small>IN COSTRUZIONE</small></div><div class="pm-t"><div class="pm-c cant"><b>Lavori in corso</b><span>Programma non ancora presentato.</span></div></div></div>'; }).join("") + "</div>";
  }
  function sezioneProgrammi(lista, sotto, mancanti) {
    return '<section class="sezione" id="programmi">' + intestazione("I programmi", sotto, "lente") + corpoProgrammi(lista, mancanti) +
      '<p class="periodo">Il sito non dà voti alle proposte. Finché un programma non è pubblicato per intero riportiamo solo i punti descritti dalla stampa, ciascuno con la fonte, e li aggiorniamo quando escono altri dettagli o il testo ufficiale.</p></section>';
  }

  function paginaGoverno() {
    var nomiCoal = ["Centrodestra", "Centrosinistra", "Movimento 5 Stelle", "Altre liste"];
    var progG = ((DATI && DATI.manuale && DATI.manuale.politiche_2027) || {}).programmi || [];
    return '<h1 class="titolo-pagina">Elezioni politiche 2027</h1>' +
      '<nav class="sottomenu" aria-label="Sezioni della pagina"><a href="#candidati-premier">Candidati premier</a><a href="#coalizioni">Coalizioni e partiti</a><a href="#voto-2022">Voto 2022</a><a href="#programmi">Programmi</a><a href="#confronto">Confronto</a></nav>' +
      bannerVoto("G", "Si eleggono Camera e Senato. Il presidente del Consiglio lo nomina poi il presidente della Repubblica e deve avere la fiducia delle Camere. La riforma per l'elezione diretta del presidente del Consiglio («premierato») non è in vigore: se cambiasse prima del voto, questa pagina lo dirà con la fonte.") +
      cantiere("candidati-premier", "Candidati premier", "voto", "Qui chi si propone come presidente del Consiglio, coalizione per coalizione, con le fonti. Apre quando i partiti presentano i loro nomi.", ["Coalizione", "Candidato premier", "Annunciato il", "Fonti"], nomiCoal) +
      '<section class="sezione" id="coalizioni">' + intestazione("Coalizioni e partiti", "Come si sono presentati nel 2022, dal riepilogo ufficiale della Camera. Le alleanze per il 2027 non sono ancora state annunciate.", "bilancia") +
      '<div class="cantiere-mini"><span class="cartello-lavori">LAVORI IN CORSO</span> Le coalizioni del 2027 compariranno qui quando i partiti le presenteranno, con le fonti. Intanto, per confronto, quelle del 2022.</div>' +
      '<div id="coal-2022" class="griglia el-griglia"><p class="caricamento">Caricamento…</p></div></section>' +
      '<section class="sezione" id="voto-2022">' + intestazione("Voto 2022", "Risultati ufficiali delle ultime politiche (25 settembre 2022): Camera dal riepilogo della Camera dei deputati, Senato dall'Archivio storico del Ministero dell'Interno.", "palazzo") +
      '<div id="pol-2022" class="griglia el-griglia"><p class="caricamento">Caricamento…</p></div></section>' +
      (progG.length ? sezioneProgrammi(progG, "I programmi delle coalizioni e dei partiti. Prima del testo ufficiale, i punti già descritti dai giornali.",
        nomiCoal.filter(function (n) { return n !== "Movimento 5 Stelle" && !progG.some(function (x) { return x.coalizione === n; }); })) :
      cantiere("programmi", "I programmi", "lente", "Qui i programmi ufficiali delle coalizioni e dei partiti, con il link alla fonte e una copia archiviata. Apre quando vengono depositati.", ["Coalizione", "Programma", "Pubblicato il", "Copia archiviata"], nomiCoal)) +
      cantiere("confronto", "Confronto dei programmi", "bilancia", "Qui le proposte messe a confronto tema per tema, con gli stessi criteri per tutti. Apre quando ci saranno almeno due programmi.", ["Tema"].concat(nomiCoal.slice(0, 3)), ["Lavoro", "Tasse", "Sanità", "Casa", "Energia"]);
  }
  // coalizioni 2022: composizione e cifra dal file della Camera; le liste da sole insieme in una scheda
  function coalizioni2022(c) {
    var box = document.getElementById("coal-2022");
    if (!box) return;
    if (c.stato !== "ok" || !(c.coalizioni || []).length || !c.coalizioni[0].liste) { box.innerHTML = '<p class="avviso">Le coalizioni del 2022 arrivano con il prossimo aggiornamento automatico.</p>'; return; }
    var perSigla = {}; c.liste.forEach(function (l) { perSigla[l.sigla] = l; });
    var inCoal = {};
    var schede = c.coalizioni.map(function (k, i) {
      var L = k.liste.map(function (s) { inCoal[s] = 1; return perSigla[s]; }).filter(Boolean).sort(function (a, b) { return b.perc - a.perc; });
      return schedaEl({ id: "coal-" + i, titolo: "Coalizione " + (i + 1) + " · " + L.length + " liste", v: k.perc, dec: 2, sotto: L.map(function (l) { return l.nome; }).join(", "), periodo: c.data + ", Camera, parte proporzionale",
        def: "Una coalizione è un gruppo di liste collegate che presentano candidati comuni nei collegi uninominali. Nel file della Camera si chiama «" + k.nome + "».",
        corpo: classificaEl(L.map(function (l) { return [l.nome, l.perc]; }), 2, 3, "la soglia del 3% per le liste", "Le liste della coalizione · % della cifra elettorale nazionale", L[0] ? L[0].nome : null),
        frasi: ["La coalizione ha avuto il " + numero(k.perc, 2) + "% (" + numero(k.voti, 0) + ").", "La lista più votata della coalizione è " + (L[0] ? L[0].nome + " con il " + numero(L[0].perc, 2) + "%" : "—") + ".", "Per la Camera una coalizione supera lo sbarramento con il 10%, ma contano solo le sue liste che hanno almeno l'1%."],
        fonti: [["Camera dei deputati, risultati elettorali 2022 (CSV)", c.fonti[0]]] });
    });
    var sole = c.liste.filter(function (l) { return !inCoal[l.sigla] && l.perc >= 1; });
    if (sole.length) schede.push(schedaEl({ id: "coal-sole", titolo: "Liste da sole", v: sole.reduce(function (t, l) { return t + l.perc; }, 0), dec: 2, sotto: "liste fuori dalle coalizioni con almeno l'1%", periodo: c.data + ", Camera, parte proporzionale",
      def: "Le liste che nel 2022 si sono presentate senza coalizione. Qui solo quelle con almeno l'1%; la classifica completa è nella fermata Voto 2022.",
      corpo: classificaEl(sole.map(function (l) { return [l.nome, l.perc]; }), 2, 3, "la soglia del 3% per le liste", "Liste fuori dalle coalizioni · % della cifra elettorale nazionale", sole[0].nome),
      frasi: [sole.length + " liste fuori dalle coalizioni hanno avuto almeno l'1%.", "Per una lista da sola la soglia di sbarramento della Camera è il 3%."],
      fonti: [["Camera dei deputati, risultati elettorali 2022 (CSV)", c.fonti[0]]] }));
    box.innerHTML = schede.join("");
  }
  function avviaGoverno() {
    unaSezione("voto-2022");
    var box = document.getElementById("pol-2022");
    fetch("data/elezioni.json", { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (d) {
      var c = ((d.politiche_2022 || {}).camera) || {}, sen = ((d.politiche_2022 || {}).senato) || {};
      coalizioni2022(c);
      var cl = ((d.politiche_2022 || {}).camera_liste) || {};
      // Camera e Senato con la stessa misura: voti alla lista dal file open data del Ministero, sommati comune per comune
      var schedaRamo = function (x, id, titolo, extra) {
        var S = x.liste;
        return schedaEl({ id: id, titolo: titolo, v: S[0].perc, dec: 2, sotto: nomeBello(S[0].nome), periodo: x.data + ", " + x.area,
          def: "È la quota di ogni lista sul totale dei voti alle liste, in " + x.area.replace(/^Italia/, "tutta Italia") + ". Il sito somma comune per comune il file open data ufficiale del Ministero dell'Interno. Qui contano i voti dati alla lista, come per l'altra Camera, così i due rami si confrontano allo stesso modo." + (extra || ""),
          corpo: classificaEl(S.slice(0, 12).map(function (l) { return [nomeBello(l.nome), l.perc]; }), 2, 3, "la soglia di sbarramento del 3% per le liste", "Le prime " + Math.min(12, S.length) + " liste su " + S.length + " · % dei voti alle liste", nomeBello(S[0].nome)),
          frasi: ["La prima lista ha avuto il " + numero(S[0].perc, 2) + "% (" + numero(S[0].voti, 0) + " voti su " + numero(x.voti_liste, 0) + ").", (x.coalizioni || []).length ? "Le coalizioni: " + x.coalizioni.map(function (k) { return numero(k.perc, 2) + "% (" + k.liste.map(nomeBello).join(", ") + ")"; }).join("; ") + "." : "", S.filter(function (l) { return l.perc >= 3; }).length + " liste hanno superato il 3%."],
          esperto: "<table><tr><th>Lista</th><th>Voti</th><th>%</th></tr>" + S.map(function (l) { return "<tr><td>" + esc(nomeBello(l.nome)) + "</td><td>" + numero(l.voti, 0) + "</td><td>" + numero(l.perc, 2) + "%</td></tr>"; }).join("") + "</table>",
          fonti: [["Ministero dell'Interno, Eligendo open data: file " + x.file, x.fonti[0]], ["Archivio storico delle elezioni, 25/09/2022, area Italia", x.fonti[1]]] });
      };
      var schedaSenato = function () {
        if (sen.stato !== "ok") return "";
        return schedaRamo(sen, "senato-2022", "Senato: il voto alle liste", " Le pagine del Ministero aggiungono anche la quota dei voti dati solo al candidato del collegio: per Fratelli d'Italia 7.168.875 voti e 26,00%, qui 6.975.727 e 26,22%.");
      };
      if (cl.stato === "ok") {
        box.innerHTML = schedaRamo(cl, "camera-2022", "Camera: il voto alle liste", c.stato === "ok" ? " Per i seggi conta la «cifra elettorale», che aggiunge la quota dei voti dati solo al candidato del collegio: con quella, dal riepilogo della Camera, la prima lista ha il " + numero(c.liste[0].perc, 2) + "%." : "") + schedaSenato();
        return;
      }
      if (c.stato !== "ok") { box.innerHTML = '<p class="avviso">I risultati del 2022 arrivano con il prossimo aggiornamento automatico (ogni notte): il programma li scarica dal sito della Camera e li controlla prima di pubblicarli.</p>'; return; }
      var Li = c.liste, sum3 = Li.slice(0, 3).reduce(function (t, l) { return t + l.perc; }, 0);
      box.innerHTML = schedaEl({ id: "camera-2022", titolo: "Camera: il voto alle liste", v: Li[0].perc, dec: 2, sotto: nomeBello(Li[0].nome), periodo: c.data + ", " + c.ramo,
        def: "È la quota di ogni lista nella parte proporzionale della Camera, sulle " + c.circoscrizioni + " circoscrizioni del riepilogo nazionale pubblicato dalla Camera. Si usa la «cifra elettorale»: i voti dati alla lista più la sua quota dei voti dati solo al candidato del collegio uninominale.",
        corpo: classificaEl(Li.slice(0, 12).map(function (l) { return [nomeBello(l.nome), l.perc]; }), 2, 3, "la soglia di sbarramento del 3% per le liste", "Le prime " + Math.min(12, Li.length) + " liste su " + Li.length + " · % della cifra elettorale", nomeBello(Li[0].nome)),
        frasi: ["La prima lista ha avuto il " + numero(Li[0].perc, 2) + "% dei voti alle liste (" + numero(Li[0].voti, 0) + " su " + numero(c.cifra_totale_liste, 0) + ").",
          "Le prime tre liste insieme fanno il " + numero(sum3, 2) + "%.", c.elettori && c.votanti ? "Hanno votato " + numero(c.votanti, 0) + " elettori su " + numero(c.elettori, 0) + " (" + numero(100 * c.votanti / c.elettori, 1) + "%)." : "", (c.coalizioni || []).length ? "Coalizioni: " + c.coalizioni.map(function (k) { return k.nome + " " + numero(k.perc, 2) + "%"; }).join("; ") + "." : "", Li.filter(function (l) { return l.perc >= 3; }).length + " liste hanno superato il 3%."],
        esperto: "<table><tr><th>Lista</th><th>Voti</th><th>%</th></tr>" + Li.map(function (l) { return "<tr><td>" + esc(nomeBello(l.nome)) + "</td><td>" + numero(l.voti, 0) + "</td><td>" + numero(l.perc, 2) + "%</td></tr>"; }).join("") + "</table>" +
          '<p class="nota-dati"><b>I dati</b> Le percentuali sono calcolate dal sito sul totale dei voti alle liste del riepilogo; possono differire di qualche centesimo da quelle ufficiali, che per la soglia usano regole proprie (per esempio le liste in coalizione).</p>',
        fonti: [["Camera dei deputati, risultati elettorali 2022 (CSV)", c.fonti[0]], ["pagina dei file", c.fonti[1]]] }) + schedaSenato();
    }).catch(function () { box.innerHTML = '<p class="avviso">Dati non ancora disponibili: arrivano con il prossimo aggiornamento notturno.</p>'; });
  }

  // ---------------------------------------------------------- METODO
  // Metodo e fonti: non è una pagina, si apre in fondo a ogni pagina
  var METODO_HTML = "<section class=\"sezione\">\n    <div class=\"metodo\">\n      <p id=\"metodo-autore\"><strong>Come è stato fatto.</strong> Il sito (codice, programmi che scaricano e controllano i dati, analisi e testi) è stato realizzato con <b>Claude</b>, un'intelligenza artificiale di Anthropic. L'idea è dell'autore del progetto, che ha scelto argomenti, fonti e impostazione e ha guidato e rivisto il lavoro passo per passo. I numeri non sono scritti a mano dall'IA: li scaricano ogni giorno i programmi dalle fonti ufficiali indicate, con controlli automatici di plausibilità. Un'IA può comunque sbagliare: se trovi un errore, segnalalo.</p><p><strong>Da dove vengono i numeri.</strong> I dati su Italia e Unione europea arrivano da <a href=\"https://ec.europa.eu/eurostat\">Eurostat</a>, l'ufficio statistico dell'UE, che pubblica i dati trasmessi dall'Istat in forma armonizzata: così Italia e media UE sono confrontabili. Ogni scheda indica il codice della tabella e, in modalità esperto, il link all'interrogazione esatta. I dati su Bologna (residenti, abitazioni, quartieri, elezioni) arrivano dal portale open data del Comune; i pochi inseriti a mano, come la sicurezza stradale, riportano fonte e data di verifica.</p>\n      <p><strong>Come si aggiorna.</strong> Ogni notte un programma scarica di nuovo tutte le tabelle. Quasi nessun dato cambia ogni giorno: i prezzi escono ogni mese, il PIL ogni trimestre, nascite, morti e reati ogni anno e con mesi di ritardo. Per questo ogni scheda dice a quale periodo si riferisce il dato.</p>\n      <p><strong>Quando qualcosa non funziona.</strong> Se una fonte non risponde, il sito non inventa nulla: mostra l'ultimo dato buono con l'etichetta «non aggiornato», oppure «non disponibile».</p>\n      <p><strong>Chi decide cosa.</strong> Le indicazioni su quale livello di governo ha la leva principale su ogni dato sono una sintesi semplificata: molte competenze sono condivise. La pagina <a href=\"chi-decide.html\">Chi decide cosa</a> spiega i dettagli.</p>\n      <p><strong>Bologna.</strong> I dati del Comune vengono letti dal portale open data. Prima di essere pubblicati passano un controllo di plausibilità (per esempio, la somma dei residenti dei quartieri deve coincidere con il totale e risultare credibile per Bologna); se il controllo fallisce, il dato non viene mostrato.</p>\n      <p><strong>Cosa il sito non fa.</strong> Non dà giudizi su partiti o persone e non pubblica verdetti automatici su articoli o dichiarazioni.</p>\n      <p id=\"metodo-radar\"><strong>Come funziona la pagina Stampa.</strong> Ogni mattina il sito legge i feed RSS pubblici di 8 testate (ANSA, Corriere della Sera, la Repubblica, Il Sole 24 Ore, La Stampa, Il Messaggero, Il Fatto Quotidiano, il Resto del Carlino) e prende solo titolo, link e data degli articoli. Tiene i titoli che parlano di temi misurati dal sito, riconosciuti da parole chiave, e li conserva per 14 giorni. Per ogni titolo mostra i dati ufficiali più recenti sul tema. Se il titolo, o il breve sommario che la testata allega al feed, contiene un numero su un indicatore del sito, lo confronta con il dato ufficiale e dice solo se coincide, se coincide con un dato precedente o se è diverso: un valore diverso può dipendere da una misura, un periodo o un territorio diversi, ed è un invito a controllare, non un errore accertato. Previsioni, dati di altri paesi o di singole regioni sono segnati come non confrontabili. Il sommario serve solo a cercare il numero e non viene ripubblicato. «In evidenza oggi» mostra un titolo per ciascuno dei temi più presenti nella settimana, scelto preferendo quelli con un numero da confrontare o con una dichiarazione.</p>\n      <p><strong>Limiti da conoscere.</strong> Le definizioni europee a volte differiscono da quelle citate nei comunicati Istat (le note lo segnalano). I dati recenti sono spesso provvisori e vengono rivisti. I reati denunciati non sono tutti i reati commessi.</p>\n    </div>\n  </section>";
  function impostaMetodo() {
    var d = document.getElementById("metodo");
    if (!d) return;
    var riempi = function () { var c = d.querySelector(".metodo-corpo"); if (c && !c.innerHTML) c.innerHTML = METODO_HTML; };
    d.addEventListener("toggle", riempi);
    var apri = function () {
      var h = location.hash.slice(1);
      if (h === "metodo" || h.indexOf("metodo-") === 0) {
        d.open = true; riempi();
        setTimeout(function () { var el = document.getElementById(h); if (el) el.scrollIntoView(); }, 50);
      }
    };
    window.addEventListener("hashchange", apri);
    apri();
  }

  // ---------------------------------------------------------- avvio
  function impostaLivello(esperto) {
    document.body.classList.toggle("esperto", esperto);
    document.getElementById("btn-base").setAttribute("aria-pressed", String(!esperto));
    document.getElementById("btn-esperto").setAttribute("aria-pressed", String(esperto));
    try { localStorage.setItem("livello", esperto ? "esperto" : "base"); } catch (e) { /* non disponibile */ }
  }

  var RENDER = {
    home: paginaHome, italia: paginaItalia, verifica: paginaVerifica, "chi-decide": paginaChiDecide, bologna: paginaBologna,
    europa: paginaEuropa, analisi: paginaAnalisi, casa: paginaCasa, calcolatrice: paginaCalcolatrice, elezioni: paginaElezioni, governo: paginaGoverno
  };
  var DOPO = { italia: function () { avviaMappaRegioni(); riempiRadarMini(); }, home: avviaHome, bologna: avviaMappaBologna, europa: avviaEuropa, analisi: avviaAnalisi, elezioni: avviaElezioni, governo: avviaGoverno, verifica: avviaVerifica, calcolatrice: avviaCalcolatrice };

  // pagina di benvenuto: si apre cliccando la linea (pagina senza #); banchina in vetro che si apre sul manifesto
  var BENVENUTO = {"italia": ["M1", "Italia", "#00703C", "Benvenuti alla fermata Italia! Qui trovi una diramazione fitta di sotto-fermate che rispondono con dati e analisi a domande, dubbi o semplici curiosità sul nostro Bel Paese: dalla moneta all'economia, dalla società all'energia e all'ambiente. Cosa aspetti? Corri a prendere la metro!"], "bologna": ["M2", "Bologna", "#C8102E", "Benvenuti alla fermata Bologna! Questa linea attraversa la città sotto le Due Torri: quanti siamo e come cambiamo, quanto si guadagna e quanto costa la casa, come ci si muove e che aria si respira, fino alla mappa dei quartieri. Tutto con i dati del Comune e di Eurostat. Pronti? Si parte!"], "europa": ["M3", "Europa", "#2346A8", "Benvenuti alla fermata Europa! Qui l'Italia si mette a confronto con gli altri 26 paesi dell'Unione: prezzi, crescita, lavoro, salute, sicurezza, energia e ambiente, sempre con i dati ufficiali di Eurostat. Siamo sopra o sotto la media? Sali a bordo e scoprilo!"], "elezioni": ["M4", "Elezioni 2027", "#534AB7", "Benvenuti alla fermata Elezioni 2027! Il 2027 sarà un anno di voto: a Bologna si sceglie il nuovo sindaco e in Italia si rinnova il Parlamento. Qui trovi i candidati, i partiti, i risultati delle ultime elezioni e, quando usciranno, i programmi a confronto. Niente tifo: solo fatti e fonti. Prossima fermata: le urne!"]};
  function benvenuto(b) {
    var man = '<div class="bv-man"><div class="bv-fondo"></div><div class="bv-sil"></div><h3>' + esc(b[1]) + '</h3><span class="bv-linea">LINEA ' + b[0] + '</span><p>' + esc(b[3]) + '</p></div>';
    return '<section class="sezione bv" id="benvenuto" style="--c:' + b[2] + '"><div class="bv-banchina"><div class="bv-tetto"><span>BANCHINA · DIREZIONE ' + esc(b[1].toUpperCase()) + '</span><b>' + b[0] + ' · IN ARRIVO</b></div>' +
      '<div class="bv-treno"></div><div class="bv-vetro sx"></div><div class="bv-vetro dx"></div><div class="bv-dietro">' + man + '</div></div></section>';
  }
  function mostra() {
    var main = document.getElementById("contenuto");
    if (!location.hash && BENVENUTO[PAGINA]) { main.innerHTML = benvenuto(BENVENUTO[PAGINA]); avviaLineaMetro(); return; }
    main.innerHTML = RENDER[PAGINA]();
    var h1 = main.querySelector(".titolo-pagina");
    if (h1 && BANDIERA_PAGINA[PAGINA] && PAGINA !== "governo") h1.insertAdjacentHTML("afterbegin", bandierina(BANDIERA_PAGINA[PAGINA]));
    // titolo a cartellone di stazione (come nel benvenuto) in tutte le pagine delle linee M1–M4
    var LP = { italia: "italia", casa: "italia", bologna: "bologna", mappa: "bologna", europa: "europa", elezioni: "elezioni", governo: "elezioni" }[PAGINA];
    if (h1 && LP) { var bl = BENVENUTO[LP]; h1.classList.add("cartellone"); h1.style.setProperty("--c", bl[2]); h1.innerHTML = '<span class="cp-fascia">' + h1.innerHTML + '</span><span class="bv-linea">LINEA ' + bl[0] + "</span>"; }
    if (DOPO[PAGINA]) DOPO[PAGINA]();
    avviaLineaMetro();
    if (location.hash) { var el = document.getElementById(location.hash.slice(1)); if (el && PAGINA !== "italia" && PAGINA !== "bologna") el.scrollIntoView(); }
  }

  testata();
  impostaMetodo();
  avviaBiglietti();
  testataCheSiAppiattisce();
  var salvato = null;
  try { salvato = localStorage.getItem("livello"); } catch (e) { /* non disponibile */ }
  impostaLivello(salvato === "esperto");
  document.getElementById("btn-base").addEventListener("click", function () { impostaLivello(false); });
  document.getElementById("btn-esperto").addEventListener("click", function () { impostaLivello(true); });

  fetch("data/indicatori.json", { cache: "no-cache" })
    .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(function (d) {
      // indicatori nuovi in prova (18/12/2026): scaricati ogni notte ma non ancora mostrati, finché la loro pagina non è pronta
      var IN_PROVA = [];
      // morti sulle strade: la tabella Eurostat sdg_11_40 non dà ancora una serie univoca per l'Italia (18/12/2026)
      var NASCOSTI = ["morti_strade"];
      d.indicatori = (d.indicatori || []).filter(function (i) { return IN_PROVA.indexOf(i.sezione) < 0 && NASCOSTI.indexOf(i.id) < 0; });
      NASCOSTI.forEach(function (k) { if (d.europa) delete d.europa[k]; });
      Object.keys(d.europa || {}).forEach(function (k) { if (IN_PROVA.indexOf(d.europa[k].sezione) >= 0) delete d.europa[k]; });
      DATI = d;
      if (d.generato) {
        var dt = new Date(d.generato);
        document.getElementById("aggiornato").textContent = "Ultimo controllo delle fonti: " +
          dt.toLocaleDateString("it-IT", { day: "numeric", month: "long", year: "numeric" }) + ", " +
          dt.toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" }) + ".";
        contoAllaRovescia(dt);
      }
      mostra();
      if (PAGINA === "italia" || PAGINA === "europa" || PAGINA === "bologna" || PAGINA === "elezioni" || PAGINA === "governo" || PAGINA === "verifica") window.addEventListener("hashchange", function () { location.reload(); });
    })
    .catch(function (e) {
      console.error(e);
      document.getElementById("contenuto").innerHTML = '<p class="caricamento">Non riesco a leggere i dati. Se il sito è appena stato aggiornato, riprova tra qualche minuto.</p>';
    });
})();
