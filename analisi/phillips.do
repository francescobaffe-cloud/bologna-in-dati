* =====================================================================
* Curva di Phillips: inflazione e disoccupazione
* Replica delle stime pubblicate su "Bologna e Italia, in dati"
* Dati: Eurostat, 27 paesi UE. Il CSV si aggiorna ogni notte: i numeri
* possono cambiare leggermente da un giorno all'altro.
* =====================================================================
clear all
set more off
import delimited "https://francescobaffe-cloud.github.io/bologna-in-dati/data/analisi_phillips.csv", clear varnames(1) encoding(utf8) asdouble
encode paese, gen(id_paese)
xtset id_paese anno

* 1) Tutti i dati insieme
regress inflazione disoccupazione, vce(cluster id_paese)
* 2) Effetti fissi per paese (specificazione principale del sito)
xtreg inflazione disoccupazione, fe vce(cluster id_paese)
* 3) Effetti fissi per paese e per anno
xtreg inflazione disoccupazione i.anno, fe vce(cluster id_paese)
* 4) Versione accelerazionista: variazione dell'inflazione
xtreg d_inflazione disoccupazione, fe vce(cluster id_paese)
* Solo Italia (descrittivo: errori standard classici, attenzione alla
* correlazione nel tempo dei residui)
regress inflazione disoccupazione if paese == "IT"
* Grafico
twoway (scatter inflazione disoccupazione if paese != "IT", mcolor(navy%40)) ///
       (scatter inflazione disoccupazione if paese == "IT", mcolor(dkgreen)) ///
       (lfit inflazione disoccupazione), legend(order(1 "Altri paesi UE" 2 "Italia" 3 "Retta OLS"))

* Nota: le stime del sito usano errori standard robusti per paese con la
* correzione per campioni piccoli G/(G-1)*(N-1)/(N-K) e la t di Student a
* G-1 gradi di liberta', come qui sotto. Differenze nelle ultime cifre
* sono possibili solo per arrotondamenti.
