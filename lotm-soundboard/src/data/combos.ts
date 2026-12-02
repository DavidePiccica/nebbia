export interface ComboStep {
  file: string
  delay: number
  volume?: number
}

export interface Combo {
  id: string
  name: string
  description: string
  steps: ComboStep[]
}

export const COMBOS: Combo[] = [
  {
    id: 'intruder',
    name: 'Intruder',
    description: 'A door opens, footsteps cross the room, something crashes, then the door shuts.',
    steps: [
      { file: 'sounds/rpg-quest/rpg-audio-doorOpen_1.wav', delay: 0 },
      { file: 'sounds/rpg-quest/rpg-audio-footstep03.wav', delay: 500 },
      { file: 'sounds/rpg-quest/rpg-audio-footstep05.wav', delay: 1000 },
      { file: 'sounds/rpg-quest/rpg-audio-metalPot2.wav', delay: 1750 },
      { file: 'sounds/rpg-quest/rpg-audio-doorClose_1.wav', delay: 2900 },
    ],
  },
  {
    id: 'gunshot',
    name: 'Gunshot',
    description: 'A single black-powder revolver shot.',
    steps: [{ file: 'sounds/victorian/gunshot.wav', delay: 0 }],
  },
  {
    id: 'death-bell',
    name: 'Death Bell',
    description: 'Three sombre tolls.',
    steps: [
      { file: 'sounds/victorian/bell.wav', delay: 0 },
      { file: 'sounds/victorian/bell.wav', delay: 1600 },
      { file: 'sounds/victorian/bell.wav', delay: 3200 },
    ],
  },
  {
    id: 'ritual-cast',
    name: 'Ritual Casting',
    description: 'A click, a toll, and a heavy bell strike.',
    steps: [
      { file: 'sounds/rpg-quest/rpg-audio-metalClick.wav', delay: 0 },
      { file: 'sounds/victorian/bell.wav', delay: 250 },
      { file: 'sounds/victorian/bell.wav', delay: 1200 },
    ],
  },
  {
    id: 'typewriter',
    name: 'Typewriter',
    description: 'A rapid burst of keystrokes.',
    steps: [
      { file: 'sounds/victorian/typewriter.wav', delay: 0 },
      { file: 'sounds/victorian/typewriter.wav', delay: 160 },
      { file: 'sounds/victorian/typewriter.wav', delay: 320 },
      { file: 'sounds/victorian/typewriter.wav', delay: 480 },
      { file: 'sounds/victorian/typewriter.wav', delay: 640 },
    ],
  },
  {
    id: 'crow',
    name: 'Crow',
    description: 'A caw from the rooftops, then another.',
    steps: [
      { file: 'sounds/victorian/crow.wav', delay: 0 },
      { file: 'sounds/victorian/crow.wav', delay: 700 },
    ],
  },
  {
    id: 'door-slam',
    name: 'Door Slam',
    description: 'A heavy door slams shut.',
    steps: [
      { file: 'sounds/rpg-quest/rpg-audio-doorClose_4.wav', delay: 0 },
      { file: 'sounds/rpg-quest/rpg-audio-doorClose_1.wav', delay: 60 },
    ],
  },
  {
    id: 'knife-fight',
    name: 'Knife Attack',
    description: 'A blade is drawn, a slash, a lunge, and a step.',
    steps: [
      { file: 'sounds/rpg-quest/rpg-audio-drawKnife1.wav', delay: 0 },
      { file: 'sounds/rpg-quest/rpg-audio-knifeSlice.wav', delay: 200 },
      { file: 'sounds/rpg-quest/rpg-audio-footstep01.wav', delay: 600 },
      { file: 'sounds/rpg-quest/rpg-audio-footstep03.wav', delay: 1100 },
    ],
  },
  {
    id: 'stealth',
    name: 'Stealth Approach',
    description: 'Creaking floorboards and cautious footsteps.',
    steps: [
      { file: 'sounds/rpg-quest/rpg-audio-creak1.wav', delay: 0 },
      { file: 'sounds/rpg-quest/rpg-audio-footstep02.wav', delay: 400 },
      { file: 'sounds/rpg-quest/rpg-audio-creak2.wav', delay: 1200 },
    ],
  },
  {
    id: 'coins',
    name: 'Coin Toss',
    description: 'A handful of coins changes hands.',
    steps: [
      { file: 'sounds/rpg-quest/rpg-audio-handleCoins.wav', delay: 0 },
      { file: 'sounds/rpg-quest/rpg-audio-handleCoins2.wav', delay: 250 },
    ],
  },
]
