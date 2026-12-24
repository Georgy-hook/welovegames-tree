// Permanent personal trims. Prices are in the same earned coins as toppers.
// The two sRGB colours tint the silver and gold parts of the Blender meshes.
export const DEFAULT_TINSEL = 'champagne'
export const tinsels = [
  {
    key: DEFAULT_TINSEL,
    kind: 'foil',
    price: 0,
    ru: 'Шампанское',
    en: 'Champagne',
    colors: ['#c5d2dd', '#dfb36c'],
  },
  { key: 'frost', kind: 'foil', price: 70, ru: 'Иней', en: 'Hoarfrost', colors: ['#88e4fc', '#f4fcff'] },
  {
    key: 'cranberry',
    kind: 'foil',
    price: 110,
    ru: 'Клюква',
    en: 'Cranberry',
    colors: ['#f22d49', '#ffce67'],
  },
  {
    key: 'stream',
    kind: 'foil',
    price: 140,
    ru: 'Огни чата',
    en: 'Chat lights',
    colors: ['#b073ff', '#fc82dd'],
  },
  {
    key: 'peppermint',
    kind: 'ribbon',
    price: 160,
    ru: 'Леденец',
    en: 'Candy cane',
    colors: ['#fff8e9', '#ec2b3c'],
  },
  {
    key: 'velvet',
    kind: 'ribbon',
    price: 220,
    ru: 'Бархат',
    en: 'Velvet',
    colors: ['#b51c4a', '#ffcd5b'],
  },
  {
    key: 'aurora',
    kind: 'ribbon',
    price: 280,
    ru: 'Полярная ночь',
    en: 'Polar night',
    colors: ['#32e7cd', '#9676ff'],
  },
  { key: 'pearl', kind: 'beads', price: 190, ru: 'Жемчуг', en: 'Pearl', colors: ['#fff2e4', '#e4bc70'] },
  { key: 'holly', kind: 'beads', price: 260, ru: 'Рябина', en: 'Rowan', colors: ['#eb1732', '#ffbe50'] },
  {
    key: 'sapphire',
    kind: 'beads',
    price: 350,
    ru: 'Сапфир',
    en: 'Sapphire',
    colors: ['#386ef4', '#78fdff'],
  },
]
export const tinselByKey = new Map(tinsels.map((item) => [item.key, item]))
