# The Mysteries — soundboard per LOTM 5e

Applicazione locale per la colonna sonora delle sessioni: effetti puntuali, ambienze a
strati, scene pronte e combo temporizzate. Tutto offline, senza account e senza server
esterni.

Sta accanto a `../battlemap/` (Nebbia) nella cartella di campagna `LOTM-5e`.

---

## Avvio rapido

**Con la campagna (consigliato).** Doppio clic su `../AVVIA-CAMPAGNA.bat` (o su
`../battlemap/AVVIA.bat`): si apre l'hub su `http://127.0.0.1:8765/`. Da lì scegli
**The Mysteries** e il soundboard si apre su `http://127.0.0.1:8765/suoni/`, servito
dallo stesso server di NEBBIA. Non c'è un secondo programma da avviare.

**Da solo.** Doppio clic su **`AVVIA-SUONI.bat`**: server autonomo su
`http://127.0.0.1:8766/`. Utile per preparare i suoni senza aprire la battlemap.

> Preferiti, scene e combo sono salvati per indirizzo: l'archivio del hub
> (`:8765/suoni/`) e quello della modalità autonoma (`:8766`) sono separati.
> Per la campagna usa sempre il hub.

Se la porta è occupata, lo script usa automaticamente la prima libera (8767, 8768…) e
apre il browser sull'indirizzo giusto.

Chiusa la finestra del server, i suoni si fermano: tienila aperta per tutta la sessione.

---

## Cosa contiene

- **61 effetti** in tre categorie:
  - *Doors, Books & Props* — 51 porte, passi, oggetti, pagine;
  - *Weather* — 6 tuoni registrati (rulli lunghi, corti, secchi), normalizzati a −18 LUFS;
  - *Victorian* — 4 suoni d'epoca (rivoltella, corvo, macchina da scrivere, campana a morto).
- **16 ambienze** in quattro categorie (Nature, City, Dread, Indoor), mescolabili con
  volumi indipendenti: pioggia, vento, acqua, fuoco, tuono, presenze oscure, cimitero,
  canto rituale, orologio, galoppo, folla, grilli, uccelli, battito cardiaco.
  I file sono calibrati a −20 LUFS (con correzioni fino a ±12 dB), così a parità di
  slider le ambienze hanno lo stesso peso: *storm* non sparisce più sotto *rain*.
- **11 scene** già pronte (Backlund nella nebbia, strade di Backlund, mercato, camera
  rituale, tempesta in mare, cattedrale, cimitero, strada di campagna, indagine di
  mezzanotte, giardini, fogne).
- **10 combo** temporizzate (intruso, sparo, campana, ecc.).
- **Preferiti** con tasti `F1`–`F12`.
- **Tasti `1`–`0`** per i primi dieci suoni della categoria aperta.
- Volumi separati per master e ambienze, più **Stop All**.

> La vecchia categoria *Combat & Impacts* è stata rimossa: i 130 file non fanno più
> parte dell'app.

### Le quattro schede

| Scheda | A cosa serve |
| --- | --- |
| **Soundboard** | Categoria, ricerca, griglia di suoni; clic per suonare, ☆ per i preferiti. |
| **Ambience** | Mixer a strati: accendi più ambienze e regola ogni volume. |
| **Scenes** | Applica una scena = accende le ambienze giuste ai volumi giusti. Puoi crearne di tue. |
| **Combos** | Sequenze di effetti con ritardo e volume (es. porta → passi → tonfo → porta). |

## Dove finiscono le modifiche

Preferiti, volumi, scene e combo personalizzati sono salvati nel **localStorage del
browser**, non su disco. Restano finché usi lo stesso browser, lo stesso profilo e lo
stesso indirizzo (`http://127.0.0.1:8765/suoni/` dal hub, oppure `http://127.0.0.1:8766/`
in modalità autonoma); svuotare i dati di navigazione li riporta ai valori predefiniti.
Le scene e i combo di partenza sono in `src/data/scenes.ts` e `src/data/combos.ts`.

Se modifichi quei file, ricostruisci la build con `npm run build`.

## Struttura

```
lotm-soundboard/
  AVVIA-SUONI.bat     avvio rapido (Windows)
  servi.py            server statico locale, solo libreria standard Python
  dist/               build pronta (percorsi relativi): la serve NEBBIA su /suoni/
  public/sounds/      audio (effetti + ambienze) e crediti
  src/                codice React + TypeScript
  src/data/           manifest dei suoni, scene, combo
```

`servi.py` imposta i tipi MIME corretti per `.js`, `.mp3`, `.ogg`, `.wav` e `.webp`
(il registro di Windows a volte li sbaglia) e impedisce di uscire da `dist/`.

La build usa `base: './'`: gli asset e i suoni sono relativi, quindi la stessa `dist/`
funziona sia alla radice (`http://127.0.0.1:8766/`) sia montata su `/suoni/` dal server
di NEBBIA.

## Sviluppo

Serve Node.js 20+.

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # ricostruisce dist/
npm run lint
```

`vite.config.ts` imposta `base: './'`: non rimuoverlo, o la build smette di funzionare
sotto `/suoni/`.

## Crediti audio

Effetti di **Kenney** (kenney.nl, CC0) e contributori **OpenGameArt** (CC0 / CC-BY /
CC-BY-SA). I tuoni sono di **Joseph SARDIN / BigSoundBank** (CC0 1.0). Le attribuzioni
complete sono in `public/credits/` e nel footer dell'app.

## Nota

Questa è la copia del progetto creato con opencode, spostata nella cartella di campagna.
L'originale è rimasto in `C:\Users\david\Documents\Default Project\lotm-soundboard`.
