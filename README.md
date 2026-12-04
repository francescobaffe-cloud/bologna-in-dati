# Bologna e Italia, in dati

Sito che raccoglie dati pubblici ufficiali su Bologna e sull'Italia, confrontati con la media UE, e li spiega a due livelli di lettura (Base ed Esperto). Ogni numero ha la sua fonte.

## Come funziona

- `scripts/indicatori.py`: l'elenco degli indicatori (fonte, filtri, testi). Per aggiungere un indicatore si aggiunge una voce qui.
- `scripts/aggiorna.py`: scarica i dati (oggi da Eurostat) e scrive `data/indicatori.json`. Se una fonte non risponde, tiene l'ultimo dato buono e lo segna come «non aggiornato». Non inventa mai valori.
- `data/manuale.json`: dati inseriti a mano (Bologna) e schede «Verifica il dato», ognuno con fonte, link e data di verifica.
- `data/catalogo_bologna.json`: elenco dei dataset del portale open data del Comune, trovati per parole chiave. Serve a scegliere quali collegare in automatico.
- `index.html`, `style.css`, `app.js`: il sito.
- `.github/workflows/aggiorna.yml`: ogni notte esegue lo script, salva i dati e pubblica il sito su GitHub Pages.

## Fonti

| Dati | Fonte | Licenza |
|---|---|---|
| Italia e media UE | Eurostat (dati trasmessi dall'Istat) | riuso consentito citando la fonte |
| Bologna, incidenti | Città metropolitana di Bologna, Osservatorio incidenti stradali | vedi sito della fonte |
| Schede «Verifica il dato» | Istat, Città metropolitana e Comune di Bologna | vedi sito della fonte |

## Lanciarlo a mano

Tab **Actions** → «Aggiorna i dati e pubblica il sito» → **Run workflow**.
