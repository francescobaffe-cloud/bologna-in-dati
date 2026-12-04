* =====================================================================
* Energia e inflazione
* Replica delle stime pubblicate su "Bologna e Italia, in dati"
* Dati: Eurostat, 27 paesi UE. Il CSV si aggiorna ogni notte: i numeri
* possono cambiare leggermente da un giorno all'altro.
* =====================================================================
clear all
set more off
import delimited "https://francescobaffe-cloud.github.io/bologna-in-dati/data/analisi_energia.csv", clear varnames(1) encoding(utf8) asdouble
encode paese, gen(id_paese)
xtset id_paese anno

regress inflazione var_prezzo_luce, vce(cluster id_paese)
xtreg inflazione var_prezzo_luce, fe vce(cluster id_paese)
* Specificazione principale del sito: effetti fissi per paese e per anno
xtreg inflazione var_prezzo_luce i.anno, fe vce(cluster id_paese)
regress inflazione var_prezzo_luce if paese == "IT"
twoway (scatter inflazione var_prezzo_luce if paese != "IT", mcolor(navy%40)) ///
       (scatter inflazione var_prezzo_luce if paese == "IT", mcolor(dkgreen)) ///
       (lfit inflazione var_prezzo_luce), legend(order(1 "Altri paesi UE" 2 "Italia" 3 "Retta OLS"))

* Nota: le stime del sito usano errori standard robusti per paese con la
* correzione per campioni piccoli G/(G-1)*(N-1)/(N-K) e la t di Student a
* G-1 gradi di liberta', come qui sotto. Differenze nelle ultime cifre
* sono possibili solo per arrotondamenti.
