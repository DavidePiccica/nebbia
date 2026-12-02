import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { audioEngine } from './audio/engine'
import { AMBIENCE_DEFS, AmbienceManager, type AmbienceDef } from './audio/ambience'
import { categories, sounds } from './data/library'
import { SCENES, type SceneDef } from './data/scenes'
import { COMBOS, type Combo } from './data/combos'
import type { SoundItem } from './types'
import FavoritesBar from './components/FavoritesBar'
import Soundboard from './components/Soundboard'
import AmbienceMixer from './components/AmbienceMixer'
import Scenes from './components/Scenes'
import Combos from './components/Combos'
import SceneEditor from './components/SceneEditor'
import ComboEditor from './components/ComboEditor'

type Tab = 'board' | 'ambience' | 'scenes' | 'combos'

const FAV_KEY = 'lotm.favorites'
const AMBIENCE_VOL_KEY = 'lotm.ambienceVolumes'
const MASTER_VOL_KEY = 'lotm.masterVolume'
const AMBIENCE_BUS_KEY = 'lotm.ambienceBusVolume'
const SCENES_KEY = 'lotm.scenes.v2'
const COMBOS_KEY = 'lotm.combos.v2'

function readJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8)

const DIGITS = '1234567890'

export default function App() {
  const soundById = useMemo(() => new Map(sounds.map((s) => [s.id, s])), [])
  const soundsByCategory = useMemo(() => {
    const map = new Map<string, SoundItem[]>()
    for (const s of sounds) {
      const list = map.get(s.category) ?? []
      list.push(s)
      map.set(s.category, list)
    }
    return map
  }, [])

  const [tab, setTab] = useState<Tab>('board')
  const [activeCategory, setActiveCategory] = useState(categories[0]?.id ?? '')
  const [search, setSearch] = useState('')
  const [favorites, setFavorites] = useState<string[]>(() => {
    const stored = readJSON<string[]>(FAV_KEY, [])
    const valid = new Set(sounds.map((s) => s.id))
    return stored.filter((id) => valid.has(id))
  })
  const [masterVolume, setMasterVolume] = useState(() => {
    const v = localStorage.getItem(MASTER_VOL_KEY)
    return v === null ? 0.85 : Number(v)
  })
  const [ambienceBus, setAmbienceBus] = useState(() => {
    const v = localStorage.getItem(AMBIENCE_BUS_KEY)
    return v === null ? 1 : Number(v)
  })
  const [ambienceVolumes, setAmbienceVolumes] = useState<Record<string, number>>(() =>
    readJSON(AMBIENCE_VOL_KEY, {}),
  )
  const [activeAmbience, setActiveAmbience] = useState<string[]>([])

  const [scenes, setScenes] = useState<SceneDef[]>(() => readJSON(SCENES_KEY, SCENES))
  const [combos, setCombos] = useState<Combo[]>(() => {
    // I combo salvati in localStorage possono citare suoni non più presenti
    // (es. la vecchia categoria impacts): si scartano i passi orfani.
    const validFiles = new Set(sounds.map((s) => s.file))
    return readJSON<Combo[]>(COMBOS_KEY, COMBOS)
      .map((c) => ({ ...c, steps: c.steps.filter((step) => validFiles.has(step.file)) }))
      .filter((c) => c.steps.length > 0)
  })

  const [comboEditor, setComboEditor] = useState<{ editingId: string | null; initial: Combo } | null>(
    null,
  )
  const [sceneEditor, setSceneEditor] = useState<{
    editingId: string | null
    initial: SceneDef
  } | null>(null)

  const managerRef = useRef<AmbienceManager | null>(null)
  const getManager = useCallback(() => {
    if (!managerRef.current) {
      managerRef.current = new AmbienceManager(
        () => audioEngine.context,
        () => audioEngine.ambienceDestination,
      )
    }
    return managerRef.current
  }, [])

  useEffect(() => {
    audioEngine.setMasterVolume(masterVolume)
  }, [masterVolume])

  useEffect(() => {
    audioEngine.setAmbienceVolume(ambienceBus)
  }, [ambienceBus])

  useEffect(() => {
    localStorage.setItem(FAV_KEY, JSON.stringify(favorites))
  }, [favorites])

  useEffect(() => {
    localStorage.setItem(MASTER_VOL_KEY, String(masterVolume))
  }, [masterVolume])

  useEffect(() => {
    localStorage.setItem(AMBIENCE_BUS_KEY, String(ambienceBus))
  }, [ambienceBus])

  useEffect(() => {
    localStorage.setItem(AMBIENCE_VOL_KEY, JSON.stringify(ambienceVolumes))
  }, [ambienceVolumes])

  useEffect(() => {
    localStorage.setItem(SCENES_KEY, JSON.stringify(scenes))
  }, [scenes])

  useEffect(() => {
    localStorage.setItem(COMBOS_KEY, JSON.stringify(combos))
  }, [combos])

  const playSound = useCallback((item: SoundItem) => {
    void audioEngine.play(import.meta.env.BASE_URL + item.file)
  }, [])

  const toggleFavorite = useCallback((item: SoundItem) => {
    setFavorites((prev) => {
      if (prev.includes(item.id)) return prev.filter((x) => x !== item.id)
      if (prev.length >= 12) return prev
      return [...prev, item.id]
    })
  }, [])

  const removeFavorite = useCallback((id: string) => {
    setFavorites((prev) => prev.filter((x) => x !== id))
  }, [])

  const clearFavorites = useCallback(() => setFavorites([]), [])

  const toggleAmbience = useCallback(
    (def: AmbienceDef) => {
      const manager = getManager()
      if (manager.isActive(def.id)) {
        manager.stop(def.id)
        setActiveAmbience((prev) => prev.filter((id) => id !== def.id))
      } else {
        manager.start(def, ambienceVolumes[def.id] ?? 0.5)
        setActiveAmbience((prev) => [...prev, def.id])
      }
    },
    [ambienceVolumes, getManager],
  )

  const setAmbienceVolume = useCallback((id: string, v: number) => {
    setAmbienceVolumes((prev) => ({ ...prev, [id]: v }))
    getManager().setVolume(id, v)
  }, [getManager])

  const stopAll = useCallback(() => {
    getManager().stopAll()
    setActiveAmbience([])
  }, [getManager])

  const applyScene = useCallback((scene: SceneDef) => {
    const manager = getManager()
    manager.stopAll()
    const nextVol: Record<string, number> = {}
    const nextActive: string[] = []
    for (const def of AMBIENCE_DEFS) {
      const v = scene.layers[def.id] ?? 0
      nextVol[def.id] = v
      if (v > 0) {
        manager.start(def, v)
        nextActive.push(def.id)
      }
    }
    setAmbienceVolumes(nextVol)
    setActiveAmbience(nextActive)
    setTab('ambience')
  }, [getManager])

  const triggerCombo = useCallback((combo: Combo) => {
    for (const step of combo.steps) {
      window.setTimeout(() => {
        void audioEngine.play(import.meta.env.BASE_URL + step.file, { volume: step.volume })
      }, step.delay)
    }
  }, [])

  const startNewCombo = useCallback(() => {
    setComboEditor({ editingId: null, initial: { id: uid(), name: '', description: '', steps: [] } })
  }, [])

  const startEditCombo = useCallback((combo: Combo) => {
    setComboEditor({ editingId: combo.id, initial: { ...combo } })
  }, [])

  const saveCombo = useCallback((combo: Combo) => {
    setCombos((prev) => {
      const idx = prev.findIndex((c) => c.id === combo.id)
      if (idx === -1) return [...prev, combo]
      const next = [...prev]
      next[idx] = combo
      return next
    })
    setComboEditor(null)
  }, [])

  const deleteCombo = useCallback((id: string) => {
    setCombos((prev) => prev.filter((c) => c.id !== id))
  }, [])

  const startNewScene = useCallback(() => {
    const layers: Record<string, number> = {}
    for (const def of AMBIENCE_DEFS) {
      layers[def.id] = activeAmbience.includes(def.id) ? (ambienceVolumes[def.id] ?? 0.5) : 0
    }
    setSceneEditor({ editingId: null, initial: { id: uid(), name: '', description: '', layers } })
  }, [activeAmbience, ambienceVolumes])

  const startEditScene = useCallback((scene: SceneDef) => {
    setSceneEditor({ editingId: scene.id, initial: { ...scene } })
  }, [])

  const saveScene = useCallback((scene: SceneDef) => {
    setScenes((prev) => {
      const idx = prev.findIndex((s) => s.id === scene.id)
      if (idx === -1) return [...prev, scene]
      const next = [...prev]
      next[idx] = scene
      return next
    })
    setSceneEditor(null)
  }, [])

  const deleteScene = useCallback((id: string) => {
    setScenes((prev) => prev.filter((s) => s.id !== id))
  }, [])

  const visibleSounds = useMemo(() => {
    const q = search.trim().toLowerCase()
    const list = soundsByCategory.get(activeCategory) ?? []
    if (!q) return list
    return list.filter((s) => s.name.toLowerCase().includes(q))
  }, [search, activeCategory, soundsByCategory])

  const hotkeyForId = useMemo(() => {
    const map = new Map<string, string>()
    visibleSounds.slice(0, 10).forEach((s, i) => map.set(s.id, DIGITS[i]))
    return map
  }, [visibleSounds])

  const favoriteItems = useMemo(
    () => favorites.map((id) => soundById.get(id)).filter((s): s is SoundItem => Boolean(s)),
    [favorites, soundById],
  )

  const hotbarRef = useRef<SoundItem[]>([])
  const favoritesRef = useRef<SoundItem[]>([])
  const tabRef = useRef<Tab>('board')

  useEffect(() => {
    hotbarRef.current = visibleSounds.slice(0, 10)
    favoritesRef.current = favoriteItems
    tabRef.current = tab
  }, [visibleSounds, favoriteItems, tab])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (
        t &&
        (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)
      ) {
        return
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return

      if (e.key.startsWith('F') && e.key.length >= 2 && e.key.length <= 3) {
        const n = Number(e.key.slice(1))
        if (Number.isInteger(n) && n >= 1 && n <= 12) {
          const item = favoritesRef.current[n - 1]
          if (item) {
            e.preventDefault()
            playSound(item)
          }
        }
        return
      }

      if (tabRef.current !== 'board') return
      const idx = DIGITS.indexOf(e.key)
      if (idx >= 0) {
        const item = hotbarRef.current[idx]
        if (item) {
          e.preventDefault()
          playSound(item)
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [playSound])

  return (
    <div className="app">
      <header className="header">
        <div className="brand">
          <h1>The Mysteries</h1>
          <p>A LOTM-inspired sound vault for tabletop sessions</p>
        </div>
        <div className="controls">
          <label className="control">
            <span>Master</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={masterVolume}
              onChange={(e) => setMasterVolume(Number(e.target.value))}
            />
          </label>
          <label className="control">
            <span>Ambience</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={ambienceBus}
              onChange={(e) => setAmbienceBus(Number(e.target.value))}
            />
          </label>
          <button type="button" className="stop-all" onClick={stopAll}>
            Stop All
          </button>
        </div>
      </header>

      <FavoritesBar
        favorites={favoriteItems}
        onPlay={playSound}
        onRemove={removeFavorite}
        onClear={clearFavorites}
      />

      <nav className="main-tabs">
        <button
          type="button"
          className={`main-tab${tab === 'board' ? ' is-active' : ''}`}
          onClick={() => setTab('board')}
        >
          Soundboard
        </button>
        <button
          type="button"
          className={`main-tab${tab === 'ambience' ? ' is-active' : ''}`}
          onClick={() => setTab('ambience')}
        >
          Ambience
        </button>
        <button
          type="button"
          className={`main-tab${tab === 'scenes' ? ' is-active' : ''}`}
          onClick={() => setTab('scenes')}
        >
          Scenes
        </button>
        <button
          type="button"
          className={`main-tab${tab === 'combos' ? ' is-active' : ''}`}
          onClick={() => setTab('combos')}
        >
          Combos
        </button>
      </nav>

      <main className="content">
        {tab === 'board' ? (
          <Soundboard
            categories={categories}
            activeCategory={activeCategory}
            onSelectCategory={setActiveCategory}
            search={search}
            onSearch={setSearch}
            sounds={visibleSounds}
            hotkeyForId={hotkeyForId}
            favoriteIds={new Set(favorites)}
            onPlay={playSound}
            onToggleFavorite={toggleFavorite}
          />
        ) : null}
        {tab === 'ambience' ? (
          <AmbienceMixer
            defs={AMBIENCE_DEFS}
            activeIds={activeAmbience}
            volumes={ambienceVolumes}
            onToggle={toggleAmbience}
            onVolume={setAmbienceVolume}
          />
        ) : null}
        {tab === 'scenes' ? (
          <Scenes
            scenes={scenes}
            onApply={applyScene}
            onNew={startNewScene}
            onEdit={startEditScene}
            onDelete={deleteScene}
          />
        ) : null}
        {tab === 'combos' ? (
          <Combos
            combos={combos}
            onTrigger={triggerCombo}
            onNew={startNewCombo}
            onEdit={startEditCombo}
            onDelete={deleteCombo}
          />
        ) : null}
      </main>

      {comboEditor ? (
        <ComboEditor
          initial={comboEditor.initial}
          sounds={sounds}
          onSave={saveCombo}
          onClose={() => setComboEditor(null)}
        />
      ) : null}
      {sceneEditor ? (
        <SceneEditor
          initial={sceneEditor.initial}
          ambienceDefs={AMBIENCE_DEFS}
          onSave={saveScene}
          onClose={() => setSceneEditor(null)}
        />
      ) : null}

      <footer className="footer">
        <p>
          SFX by Kenney (kenney.nl, CC0), OpenGameArt contributors (CC0 / CC-BY / CC-BY-SA)
          and BigSoundBank (CC0). See credits for full attribution. Fully offline and free.
        </p>
      </footer>
    </div>
  )
}
