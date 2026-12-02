import manifest from './manifest'
import type { Category } from './manifest'
import type { SoundItem } from '../types'

const REMOVED = new Set(['ui-clicks', 'digital-beeps', 'casino-wins', 'impacts'])

const LABELS: Record<string, string> = {
  'rpg-quest': 'Doors, Books & Props',
}

const weatherSounds: SoundItem[] = [
  {
    id: 'w-thunder-long',
    name: 'Thunder — Long Roll',
    category: 'weather',
    categoryLabel: 'Weather',
    pack: 'BigSoundBank',
    file: 'sounds/weather/thunder-1.ogg',
    sizeBytes: 198691,
    license: 'CC0 1.0',
    author: 'Joseph SARDIN',
    sourceUrl: 'https://bigsoundbank.com/thunder-1-s2718.html',
  },
  {
    id: 'w-thunder-short',
    name: 'Thunder — Short Roll',
    category: 'weather',
    categoryLabel: 'Weather',
    pack: 'BigSoundBank',
    file: 'sounds/weather/thunder-2.ogg',
    sizeBytes: 49214,
    license: 'CC0 1.0',
    author: 'Joseph SARDIN',
    sourceUrl: 'https://bigsoundbank.com/thunder-2-s3113.html',
  },
  {
    id: 'w-thunder-clap',
    name: 'Thunder — Clap',
    category: 'weather',
    categoryLabel: 'Weather',
    pack: 'BigSoundBank',
    file: 'sounds/weather/thunder-3.ogg',
    sizeBytes: 111907,
    license: 'CC0 1.0',
    author: 'Joseph SARDIN',
    sourceUrl: 'https://bigsoundbank.com/thunder-3-s3114.html',
  },
  {
    id: 'w-thunder-deep',
    name: 'Thunder — Deep Clap',
    category: 'weather',
    categoryLabel: 'Weather',
    pack: 'BigSoundBank',
    file: 'sounds/weather/thunder-4.ogg',
    sizeBytes: 158238,
    license: 'CC0 1.0',
    author: 'Joseph SARDIN',
    sourceUrl: 'https://bigsoundbank.com/thunder-4-s3115.html',
  },
  {
    id: 'w-thunder-broad',
    name: 'Thunder — Broad Roll',
    category: 'weather',
    categoryLabel: 'Weather',
    pack: 'BigSoundBank',
    file: 'sounds/weather/thunder-5.ogg',
    sizeBytes: 203722,
    license: 'CC0 1.0',
    author: 'Joseph SARDIN',
    sourceUrl: 'https://bigsoundbank.com/thunder-5-s3116.html',
  },
  {
    id: 'w-thunder-near',
    name: 'Thunder — Near Clap',
    category: 'weather',
    categoryLabel: 'Weather',
    pack: 'BigSoundBank',
    file: 'sounds/weather/thunder-6.ogg',
    sizeBytes: 116975,
    license: 'CC0 1.0',
    author: 'Joseph SARDIN',
    sourceUrl: 'https://bigsoundbank.com/thunder-6-s3179.html',
  },
]

const victorianSounds: SoundItem[] = [
  {
    id: 'v-gunshot',
    name: 'Gunshot (Black Powder)',
    category: 'victorian',
    categoryLabel: 'Victorian',
    pack: 'OpenGameArt',
    file: 'sounds/victorian/gunshot.wav',
    sizeBytes: 1545152,
    license: 'CC0',
    author: 'OpenGameArt',
    sourceUrl: 'https://opengameart.org/content/gunshots',
  },
  {
    id: 'v-crow',
    name: 'Crow Caw',
    category: 'victorian',
    categoryLabel: 'Victorian',
    pack: 'OpenGameArt',
    file: 'sounds/victorian/crow.wav',
    sizeBytes: 209746,
    license: 'CC0',
    author: 'OpenGameArt',
    sourceUrl: 'https://opengameart.org/content/crow-caw',
  },
  {
    id: 'v-typewriter',
    name: 'Typewriter',
    category: 'victorian',
    categoryLabel: 'Victorian',
    pack: 'OpenGameArt',
    file: 'sounds/victorian/typewriter.wav',
    sizeBytes: 29106,
    license: 'CC0',
    author: 'OpenGameArt',
    sourceUrl: 'https://opengameart.org/content/typewriter-sounds',
  },
  {
    id: 'v-bell',
    name: 'Death Bell',
    category: 'victorian',
    categoryLabel: 'Victorian',
    pack: 'OpenGameArt',
    file: 'sounds/victorian/bell.wav',
    sizeBytes: 984384,
    license: 'CC-BY-SA 3.0',
    author: 'OpenGameArt',
    sourceUrl: 'https://opengameart.org/content/death-bell',
  },
]

export const categories: Category[] = manifest.categories
  .filter((c) => !REMOVED.has(c.id))
  .map((c) => ({ id: c.id, label: LABELS[c.id] ?? c.label }))
  .concat({ id: 'weather', label: 'Weather' }, { id: 'victorian', label: 'Victorian' })

export const sounds: SoundItem[] = [
  ...manifest.sounds.filter((s) => !REMOVED.has(s.category)),
  ...weatherSounds,
  ...victorianSounds,
]
