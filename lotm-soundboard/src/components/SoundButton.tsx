import type { SoundItem } from '../types'

interface Props {
  item: SoundItem
  hotkey?: string
  favorite: boolean
  onPlay: (item: SoundItem) => void
  onToggleFavorite: (item: SoundItem) => void
}

export default function SoundButton({ item, hotkey, favorite, onPlay, onToggleFavorite }: Props) {
  return (
    <button
      type="button"
      className={`sound-button${favorite ? ' is-favorite' : ''}`}
      title={item.name}
      onClick={() => onPlay(item)}
    >
      {hotkey ? <span className="hotkey">{hotkey}</span> : null}
      <span className="sound-name">{item.name}</span>
      <span
        className="star"
        role="button"
        tabIndex={0}
        title={favorite ? 'Remove from favourites' : 'Add to favourites (F1-F12)'}
        onClick={(e) => {
          e.stopPropagation()
          onToggleFavorite(item)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            e.stopPropagation()
            onToggleFavorite(item)
          }
        }}
      >
        {favorite ? '★' : '☆'}
      </span>
    </button>
  )
}
