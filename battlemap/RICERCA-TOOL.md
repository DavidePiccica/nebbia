# Ricerca — tool gratuiti per battlemap su monitor da tavolo

> Aggiornata a ottobre 2026. Esclude esplicitamente i prodotti a pagamento
> (Foundry VTT, Arkenforge, Dungeondraft, Dungeon Alchemist, Fantasy Grounds…)
> perché la richiesta è usare solo software gratuito.

## Cosa deve fare il tool

1. Mostrare una battlemap a schermo intero sul monitor/TV disteso sul tavolo.
2. Avere una **seconda finestra DM** per gestire nebbia, mappe e strumenti.
3. Supportare la **nebbia di guerra** (manuale o con visione dinamica).
4. Salvare in locale mappe e stato, senza account né abbonamenti.
5. Possibilmente **generare** o almeno importare facilmente nuove mappe.

## Opzioni gratuite trovate

### 1. AtlasVTT — plugin Obsidian (open source, offline)

- Sito: <https://atlas-vtt.dev/> · repository: <https://github.com/atlas-vtt/atlas-vtt>
- Licenza AGPL-3.0, gratuito, dentro Obsidian (desktop).
- Scenes con mappe proprie, griglia quadrata/esagonale anche con auto-detection, token,
  iniziativa, note collegate, nebbia e **player view separata** su secondo schermo.
- È la soluzione gratuita più completa per chi già usa Obsidian: la campagna LOTM è un vault
  Obsidian, quindi l'integrazione con le note sarebbe naturale.
- Limite: è un plugin desktop, richiede Obsidian; non genera mappe.

### 2. MapTool — VTT open source (Java)

- Sito: <https://www.rptools.net/toolbox/maptool/> · release: <https://github.com/RPTools/maptool/releases>
- Gratuito e open source, offline, server locale integrato.
- Punti di forza: **dynamic lighting, vision, fog of war**, topologia (muri, fosse), luce sui
  token, macro. È probabilmente il più potente lato “visione” tra i gratuiti.
- Limite: interfaccia datata e curva di apprendimento alta; pensato per un flusso VTT completo,
  non per un semplice “secondo schermo da tavolo”.

### 3. Owlbear Rodeo — web, piano gratuito

- Sito: <https://owlbear.rodeo/>
- Molto immediato: mappa, token, fog, condivisione ai giocatori via browser.
- Gratuito con limiti; non è locale (i dati passano dal servizio) e non è open source.
- Utile come alternativa “zero installazione”, ma meno adatto a un tavolo offline.

### 4. GeneratorI gratuiti di mappe

- **Watabou — One Page Dungeon**: <https://watabou.itch.io/one-page-dungeon>
- **donjon**: <https://donjon.bin.sh/fantasy/dungeon/>
- **Dungeon Scrawl**: <https://dungeonscrawl.com/> (disegno dungeon in stile old-school)
- **Azgaar Fantasy Map Generator**: <https://azgaar.github.io/Fantasy-Map-Generator/>
- Sono ottimi per layout rapidi, ma lo stile è spesso bianco/nero o regionale; non producono
  battlemap pittoriche con arredi e luci coerenti.

### 5. Generazione locale con ComfyUI + Qwen Image

- **ComfyUI**: <https://www.comfy.org/> (interfaccia e API locale)
- **Qwen Image 2.1**: modelli GGUF disponibili su Hugging Face/ModelScope; nel setup locale
  sono presenti `qwen-image-2.1-Q4_K_M.gguf`, text encoder `qwen3vl_8b_int8_convrot` e VAE
  `qwen_image_2.1_vae_bf16`.
- ComfyUI espone un'API HTTP: `POST /prompt`, `GET /history/{id}`, `GET /view`, `GET /queue`,
  `GET /internal/logs`, `POST /interrupt`. Nebbia usa questa API.
- È gratuito e privato, ma lento su GPU da 16 GB e non garantisce una griglia tattica:
  l'immagine va trattata come sfondo, con griglia sovrapposta e calibrata dall'app.

## Perché è nata Nebbia

Le opzioni gratuithe esistenti coprono bene il “VTT completo” (AtlasVTT, MapTool) ma:

- richiedono un'app da installare e configurare (Obsidian + plugin, oppure Java/MapTool);
- non sono pensate per un **monitor disteso con miniature fisiche** e un HUD minimale;
- non integrano la **generazione automatica** delle mappe della campagna;
- AtlasVTT è ottimo ma vuole che la mappa sia già pronta e gestita dentro Obsidian.

Nebbia è volutamente più piccola:

- server Python senza dipendenze strane, browser come client;
- due viste sincronizzate (DM e tavolo) via SSE;
- nebbia a maschera, con rivelazione a pennello o a stanza;
- segnalini digitali che scompaiono sotto la nebbia;
- generatore procedurale per mappe con stanze/muri coerenti;
- generatore AI integrato via ComfyUI (Qwen 2.1) con coda, progresso e fallback OpenAI manuale.

## Come funziona la nebbia (note tecniche)

La maggior parte dei VTT usa una o più maschere raster:

- **explored mask** = zone già viste, permanente;
- **visible mask** = zone attualmente in vista, calcolata da luci + muri (line-of-sight);
- il rendering composita un overlay nero: trasparente dove `visible`, semitrasparente dove
  `explored`, opaco altrove.

Nebbia usa due maschere canvas (`explored`, `visible`) disegnate con pennello morbido o rettangoli
di stanza. Il player disegna i token **sotto** l'overlay, quindi un nemico in una zona non svelata
non appare. Il DM può vedere la mappa sotto la nebbia (ghost) per preparare la scena.
Una versione futura può aggiungere il line-of-sight automatico usando i segmenti di muro che il
generatore procedurale già esporta nei metadati.

## Fonti consultate

- AtlasVTT — README e sito: <https://github.com/atlas-vtt/atlas-vtt>, <https://atlas-vtt.dev/>
- MapTool — pagina ufficiale: <https://www.rptools.net/toolbox/maptool/>
- Owlbear Rodeo: <https://owlbear.rodeo/>
- Watabou One Page Dungeon: <https://watabou.itch.io/one-page-dungeon>
- donjon: <https://donjon.bin.sh/fantasy/dungeon/>
- Dungeon Scrawl: <https://dungeonscrawl.com/>
- Azgaar: <https://azgaar.github.io/Fantasy-Map-Generator/>
- ComfyUI: <https://www.comfy.org/>
- Guida al formato API ComfyUI: endpoint `/prompt`, `/history`, `/view`, `/queue` del server locale.

## Raccomandazione

- **Se vuoi un VTT completo e già collaudato**: AtlasVTT dentro Obsidian, gratis e offline.
- **Se vuoi la massima visione dinamica**: MapTool, gratis e open source, ma più complesso.
- **Se vuoi il tavolo minimale con nebbia, segnalini e generazione AI integrata**: Nebbia.
- **Per le mappe**: parti dai layout procedurali quando servono stanze e muri coerenti; usa
  Qwen/ComfyUI per l'atmosfera e i dettagli pittorici, poi calibra la griglia nell'app.
