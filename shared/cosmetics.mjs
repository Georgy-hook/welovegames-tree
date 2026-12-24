// IDs are saved in SQLite. Keep them stable when changing labels or art.
// The empty string is the built-in appearance for each slot.
export const slots = ['portrait', 'frame', 'banner', 'badge', 'title', 'ink']

const picture = (slot, id, price, ru, en, asset = 'profile/' + id) => ({
  id,
  slot,
  price,
  ru,
  en,
  image: '/art/' + asset + '.webp',
})
const title = (id, price, ru, en) => ({ id, slot: 'title', price, ru, en })
const ink = (id, price, ru, en, night, day) => ({ id, slot: 'ink', price, ru, en, night, day })
export const cosmetics = [
  picture('portrait', 'p1', 0, 'Лиса', 'Fox'),
  picture('portrait', 'p2', 0, 'Белый мишка', 'Polar bear'),
  picture('portrait', 'p3', 35, 'Пингвин', 'Penguin'),
  picture('portrait', 'p4', 50, 'Сонная сова', 'Sleepy owl'),
  picture('portrait', 'p5', 75, 'Хитрый енот', 'Raccoon'),
  picture('portrait', 'p6', 90, 'Тюленёнок', 'Seal pup'),
  picture('portrait', 'p7', 120, 'Оленёнок', 'Reindeer'),
  picture('portrait', 'p8', 165, 'Снежный барс', 'Snow leopard'),
  picture('portrait', 'p9', 240, 'Хаски', 'Husky'),
  picture('frame', 'f1', 55, 'Ледяная искра', 'Frost spark'),
  picture('frame', 'f2', 85, 'Пламенный рубин', 'Blazing ruby'),
  picture('frame', 'f3', 150, 'Северное сияние', 'Northern lights'),
  picture('frame', 'f4', 250, 'Корона зимы', 'Winter crown'),
  picture('banner', 'b1', 45, 'Маяк в бухте', 'Ice Bay Lighthouse'),
  picture('banner', 'b2', 65, 'Площадь', 'Christmas Square'),
  picture('banner', 'b3', 135, 'Северное сияние', 'Northern lights'),
  picture('banner', 'b4', 230, 'Алый дракон', 'Scarlet dragon'),
  picture('badge', 'd1', 0, 'Росток', 'Sprout', 'sprout'),
  picture('badge', 'd2', 15, 'Печенька', 'Cookie', 'toy4'),
  picture('badge', 'd3', 25, 'Игрок', 'Gamer', 'joystick'),
  picture('badge', 'd4', 35, 'Мандариновый кот', 'Ginger cat', 'toy5'),
  picture('badge', 'd5', 45, 'Пингвин', 'Penguin', 'toy7'),
  picture('badge', 'd6', 60, 'Любовь', 'Love', 'heart-toy'),
  picture('badge', 'd7', 85, 'Месяц', 'Crescent', 'top-moon'),
  picture('badge', 'd8', 150, 'Звезда', 'Star', 'top-ruby'),
  { id: 'd9', slot: 'badge', medals: 3, ru: 'Кубок', en: 'Trophy', image: '/art/cup.webp' },
  title('t1', 0, 'Свой в чате', 'Chat regular'),
  title('t2', 20, 'Тут за смайлами', 'Here for emotes'),
  title('t3', 35, 'Почти не сплю', 'Still awake'),
  title('t4', 45, 'Ель на вырост', 'Tree in training'),
  title('t5', 65, 'Гроза снежков', 'Snowball ace'),
  title('t6', 85, 'Ловец верхушек', 'Star collector'),
  title('t7', 120, 'До конца стрима', 'Last one watching'),
  title('t8', 210, 'Легенда сугробов', 'Snowdrift legend'),
  { id: 't9', slot: 'title', medals: 6, ru: 'Мастер мини-игр', en: 'Arcade ace' },
  ink('c1', 0, 'Мята', 'Mint', '#71efca', '#006852'),
  ink('c2', 20, 'Персик', 'Peach', '#ffb38b', '#943300'),
  ink('c3', 25, 'Небо', 'Sky', '#8fd6ff', '#005893'),
  ink('c4', 35, 'Сирень', 'Lilac', '#d3b6ff', '#6631a1'),
  ink('c5', 55, 'Клюква', 'Cranberry', '#ffabc9', '#a1124c'),
  ink('c6', 80, 'Золото', 'Gold', '#ffdc78', '#835500'),
]
export const byId = new Map(cosmetics.map((item) => [item.id, item]))
