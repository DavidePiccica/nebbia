export interface SceneDef {
  id: string
  name: string
  description: string
  layers: Record<string, number>
}

export const SCENES: SceneDef[] = [
  {
    id: 'backlund-fog',
    name: 'Fog of Backlund',
    description: 'Gaslit streets swallowed by the grey fog. Wind, a dark presence, and a distant clock.',
    layers: { wind: 0.55, drone: 0.6, clock: 0.35 },
  },
  {
    id: 'backlund-streets',
    name: 'Backlund Streets',
    description: 'Horse carriages, factory hum, and a ticking clock amid the crowd.',
    layers: { gallop: 0.5, rumble: 0.4, crowd: 0.4, clock: 0.3 },
  },
  {
    id: 'market',
    name: 'Market Square',
    description: 'A busy bazaar: hawkers, chatter, hooves and church bells in the distance.',
    layers: { crowd: 0.65, gallop: 0.35, clock: 0.25 },
  },
  {
    id: 'ritual-chamber',
    name: 'Ritual Chamber',
    description: 'A circle of candles. Chanting, a dark presence, a racing heart, and crackling fire.',
    layers: { chant: 0.7, drone: 0.5, heartbeat: 0.5, fire: 0.4 },
  },
  {
    id: 'storm-at-sea',
    name: 'Storm at Sea',
    description: 'Running water, driving rain, thunder and gale winds.',
    layers: { water: 0.6, rain: 0.6, storm: 0.7, wind: 0.5 },
  },
  {
    id: 'cathedral',
    name: 'Evernight Cathedral',
    description: 'Hushed, holy dread. A dark presence, distant chant, and the tick of a clock.',
    layers: { drone: 0.5, chant: 0.4, clock: 0.3 },
  },
  {
    id: 'cemetery',
    name: 'Cemetery',
    description: 'A misty churchyard at dusk. Graveyard stillness, wind, and crickets.',
    layers: { cemetery: 0.6, wind: 0.4, night: 0.35 },
  },
  {
    id: 'country-road',
    name: 'Country Road at Night',
    description: 'A lonely road under moonlight: crickets, hooves, and a cold wind.',
    layers: { night: 0.55, gallop: 0.4, wind: 0.35 },
  },
  {
    id: 'investigation',
    name: 'Midnight Investigation',
    description: 'A quiet street, a nervous heart, wind and rain. Noir dread.',
    layers: { heartbeat: 0.55, clock: 0.3, wind: 0.4, rain: 0.35 },
  },
  {
    id: 'park',
    name: 'Public Gardens',
    description: 'A peaceful garden in the morning: birdsong, running water, a soft breeze.',
    layers: { birds: 0.5, water: 0.4, wind: 0.3 },
  },
  {
    id: 'sewers',
    name: 'The Sewers',
    description: 'Underground, wet and echoing. Running water, an eerie dungeon hum.',
    layers: { water: 0.5, drone: 0.45, dungeon: 0.45 },
  },
]
