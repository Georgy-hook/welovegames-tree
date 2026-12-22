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

// Keep the gallery and the animation on the same revision even if the
// previous snowman is still in the browser's static asset cache.
export const snowFriend = '/art/snow-friend.webp?v=2'

export function sceneCover({ id, kind, actor }) {
  if (id === 'fox-hide') return snowFriend
  if (kind !== '3d') return '/parade/' + actor + '/0.webp'
  const updated = actor === 'keeper' || actor === 'georgy'
  return '/parade/' + actor + '.webp' + (updated ? '?v=2' : '')
}

export const scenes = [
  sprite('santa-gift', 'santa', 8600, 'Подарок с неба', 'A gift from the sky'),
  sprite('cat-paw', 'cat', 8100, 'Котёнок и шарик', 'Kitten and bauble', { toy: true }),
  model('georgy-toast', 'georgy', 'Toast', 8100, 'Тост Георгия', 'A toast from Georgy'),
  sprite('rabbit-hurdles', 'rabbit', 6600, 'Скачки по сугробам', 'Snowball hurdles'),
  model('flamingo-glide', 'flamingo', 'Cruise', 8800, 'Розовый вираж', 'Banking in pink'),
  sprite('elf-juggle', 'elf', 9200, 'Эльф-жонглёр', 'Juggling elf'),
  model('keeper-hello', 'keeper', 'Greet', 13600, 'Привет от хранителя', 'A wave from the keeper'),
  sprite('penguin-bells', 'penguin', 7400, 'Ледовый слалом', 'Jingle slalom'),
  model('airmail-letter', 'airmail', 'Homeward', 9100, 'Письмо для чата', 'A letter for chat'),
  sprite('fox-star', 'fox', 7200, 'Поймать звезду', 'Catch a star'),
  sprite('cat-chase', 'cat', 6400, 'Укатившийся шарик', 'Runaway bauble'),
  model('georgy-look', 'georgy', 'Look', 8200, 'Георгий и комета', 'Georgy spots a comet'),
  sprite('santa-bells', 'santa', 9300, 'Бубенцы над лесом', 'Sleigh bells'),
  sprite('rabbit-leaf', 'rabbit', 7700, 'Последний листок', 'The last leaf'),
  model('keeper-tea', 'keeper', 'Tea', 16100, 'Чай на морозе', 'A tea break'),
  sprite('penguin-race', 'penguin', 7300, 'Кто быстрее?', 'Race the rabbit'),
  model('flamingo-dive', 'flamingo', 'Cruise', 8700, 'Нырок за сердцем', 'Dive for a heart'),
  sprite('elf-mail', 'elf', 8800, 'Почта эльфов', 'Elf express'),
  sprite('fox-hide', 'fox', 8200, 'Прятки за снеговиком', 'Hide and seek'),
  model('airmail-loop', 'airmail', 'Homeward', 10300, 'Мёртвая петля', 'Loop the loop'),
  sprite('cat-ambush', 'cat', 8000, 'Снежная засада', 'Snowball ambush'),
  model('georgy-nod', 'georgy', 'Nod', 6900, 'Георгий встречает чат', 'Georgy greets chat'),
  sprite('santa-star', 'santa', 8200, 'Звёздный след', 'A trail of stars'),
  sprite('penguin-avalanche', 'penguin', 7500, 'Снежный ком', 'Rolling snow'),
  model('keeper-window', 'keeper', 'Window', 11800, 'Проверка гирлянд', 'Checking the lights'),
  sprite('elf-gifts', 'elf', 9100, 'Башня подарков', 'Tower of gifts'),
  model('flamingo-santa', 'flamingo', 'Cruise', 9600, 'Эскорт для Санты', 'Escorting Santa'),
  sprite('fox-lantern', 'fox', 7800, 'Лисёнок зажигает огни', 'Lighting the way'),
]
