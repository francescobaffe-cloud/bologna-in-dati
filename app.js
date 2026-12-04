/* Bologna e Italia, in dati — legge data/indicatori.json e disegna le schede. */
(function () {
  "use strict";

  var MESI = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio",
    "agosto", "settembre", "ottobre", "novembre", "dicembre"];
  var TRIM = ["I", "II", "III", "IV"];
  var NOMI_PAESI = { IT: "Italia", EU27_2020: "Media UE", DE: "Germania" };
  var STATI = { p: "provvisorio", e: "stimato", b: "discontinuità nella serie", d: "definizione diversa", u: "bassa affidabilità", c: "riservato" };
  var ORDINE_SEZIONI = ["Prezzi", "Crescita", "Lavoro", "Conti pubblici e finanza", "Società", "Sicurezza"];

  function statoTesto(f) { return String(f).split("").map(function (c) { return STATI[c] || c; }).join(", "); }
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

  // "2026-10" | "2026M10" | "2026-Q3" | "2026Q3" | "2025"
  function scomponi(t) {
    var m = /^(\d{4})(?:[-M]?(\d{1,2})|-?Q(\d))?$/.exec(t);
    if (!m) return null;
    return { anno: +m[1], mese: m[2] ? +m[2] : null, trim: m[3] ? +m[3] : null };
  }
  function periodo(t) {
    var p = scomponi(t);
    if (!p) return t;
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
    var it = paesi[0] === "IT" ? "IT" : paesi[0];
    var tempi = (ind.serie[it] || []).map(function (r) { return r[0]; });
    if (tempi.length < 2) return "";
    var W = 320, H = 120, ml = 34, mr = 6, mt = 8, mb = 20;
    var tutti = [];
    paesi.forEach(function (p) { ind.serie[p].forEach(function (r) { if (tempi.indexOf(r[0]) >= 0) tutti.push(r[1]); }); });
    var min = Math.min.apply(null, tutti), max = Math.max.apply(null, tutti);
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
      if (principale && pts.length > 1) {
        var base = (H - mb).toFixed(1);
        linee += '<polygon fill="#0F6E78" fill-opacity="0.08" points="' + pts[0].split(",")[0] + "," + base + " " + pts.join(" ") + " " + pts[pts.length - 1].split(",")[0] + "," + base + '"/>';
      }
      linee +='<polyline fill="none" stroke="' + (principale ? "#0F6E78" : "#8A939E") + '" stroke-width="' + (principale ? 2.2 : 1.6) + '"' +
        (principale ? "" : ' stroke-dasharray="4 3"') + ' points="' + pts.join(" ") + '"/>';
    });
    var zero = (min < 0 && max > 0) ? '<line x1="' + ml + '" x2="' + (W - mr) + '" y1="' + y(0).toFixed(1) + '" y2="' + y(0).toFixed(1) + '" stroke="#C5CCD4"/>' : "";
    var assi = '<text x="' + (ml - 4) + '" y="' + (y(max - pad) + 4).toFixed(1) + '" text-anchor="end" font-size="10" fill="#5B6470">' + numero(max - pad, ind.decimali > 1 ? 1 : ind.decimali) + '</text>' +
      '<text x="' + (ml - 4) + '" y="' + (y(min + pad) + 4).toFixed(1) + '" text-anchor="end" font-size="10" fill="#5B6470">' + numero(min + pad, ind.decimali > 1 ? 1 : ind.decimali) + '</text>' +
      '<text x="' + ml + '" y="' + (H - 4) + '" font-size="10" fill="#5B6470">' + esc(periodo(tempi[0])) + '</text>' +
      '<text x="' + (W - mr) + '" y="' + (H - 4) + '" text-anchor="end" font-size="10" fill="#5B6470">' + esc(periodo(tempi[tempi.length - 1])) + '</text>';
    var etichetta = ind.titolo + ": andamento da " + periodo(tempi[0]) + " a " + periodo(tempi[tempi.length - 1]);
    var legenda = paesi.map(function (p) {
      return '<span><i style="background:' + (p === it ? "#0F6E78" : "#8A939E") + '"></i>' + esc(NOMI_PAESI[p] || p) + "</span>";
    }).join("");
    return '<div class="grafico"><svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(etichetta) + '">' + zero + linee + assi + '</svg><div class="legenda">' + legenda + "</div></div>";
  }

  // ---------------------------------------------------------- scheda indicatore
  function scheda(ind, generato) {
    var unita = ind.unita || "";
    var unitaBreve = unita === "%" ? "%" : "";
    var unitaLunga = unita && unita !== "%" ? unita : "";
    var fonte = '<div class="fonte">Fonte: <a href="' + esc(ind.fonte.url) + '">' + esc(ind.fonte.nome) + ", tabella " + esc(ind.fonte.dataset) + "</a></div>";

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
      if (stesso) confronti += "<span>" + esc(NOMI_PAESI[p] || p) + ", stesso periodo: <strong>" + numero(stesso[1], ind.decimali) + unitaBreve + "</strong></span>";
      else {
        var ult = ind.serie[p][ind.serie[p].length - 1];
        if (ult) confronti += "<span>" + esc(NOMI_PAESI[p] || p) + " (" + esc(periodo(ult[0])) + "): <strong>" + numero(ult[1], ind.decimali) + unitaBreve + "</strong></span>";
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

    var righe = it.slice(-6).reverse().map(function (r) {
      return "<tr><td>" + esc(periodo(r[0])) + (r[2] ? ' <span class="etichetta">' + esc(statoTesto(r[2])) + "</span>" : "") + "</td><td>" + numero(r[1], ind.decimali) + unitaBreve + "</td></tr>";
    }).join("");

    return '<article class="scheda" id="' + esc(ind.id) + '">' +
      "<h3>" + esc(ind.titolo) + "</h3>" + avviso +
      '<div class="valore">' + numero(v, ind.decimali) + unitaBreve + (unitaLunga ? "<small>" + esc(unitaLunga) + "</small>" : "") + "</div>" +
      '<div class="periodo">' + esc(periodo(t)) + (flag ? " · dato " + esc(statoTesto(flag)) : "") + "</div>" +
      '<p class="frase">' + esc(ind.frase.charAt(0).toUpperCase() + ind.frase.slice(1)) + ".</p>" +
      (confronti ? '<div class="confronti">' + confronti + "</div>" : "") +
      grafico(ind) +
      '<p class="come"><b>Come leggerlo</b>' + esc(ind.come_leggerlo) + "</p>" +
      '<div class="dettagli solo-esperto"><table><tr><th>Ultimi valori, Italia</th><th></th></tr>' + righe + "</table>" +
      "<p>" + esc(ind.nota_esperto) + "</p>" +
      "<p>Tabella Eurostat <code>" + esc(ind.fonte.dataset) + "</code>, filtri " + esc(JSON.stringify(ind.fonte.filtri)) + ". " +
      (ind.aggiornato_fonte ? "Tabella aggiornata dalla fonte il " + esc(String(ind.aggiornato_fonte).slice(0, 10)) + ". " : "") +
      (ind.api_url ? '<a href="' + esc(ind.api_url) + '">Interrogazione esatta (JSON)</a>' : "") + "</p>" +
      (ind.avvisi && ind.avvisi.length ? "<p>Note tecniche: " + esc(ind.avvisi.join(" · ")) + "</p>" : "") + "</div>" +
      fonte + "</article>";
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
  var ICONE_SEZIONI = { "Prezzi": "prezzi", "Crescita": "crescita", "Lavoro": "lavoro", "Conti pubblici e finanza": "conti", "Società": "societa", "Sicurezza": "sicurezza" };
  var DESCRIZIONI = {
    "Prezzi": "Quanto aumenta il costo della vita, e da dove viene l'aumento. Italia e media UE.",
    "Crescita": "Quanto produce l'economia e come si confronta con il resto d'Europa.",
    "Lavoro": "Chi lavora, chi cerca lavoro e chi è fuori dal mercato. Italia e media UE.",
    "Conti pubblici e finanza": "Debito, deficit e quanto costa allo Stato indebitarsi.",
    "Società": "Nascite, morti, salute e povertà: i cambiamenti lenti che contano di più.",
    "Sicurezza": "I dati sui reati più confrontabili tra paesi."
  };
  function icona(nome) {
    return ICONE[nome] ? '<svg class="icona" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + ICONE[nome] + "</svg>" : "";
  }
  function intestazione(titolo, testo, ic) {
    return '<div class="sezione-testa">' + icona(ic) + "<div><h2>" + esc(titolo) + "</h2><p>" + esc(testo) + "</p></div></div>";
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
    return tess ? '<section class="in-breve" aria-label="In breve"><div class="in-breve-titolo">In breve · Italia</div><div class="tessere">' + tess + "</div></section>" : "";
  }

  // ---------------------------------------------------------- pagina
  function disegna(dati) {
    var gruppi = {};
    (dati.indicatori || []).forEach(function (ind) { (gruppi[ind.sezione] = gruppi[ind.sezione] || []).push(ind); });
    var man = dati.manuale || {};
    var html = "", menu = [];
    var perId = {};
    (dati.indicatori || []).forEach(function (i) { perId[i.id] = i; });

    html += inBreve(perId);

    if (man.verifica && man.verifica.length) {
      menu.push(["verifica", "Verifica il dato"]);
      html += '<section class="sezione" id="verifica">' + intestazione("Verifica il dato", "Affermazioni, titoli e articoli messi a confronto con i dati ufficiali. Verdetti su una scala fissa, spiegata in «Metodo e fonti».", "lente") +
        man.verifica.map(schedaVerifica).join("") + "</section>";
    }
    ORDINE_SEZIONI.concat(Object.keys(gruppi).filter(function (s) { return ORDINE_SEZIONI.indexOf(s) < 0; })).forEach(function (sez) {
      if (!gruppi[sez]) return;
      var id = slug(sez);
      menu.push([id, sez]);
      html += '<section class="sezione" id="' + id + '">' + intestazione(sez, DESCRIZIONI[sez] || "Italia e media UE", ICONE_SEZIONI[sez]) + '<div class="griglia">' +
        gruppi[sez].map(function (i) { return scheda(i, dati.generato); }).join("") + "</div></section>";
    });
    if (man.bologna && man.bologna.length) {
      menu.push(["bologna", "Bologna"]);
      html += '<section class="sezione" id="bologna">' + intestazione("Bologna", "Dati inseriti a mano da fonti ufficiali, in attesa del collegamento automatico al portale open data del Comune.", "citta") + '<div class="griglia">' +
        man.bologna.map(schedaManuale).join("") + "</div></section>";
    }
    menu.push(["metodo", "Metodo e fonti"]);

    document.getElementById("sezioni").innerHTML = html;
    document.getElementById("menu").innerHTML = menu.map(function (m) { return '<a href="#' + m[0] + '">' + esc(m[1]) + "</a>"; }).join("");
    if (dati.generato) {
      var d = new Date(dati.generato);
      document.getElementById("aggiornato").textContent = "Ultimo controllo delle fonti: " +
        d.toLocaleDateString("it-IT", { day: "numeric", month: "long", year: "numeric" }) + ", " +
        d.toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" }) + ".";
    }
  }

  // ---------------------------------------------------------- livello di lettura
  function impostaLivello(esperto) {
    document.body.classList.toggle("esperto", esperto);
    document.getElementById("btn-base").setAttribute("aria-pressed", String(!esperto));
    document.getElementById("btn-esperto").setAttribute("aria-pressed", String(esperto));
    try { localStorage.setItem("livello", esperto ? "esperto" : "base"); } catch (e) { /* non disponibile */ }
  }
  var salvato = null;
  try { salvato = localStorage.getItem("livello"); } catch (e) { /* non disponibile */ }
  impostaLivello(salvato === "esperto");
  document.getElementById("btn-base").addEventListener("click", function () { impostaLivello(false); });
  document.getElementById("btn-esperto").addEventListener("click", function () { impostaLivello(true); });

  fetch("data/indicatori.json", { cache: "no-cache" })
    .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(disegna)
    .catch(function () {
      document.getElementById("sezioni").innerHTML = '<p class="caricamento">Non riesco a leggere i dati. Se il sito è appena stato creato, il primo aggiornamento potrebbe non essere ancora finito: riprova tra qualche minuto.</p>';
    });
})();
