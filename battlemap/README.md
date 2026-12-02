# Nebbia — tavolo da battaglia per LOTM 5e

Applicazione locale per giocare le battlemap su un **monitor disteso sul tavolo**, con
**nebbia di guerra**, **segnalini** per alleati e nemici e **generazione di mappe con AI**
(ComfyUI/Qwen Image in locale, OpenAI come fallback manuale).

La pagina iniziale fa anche da **hub della campagna**: da lì apri il pannello DM, lo
schermo giocatori e il soundboard **The Mysteries** (che vive nella cartella
`../lotm-soundboard/`).

Non richiede account, abbonamenti o server esterni. Gira su Windows con Python 3.10+.

---

## Avvio rapido

1. Doppio clic su **`AVVIA.bat`** (oppure su `AVVIA-CAMPAGNA.bat` nella cartella superiore).
2. Si apre il browser su `http://127.0.0.1:8765/`: è l'hub della campagna.
3. Scegli **Pannello DM**, **Schermo giocatori** o **The Mysteries** (soundboard).
4. Trascina la finestra “schermo giocatori” sul monitor del tavolo e premi **F11**.
5. Lascia aperta la finestra nera del terminale: è il server. `Ctrl+C` per chiuderlo.

Se la porta 8765 è occupata, il server ne sceglie un'altra e stampa l'indirizzo corretto.

## Hub di campagna

L'indirizzo `http://127.0.0.1:8765/` è il punto di partenza unico:

- **Pannello DM** → `/app.html?view=dm`
- **Schermo giocatori** → finestra popup sincronizzata
- **The Mysteries** → `/suoni/`, il soundboard servito dallo stesso server

Il soundboard non è un secondo programma: `server.py` serve la build che sta in
`../lotm-soundboard/dist`, quindi parte e si chiude insieme a NEBBIA. Se modifiche il
soundboard, ricostruisci la build con `npm run build` nella sua cartella.

### Consigli per il tavolo

- Monitor/TV **disteso** con una lastra di plexiglass o vetro temperato sopra, per proteggere
  lo schermo e far scorrere le miniature.
- Windows: **Win+P → Estendi**, non “Duplica”.
- Luminosità del monitor alta, stanza non troppo illuminata.
- Lo schermo giocatori usa il **Wake Lock** del browser per non andare in standby.
- Il cursore si nasconde da solo dopo qualche secondo.

---

## Pannello DM

### Mappe
L'archivio sta in `maps/`. Ogni immagine può avere un file `.json` con titolo, sottotitolo,
griglia, stanze e luci. Per aggiungere una mappa comprata o disegnata:

1. copia l'immagine (`.webp`, `.png`, `.jpg`) in `maps/`;
2. premi **⟳** accanto a “Mappe”.

Con una mappa selezionata, **Rinomina** cambia il titolo (salvato nel sidecar JSON) e
**Elimina** sposta immagine, sidecar e miniatura in `maps/.trash/`. L'eliminazione è bloccata
se la mappa è usata da un dungeon o se è l'ultima rimasta. Rinominare la mappa non cambia le
etichette delle sezioni del dungeon: quelle si modificano da **Gestisci sezioni**.

La griglia predefinita è 70 px per casella. Per immagini esterne usa
**Vista → Calibra la griglia** (pixel per casella, offset X/Y). Le misure usano
sempre **1 casella = 1,5 m**.

### Nebbia di guerra
- **Rivela** (tasto `1`): trascina per svelare con un pennello morbido.
- **Nascondi** (`2`): rimette la nebbia su una zona già vista.
- **Stanza** (`3`): clicca una stanza per svelarla tutta; `Alt`+clic per nasconderla.
  Funziona solo sulle mappe generate dal generatore procedurale, che hanno le stanze nei metadati.
- **Memoria delle zone esplorate**: le zone già viste restano in penombra invece che nere.
- **Vedi la mappa sotto la nebbia**: solo per il DM; i giocatori vedono sempre la nebbia piena.
- **Rettangolo / righello** (`4`): scegli **Rivela** o **Nascondi** e trascina un rettangolo
  sul tavolo. Serve per svelare o ricoprire un'intera stanza senza pennellare i bordi.
- **Stanza** (`3`): funziona solo sulle mappe con le stanze nei metadati (generatore
  procedurale). Sulle mappe AI/FLUX non ci sono stanze riconosciute: usa **Rettangolo**.
- **Rivela tutto** / **Azzera nebbia**: reset rapidi.

La nebbia è salvata su disco: chiudendo e riaprendo l'app resta com'era.

### Segnalini
- **Alleato / Nemico / Neutro**: attiva un tipo, scrivi un nome (opzionale) e clicca sulla mappa.
- Trascina un segnalino per spostarlo; il click su un segnalino esistente ha priorità sulla
  creazione di uno nuovo, anche quando un tipo è ancora attivo.
- Clicca la × nella lista o premi `Canc` per eliminare quello selezionato.
- I segnalini sono **nascosti dalla nebbia** nello schermo giocatori: se il nemico è in una
  stanza non svelata, i giocatori non lo vedono.
- **Svuota segnalini** rimuove tutti i segnalini della mappa corrente.

### Vista
- **Adatta** (`F`): riporta la mappa intera nello schermo.
- **Ping** (`P`): clicca un punto; sul tavolo appare un impulso luminoso.
- **Griglia** (`G`) e **Nomi delle stanze** (`N`): solo per il DM, non vengono inviati ai giocatori.
- **Schermo nero** (`B`): copre lo schermo giocatori (pausa, descrizioni, scene senza mappa).
- Rotella = zoom; `+`/`−` = zoom; **1:1** riporta la mappa a scala reale; **Adatta** (`F`)
  la inquadra tutta; `Spazio`+trascina o tasto destro = sposta; `Shift`+trascina = misura in metri.
- **Sposta griglia a mano**: in **Vista → Calibra la griglia**, attiva il pulsante e trascina
  la mappa finché le linee combaciano con i muri; `Esc` per uscire. Gli offset numerici
  restano disponibili per ritocchi fini.

### Scala tavolo (miniature fisiche)

Con le miniature sul vetro la casella deve avere una dimensione fisica costante. Attiva
**Scala tavolo 1:1** e regola **Pixel per casella** finché una casella sullo schermo misura
circa 25 mm:

- lo zoom con rotella viene bloccato;
- **Adatta/Centra** centra la mappa a quella scala;
- la scala viene sincronizzata con lo schermo giocatori (DM e tavolo restano allineati);
- 1 casella = **1,5 m** di gioco.

Per un dungeon su una mappa unica, usa **Scala tavolo + Viste** e pani da una stanza all'altra
senza cambiare mappa.

### Viste

Salva l'inquadratura corrente con un nome (“Salotto”, “Sala rituale”, “Cripta”): la vista
memorizza centro e zoom. Cliccandola, il pannello DM ci torna sopra e — se **Sincronizza con lo
schermo giocatori** è spuntato — si sposta anche il tavolo. È il modo più fluido per gestire una
mappa grande con le miniature: pan a scala 1:1, non zoom che cambierebbe la scala.

### Misure ed effetti

- **Righello**: trascina da un punto all'altro; mostra metri e caselle (1 casella = 1,5 m).
- **Sfera / Cono / Linea**: scegli il tipo, imposta la dimensione in metri (o usa i chip
  3 / 4,5 / 6 / 9 / 12 m), poi:
  - **Sfera**: clicca il centro (la dimensione è il raggio);
  - **Cono / Linea**: trascina dall'origine per orientare l'effetto.
- Le caselle coperte vengono evidenziate e contate; l'etichetta mostra metri, caselle e celle coperte.
- **Mostra l'effetto ai giocatori**: l'effetto appare anche sullo schermo del tavolo.
- **Pulisci effetto** lo rimuove; `Esc` annulla lo strumento.
- Il template resta sulla mappa finché non lo pulisci o ne piazzi un altro.

Riferimenti rapidi D&D 5e: 5 ft = 1,5 m, 10 ft = 3 m, 15 ft = 4,5 m, 20 ft = 6 m,
30 ft = 9 m, 60 ft = 18 m.

### Pannelli comprimibili

Clicca il titolo di una sezione della sidebar (Mappe, Dungeon, Nebbia, Segnalini, Misure,
Generazione, Vista, Viste, Schermo) per comprimerla o espanderla. Lo stato viene ricordato nel
browser, così puoi tenere aperte solo le sezioni che usi.

---

## Dungeon multi-mappa (mappe concatenate)

Un dungeon può essere composto da più immagini, una per sezione/zona/livello. Nebbia,
segnalini e griglia restano **per singola mappa**; il gruppo “Dungeon” serve a gestire
l'ordine e il passaggio da una all'altra.

### Creare un dungeon

1. Importa in `maps/` tutte le immagini delle sezioni (es. i file di un pacchetto
   come *Underground Sanctuary* di 2-Minute Tabletop).
2. Nel pannello DM, sezione **Dungeon → Crea dungeon…**.
3. Dai un nome al gruppo, spunta le mappe nell'ordine delle sezioni e usa ↑ ↓ per riordinarle.
4. Crea. Il gruppo compare nell'elenco; clicca una sezione per andarci.

Dopo la creazione, **Dungeon → Gestisci sezioni…** permette di cambiare nome e ordine delle
sezioni e di rimuoverne una (se ne restano almeno due e non è quella corrente). I collegamenti
che puntavano a una sezione rimossa vengono eliminati.

### Come si gioca

- **Prec. / Succ.** (o clic su una sezione) cambia mappa.
- Sulla mappa compaiono i marker **Porta / Scale**: **trascinali** per spostarli, cliccali
  senza trascinare per passare alla sezione collegata. `Alt`+clic li elimina.
- **Le scale dipinte nell'immagine non sono cliccabili**: sono parte del disegno AI. Il click
  va sul **cerchio** “Scale su/giù” oppure sul pulsante nella lista **Passaggi** sotto le
  sezioni. Se non vedi il cerchio, premi **Adatta** e cerca il marker sul bordo della mappa.
- I marker automatici stanno ai bordi; per spostare il passaggio su una scala reale usa
  **Collega porta/scale…** e poi `Alt`+clic sul marker automatico per toglierlo.
- Sotto le sezioni c'è la lista **Passaggi** (“Scale su → livello 2”): i pulsanti fanno la
  stessa cosa del marker e sono sempre visibili, anche se la mappa è panata o zoomata.
- **Porta gli alleati nella nuova sezione** (spuntato): i segnalini *Alleato* si spostano
  sulla nuova mappa; i nemici e i neutri restano dove sono.
- Ogni sezione conserva la sua nebbia e i suoi segnalini: tornando indietro ritrovi la scena
  come l'avevi lasciata.
- Lo schermo giocatori segue automaticamente il cambio mappa; i giocatori non vedono
  l'elenco delle sezioni.

**Collegare una porta o una scala:** **Dungeon → Collega porta/scale…**, clicca il punto di
partenza sulla mappa, scegli la sezione di destinazione e il tipo, poi premi **Scegli
l'arrivo →**: Nebbia apre la sezione di destinazione e ti fa cliccare il punto esatto di
arrivo. Il collegamento viene creato nei due sensi; torni automaticamente alla mappa di
partenza. È utile per aggiungere un passaggio dove l'AI ha disegnato una porta o una scala
reale, senza usare i marker automatici ai bordi.

### Per un pacchetto di mappe già pronto

Il flusso è: scarica le singole mappe → copiale in `maps/` → crea il dungeon nell'ordine
giusto. Non serve un formato speciale: ogni immagine resta una mappa normale.
Se il pacchetto è **una sola immagine** con più aree, puoi usarla come un'unica mappa con la
nebbia, oppure ritagliarla in sezioni con un editor e importare i ritagli.

> Nota: le mappe di 2-Minute Tabletop sono gratuite per l'uso personale ma hanno una licenza
> propria; non ridistribuirle nel repository. Tienile solo nella tua cartella `maps/`.

### Creare un dungeon con l'AI (multi-livello)

Nel generatore scegli il preset **Hideout** oppure attiva **Dungeon multi-livello** nei
parametri avanzati:

1. imposta **2–4 livelli** e il nome del dungeon;
2. premi **Genera N livelli**.

Nebbia genera le sezioni una dopo l'altra con lo stesso stile (piano terra, piano superiore,
cantina, eventuale soffitta), salva ogni immagine in `maps/` e alla fine crea automaticamente
il gruppo Dungeon con i collegamenti **Scale su / Scale giù** ai bordi delle mappe.

È già in archivio l'esempio **“Hideout di Tingen — 3 livelli (HQ)”**:
piano terra a 1536×1024/20 step, piano superiore e cantina a 1024×768/12 step. È molto più
ricco del primo test (che era 768×512/8 step ed è stato rimosso). I marker sono sulle scale
reali del piano terra e del piano superiore; la lista **Passaggi** resta sempre cliccabile
anche se il marker è fuori inquadratura.

Per un dungeon completo in alta qualità tieni presente i tempi: 1536×1024/20 step richiede
circa 6 minuti per livello su questa GPU; 1024×768/12 step è molto più rapido ed è un buon
compromesso per un batch di 3–4 livelli.

### Limiti attuali

- I marker automatici sono ai bordi (82% / 18% della mappa), non sulle scale reali disegnate
  dall'AI: il collegamento manuale serve per la precisione.
- Il passaggio sposta solo gli **alleati**, non i nemici/neutri.
- Se il party si divide, non c'è ancora un concetto di “gruppo” separato: sposta gli alleati
  che vuoi portare.

## Generazione mappe con AI

La sezione **Generazione → Genera una mappa** apre un form con preset, campi descrittivi e
prompt finale modificabile. Le mappe generate finiscono automaticamente in `maps/` e compaiono
nell'archivio.

### ComfyUI / Qwen Image (locale, gratis)

Requisiti:

- **ComfyUI** avviato e raggiungibile (predefinito `http://127.0.0.1:8188`);
- modelli Qwen Image 2.1 GGUF, text encoder Qwen3-VL e VAE, come nel workflow
  `Qwen-Image-2.1-GGUF.json` già presente nell'installazione dell'utente;
- GPU con abbastanza VRAM (su questa macchina: 16 GB, con offload su RAM).

L'app interroga ComfyUI, costruisce il workflow via API e segue l'avanzamento leggendo i log
interni di ComfyUI. Non serve caricare a mano il workflow nell'interfaccia di ComfyUI.

**Tempi misurati su questa macchina** (Qwen 2.1 Q4_K_M):

| Risoluzione | Step | Tempo circa |
|---|---|---|
| 512×512 | 4 | 8–30 s (dipende dal modello già caricato) |
| 768×512 | 6 | ~30 s |
| 1536×1024 | 20 | **7–8 min la prima volta**, poi ~1 min |

La prima generazione dopo l'avvio di ComfyUI è la più lenta perché carica il modello; le
successive restano in memoria e sono molto più rapide. Puoi chiudere la finestra del generatore:
la generazione continua in background. Non lanciare altri prompt in ComfyUI mentre Nebbia sta
generando.

Se ComfyUI è su un'altra porta:

```bat
set NEBBIA_COMFY_URL=http://127.0.0.1:8189
python server.py
```

### OpenAI (fallback manuale, a pagamento)

Il pulsante **Prova con OpenAI** è disabilitato finché non imposti la chiave.
Nebbia non salva la chiave: la legge solo dalla variabile d'ambiente del server.

```powershell
setx OPENAI_API_KEY "sk-..."
```

Chiudi e riapri il terminale, poi riavvia `AVVIA.bat`. Il pulsante chiede conferma prima di
inviare la richiesta: la chiamata viene addebitata sul tuo account API OpenAI.
Modello usato: `gpt-image-1`, formato 1536×1024.

### Dopo la generazione

- La mappa viene salvata in `maps/` con un sidecar JSON che contiene prompt, seed, provider e
  dimensioni.
- Se “Apri la mappa appena è pronta” è spuntato, Nebbia passa subito alla nuova mappa.
- Le mappe AI **non hanno stanze né muri nei metadati**: la nebbia si gestisce col pennello.
- La griglia è quella predefinita (70 px): se l'immagine non è allineata, usa
  **Vista → Calibra la griglia**. Il modello non produce una griglia affidabile.

---

## Generatore procedurale (mappe disegnate)

Resta disponibile per le mappe “tattiche” con stanze cliccabili, muri e luci coerenti.
La safehouse dell'arco di Tingen è già inclusa.

```powershell
python generator/generate.py safehouse
python generator/generate.py --all
python generator/generate.py --list
```

Le mappe vengono salvate in `maps/` con metadati di stanze, porte e luci. Per aggiungere una
nuova location si modifica `generator/themes.py` (layout e arredi) e si registra il preset in
`generator/generate.py`.

---

## Scorciatoie

| Tasto | Azione |
|---|---|
| `1` `2` `3` | Rivela / Nascondi / Stanza |
| `[` `]` | Dimensione pennello |
| `F` | Adatta allo schermo / Centra in scala tavolo |
| `G` | Griglia |
| `N` | Nomi stanze (solo DM) |
| `P` | Ping |
| `B` | Schermo nero |
| `Shift`+trascina | Misura in metri |
| `Spazio`+trascina | Sposta mappa |
| `Canc` | Elimina segnalino selezionato |
| `Esc` | Annulla strumento / chiudi finestre |

---

## Risoluzione problemi

**Lo schermo giocatori è nero.**
È la nebbia che copre tutto: rivela almeno una stanza dal pannello DM.

**“Connessione persa”.**
Il server è stato chiuso o il PC è andato in sospensione. Riapri `AVVIA.bat`.

**Il pannello DM non si aggiorna.**
DM e schermo giocatori devono essere sullo stesso indirizzo (`127.0.0.1:8765`).
Se hai aperto una copia da `file://`, non funziona: serve il server.

**ComfyUI non raggiungibile.**
Avvia ComfyUI Desktop e verifica `http://127.0.0.1:8188` nel browser. Controlla che i modelli
Qwen siano installati. Se usi un'altra porta, imposta `NEBBIA_COMFY_URL`.

**La generazione AI è lentissima.**
È il modello locale. Riduci step (es. 12) o formato (1344×896), oppure usa OpenAI manualmente.
Non tenere altre schede/app che usano la GPU.

**Le mappe AI sono troppo scure.**
Nebbia alza già leggermente l'esposizione in salvataggio; aggiungi al prompt
“balanced exposure, readable detail in shadow, clear room boundaries”.

---

## Struttura

```
battlemap/
  AVVIA.bat            avvio Windows
  server.py            server HTTP + sincronizzazione DM/giocatori
  ai.py                client ComfyUI/OpenAI + coda job
  web/                 interfaccia (HTML/CSS/JS)
  maps/                mappe + sidecar JSON + thumbs/
  generator/           generatore procedurale
  runtime/state.json   mappa, nebbia, griglia, segnalini salvati
```

Tutto è locale. Nessuna telemetria, nessun upload: le immagini e i prompt restano su disco.
L'unica chiamata esterna possibile è quella OpenAI, solo se premi il pulsante e confermi.
