import type { Category } from '../data/manifest'
import type { SoundItem } from '../types'
import SoundButton from './SoundButton'

interface Props {
  categories: Category[]
  activeCategory: string
  onSelectCategory: (id: string) => void
  search: string
  onSearch: (v: string) => void
  sounds: SoundItem[]
  hotkeyForId: Map<string, string>
  favoriteIds: Set<string>
  onPlay: (item: SoundItem) => void
  onToggleFavorite: (item: SoundItem) => void
}

export default function Soundboard({
  categories,
  activeCategory,
  onSelectCategory,
  search,
  onSearch,
  sounds,
  hotkeyForId,
  favoriteIds,
  onPlay,
  onToggleFavorite,
}: Props) {
  return (
    <div className="soundboard">
      <div className="board-toolbar">
        <div className="category-tabs">
          {categories.map((c) => (
            <button
              key={c.id}
              type="button"
              className={`tab${c.id === activeCategory ? ' is-active' : ''}`}
              onClick={() => onSelectCategory(c.id)}
            >
              {c.label}
            </button>
          ))}
        </div>
        <input
          className="search"
          type="search"
          placeholder="Filter sounds..."
          value={search}
          onChange={(e) => onSearch(e.target.value)}
        />
      </div>

      <div className="sound-grid">
        {sounds.map((s) => (
          <SoundButton
            key={s.id}
            item={s}
            hotkey={hotkeyForId.get(s.id)}
            favorite={favoriteIds.has(s.id)}
            onPlay={onPlay}
            onToggleFavorite={onToggleFavorite}
          />
        ))}
        {sounds.length === 0 ? <p className="empty">No sounds match your filter.</p> : null}
      </div>
    </div>
  )
}
