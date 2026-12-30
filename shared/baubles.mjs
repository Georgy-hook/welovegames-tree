// Omitted on older saves. Classic keeps the ornament's own silhouette.
export const shapes = ['classic', 'round', 'drop', 'facet', 'star', 'heart', 'violet']
export const finishes = [
  'original',
  'ruby',
  'amber',
  'emerald',
  'ice',
  'sapphire',
  'amethyst',
  'rose',
  'pearl',
]
export const finishColors = {
  ruby: '#f13252',
  amber: '#ffac2d',
  emerald: '#14bb80',
  ice: '#24dfea',
  sapphire: '#3974ff',
  amethyst: '#9b52ef',
  rose: '#fa57aa',
  pearl: '#fff4de',
}
export const finishNames = {
  original: ['Исходный', 'Original'],
  ruby: ['Рубин', 'Ruby'],
  amber: ['Янтарь', 'Amber'],
  emerald: ['Изумруд', 'Emerald'],
  ice: ['Лёд', 'Ice'],
  sapphire: ['Сапфир', 'Sapphire'],
  amethyst: ['Аметист', 'Amethyst'],
  rose: ['Роза', 'Rose'],
  pearl: ['Жемчуг', 'Pearl'],
}

// The same emote must look identical in the shop, a gift, and every visitor's tree.
// A saved choice (even "classic") always wins over the automatic colourway.
export function defaultLook(item) {
  const key = item?.key
  if (key?.startsWith('twitch_') && item.shape == null && item.finish == null) {
    let n = 0
    for (let i = 0; i < key.length; i++) n = (Math.imul(n, 31) + key.charCodeAt(i)) >>> 0
    // Older Twitch emotes have consecutive numeric IDs. Fold the low bits into the hue.
    n = Math.imul(n ^ (n >>> 16), 0x9e3779b1) >>> 0
    return {
      shape: shapes[1 + (n % (shapes.length - 1))],
      finish: finishes[1 + ((n >>> 8) % (finishes.length - 1))],
    }
  }
  return {
    shape: shapes.includes(item?.shape) ? item.shape : 'classic',
    finish: finishes.includes(item?.finish) ? item.finish : 'original',
  }
}
