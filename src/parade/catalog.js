import { windDuration } from './wind.js'

// Screen time includes entrances and exits. The same order is used by Play all.
const sprite = (id, actor, duration, ru, en, extra) => ({
  id,
  actor,
  kind: '2d',
  duration,
  ru,
  en,
  ...extra,
})
const model = (id, actor, clip, duration, ru, en) => ({ id, actor, kind: '3d', clip, duration, ru, en })

export const snowFriend = '/parade/snowman.webp'
export const snowEyes = '/parade/snowman-eyes.webp'

// Reuse one portrait per guest. Opening the gallery shouldn't fetch every
// expression from an actor's walk and jump cycles.
const portrait = { cat: 54, fox: 4, rabbit: 6, elf: 5, penguin: 5, santa: 6 }

// On phones a card occupies at most 48 CSS pixels. Keep the full
// illustration for higher-density cards. The stage picks its own size.
export function smallCover({ id, actor, kind }) {
  if (kind !== '2d' || id === 'fox-hide' || actor === 'wind') return
  return '/parade/cards/' + actor + '.webp'
}

export function sceneCover({ id, kind, actor }) {
  if (actor === 'wind') return '/hud/snow.webp'
  if (id === 'fox-hide') return '/parade/snowman-wink.webp'
  if (kind !== '3d') return '/parade/' + actor + '/' + portrait[actor] + '.webp'
  const updated = actor === 'georgy' || actor === 'flamingo'
  return '/parade/' + actor + '.webp' + (updated ? '?v=4' : actor === 'keeper' ? '?v=3' : '')
}

export const scenes = [
  sprite('santa-gift', 'santa', 8600, 'Подарок с неба', 'A gift from the sky'),
  sprite('cat-paw', 'cat', 8100, 'Котёнок и шарик', 'Kitten and bauble', { toy: true }),
  model('georgy-toast', 'georgy', 'Toast', 8100, 'Тост Георгия', 'A toast from Georgy'),
  sprite('rabbit-hurdles', 'rabbit', 7900, 'Скачки по сугробам', 'Snowball hurdles'),
  model('flamingo-glide', 'flamingo', 'Cruise', 8800, 'Розовый вираж', 'Banking in pink'),
  sprite('elf-juggle', 'elf', 9800, 'Эльф-жонглёр', 'Juggling elf'),
  model('keeper-hello', 'keeper', 'Greet', 13600, 'Привет от хранителя', 'A wave from the keeper'),
  sprite('penguin-bells', 'penguin', 7400, 'Ледовый слалом', 'Jingle slalom'),
  model('airmail-letter', 'airmail', 'Homeward', 9100, 'Письмо для чата', 'A letter for chat'),
  sprite('fox-star', 'fox', 10800, 'Поймать звезду', 'Catch a star'),
  sprite('cat-chase', 'cat', 6400, 'Укатившийся шарик', 'Runaway bauble'),
  model('georgy-look', 'georgy', 'Look', 8200, 'Георгий и комета', 'Georgy spots a comet'),
  sprite('santa-bells', 'santa', 9300, 'Бубенцы над лесом', 'Sleigh bells'),
  sprite('rabbit-leaf', 'rabbit', 9300, 'Последний листок', 'The last leaf'),
  model('keeper-tea', 'keeper', 'Tea', 16100, 'Чай на морозе', 'A tea break'),
  sprite('penguin-race', 'penguin', 8600, 'Кто быстрее?', 'Race the rabbit'),
  model('flamingo-dive', 'flamingo', 'Cruise', 8700, 'Нырок за сердцем', 'Dive for a heart'),
  sprite('elf-mail', 'elf', 9600, 'Почта эльфов', 'Elf express'),
  sprite('fox-hide', 'fox', 13400, 'Прятки за снеговиком', 'Hide and seek'),
  model('airmail-loop', 'airmail', 'Homeward', 10300, 'Мёртвая петля', 'Loop the loop'),
  sprite('cat-ambush', 'cat', 8000, 'Снежная засада', 'Snowball ambush'),
  model('georgy-nod', 'georgy', 'Nod', 6900, 'Георгий встречает чат', 'Georgy greets chat'),
  sprite('santa-star', 'santa', 8200, 'Звёздный след', 'A trail of stars'),
  sprite('penguin-avalanche', 'penguin', 8900, 'Снежный ком', 'Rolling snow'),
  model('keeper-window', 'keeper', 'Window', 11800, 'Проверка гирлянд', 'Checking the lights'),
  sprite('elf-gifts', 'elf', 10200, 'Башня подарков', 'Tower of gifts'),
  model('flamingo-santa', 'flamingo', 'Cruise', 9600, 'Эскорт для Санты', 'Escorting Santa'),
  sprite('fox-lantern', 'fox', 12600, 'Лисёнок зажигает огни', 'Lighting the way'),
  sprite('wind-gust', 'wind', windDuration, 'Позёмка', 'Snow flurry'),
]
