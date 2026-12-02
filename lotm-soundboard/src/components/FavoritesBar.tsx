import type { SoundItem } from '../types'

interface Props {
  favorites: SoundItem[]
  onPlay: (item: SoundItem) => void
  onRemove: (id: string) => void
  onClear: () => void
}

export default function FavoritesBar({ favorites, onPlay, onRemove, onClear }: Props) {
  return (
    <div className="favorites-bar">
      <div className="favorites-title">Favourites</div>
      <div className="favorites-slots">
        {favorites.map((item, i) => (
          <div key={item.id} className="fav-slot">
            <button type="button" className="fav-button" title={item.name} onClick={() => onPlay(item)}>
              <span className="hotkey">F{i + 1}</span>
              <span className="fav-name">{item.name}</span>
            </button>
            <button type="button" className="fav-remove" title="Remove" onClick={() => onRemove(item.id)}>
              ×
            </button>
          </div>
        ))}
        {favorites.length === 0 ? (
          <span className="fav-empty">Star sounds to pin them here. Press F1-F12 to trigger.</span>
        ) : null}
      </div>
      {favorites.length > 0 ? (
        <button type="button" className="fav-clear" onClick={onClear}>
          Clear
        </button>
      ) : null}
    </div>
  )
}
