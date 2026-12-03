# NEBBIA — tavolo da battaglia e soundboard per LOTM 5e

Due programmi locali che girano insieme, senza account, abbonamenti o server esterni.

- **NEBBIA** (`battlemap/`) — battlemap per un monitor disteso sul tavolo: nebbia di guerra,
  segnalini, dungeon a più livelli, misure ed effetti, generazione mappe con AI locale.
- **The Mysteries** (`lotm-soundboard/`) — colonna sonora delle sessioni: effetti puntuali,
  ambienze a strati, scene pronte, combo temporizzate.

NEBBIA serve la build del soundboard su `/suoni/`: un solo server, un solo indirizzo.

![Pannello DM di NEBBIA](battlemap/docs/screenshots/pannello-dm.png)

![Schermo giocatori con la nebbia](battlemap/docs/screenshots/schermo-giocatori-nebbia.png)

## Avvio

Serve **Python 3.10+**.

1. Doppio clic su `AVVIA-CAMPAGNA.bat`.
2. Si apre `http://127.0.0.1:8765/`: l'hub con pannello DM, schermo giocatori e soundboard.
3. Trascina la finestra "schermo giocatori" sul monitor del tavolo e premi `F11`.
4. Tieni aperta la finestra nera del terminale: è il server. `Ctrl+C` per chiudere.

Se la porta 8765 è occupata il server ne sceglie un'altra e stampa l'indirizzo giusto.

## Dopo un clone

Serve **Python 3.10+** con due librerie:

```powershell
python -m pip install -r requirements.txt
```

La cartella `lotm-soundboard/dist/` — la build che NEBBIA serve su `/suoni/` — non è
versionata. Al primo avvio su una macchina nuova, con **Node 20+**:

```powershell
cd lotm-soundboard
npm install
npm run build
```

Poi `AVVIA-CAMPAGNA.bat` funziona come sempre. Per lavorare sul soundboard: `npm run dev`
nella stessa cartella.

Lo stato della serata (`battlemap/runtime/state.json`) è locale: la nebbia e i segnalini
non viaggiano con il repo. Mappe e dungeon invece sì, perché stanno in
`battlemap/maps/` e `battlemap/dungeons/`.

## Struttura

| Percorso | Cosa |
| --- | --- |
| `battlemap/server.py` | server locale sulla 8765, hub di campagna, API, salvataggio dello stato |
| `battlemap/ai.py` | ponte verso ComfyUI (Qwen Image) per la generazione delle mappe |
| `battlemap/web/app.html` | interfaccia unica per pannello DM e schermo giocatori |
| `battlemap/generator/` | generazione procedurale di mappe e dungeon |
| `battlemap/maps/`, `battlemap/dungeons/` | mappe e dungeon della campagna |
| `battlemap/archive/` | versioni precedenti accantonate |
| `battlemap/runtime/` | stato locale della serata — **non versionato** |
| `lotm-soundboard/src/` | interfaccia React/TypeScript del soundboard |
| `lotm-soundboard/public/` | audio, icone, crediti |
| `lotm-soundboard/dist/` | build servita da NEBBIA — **non versionata** |
| `lotm-soundboard/servi.py` | server autonomo del soundboard, porta 8766 |

I README dei due programmi stanno in `battlemap/README.md` e `lotm-soundboard/README.md`:
lì ci sono le scorciatoie da tavolo, il funzionamento della nebbia e la gestione dei suoni.

## Cosa resta fuori dal repo

- `battlemap/runtime/state.json` — mappa, nebbia e segnalini della serata in corso: sono
  dati locali, e cambiano a ogni pennellata.
- `battlemap/.edge-playerfog/` — profilo Edge della finestra giocatori, rigenerato a ogni avvio.
- `lotm-soundboard/node_modules/` e `lotm-soundboard/dist/` — dipendenze e build.
- Vault Obsidian, PDF del manuale, miniature e cartelle di lavoro della campagna.

## Dati e licenze

Le mappe generate con l'AI stanno in `battlemap/maps/`; i suoni in
`lotm-soundboard/public/`. Aggiungere un suono significa metterlo lì e rifare la build.

Progetto personale per uso privato: audio, mappe e immagini generate non sono
ridistribuibili senza verificare le licenze dei rispettivi contenuti. I crediti del
soundboard sono in `lotm-soundboard/public/`.
