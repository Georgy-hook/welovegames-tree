# Портреты для профиля

Девять портретов хранятся в `public/art/profile/`. Каждая аватарка — непрозрачный квадрат WebP 384 × 384 пикселя. Номер файла соответствует ячейке атласа слева направо, сверху вниз.

| Файл | Персонаж | English |
| --- | --- | --- |
| p1.webp | Подмигивающая лиса | Winking fox |
| p2.webp | Белый медведь | Polar bear |
| p3.webp | Пингвин | Penguin |
| p4.webp | Сонная сова | Sleepy owl |
| p5.webp | Хитрый енот | Grinning raccoon |
| p6.webp | Тюленёнок | Seal pup |
| p7.webp | Оленёнок | Reindeer calf |
| p8.webp | Снежный барс | Snow leopard |
| p9.webp | Хаски | Husky |

В Chromium проверены круглые аватарки в размерах 124, 48, 32 и 24 пикселя на светлом и тёмном фоне. У всех персонажей в круге видны глаза и выражение мордочки. У лисы и хаски край круга задевает кончики ушей, а у оленёнка — концы рогов. Используйте центральный кроп без дополнительного увеличения.

## Источник и подготовка

Атлас создан за один вызов встроенного OpenAI ImageGen. Для сверки стиля использованы игровые изображения `public/art/avatar.webp`, `public/art/friend.webp` и `public/art/toy7.webp`. Генерация шла по текстовому запросу без вложений. Исходный PNG имеет размер 1254 × 1254 пикселя. Его локальная рабочая копия находится в `work/portraits/atlas.png`.

SHA-256 исходника — `17CAFE47598897A14270138DE10B5BA4E76EFEFFF0AF9CACA6B36AA800E1D779`.

Sharp разделил изображение на девять квадратов 418 × 418 пикселей по границам 0, 418, 836 и 1254 на обеих осях. Каждый квадрат уменьшен до 384 × 384 и сохранён как WebP с параметрами `quality: 93`, `effort: 6`, `smartSubsample: true`. Круглая форма задаётся в интерфейсе. В сами файлы маска не встроена.

## Текст запроса

```text
Create one SQUARE 1:1 opaque game avatar atlas with exactly 3 columns × 3 rows. Nine equal full-bleed square tiles, mathematically aligned at exact thirds, no padding, no gaps, no gridlines, no badges or outer frames. Every tile is its own bright simple solid color backdrop right to its four edges with a very subtle gradient. Absolutely no text, numbers, logos or borders. Never draw circles around the portraits.
Nine different original winter animal mascots in a matching premium cozy casual videogame icon style. Hand-painted polished digital gouache, rich warm rimlight, glossy expressive eyes with clear white highlights, a soft dark plum silhouette outline, sculpted cheek fur and chunky colorful knitted winter accessories. Strong clean readable silhouettes for 32px icons, lively and a bit mischievous, a different expression per face. Carefully composed head-and-shoulders busts. Eyes at the exact center of each tile. Large centered faces filling 72% tile width. Keep the entire hat, ears, cheeks and chin inside the inscribed circle of each square with generous room for cropping, ears tucked close. Only the shoulders can run out through the bottom of their OWN tile. No paws, no props, no snow particles, no extra objects. Distinct simple background behind each one.
Top row, left to right: playful orange fox with one eye winking and an emerald beanie on cyan; proud white polar bear wearing red ski goggles pushed up on forehead and red scarf on rich violet; excited charcoal baby penguin with wide open beak and lilac earmuffs on tangerine.
Middle row: sleepy tawny owl with heavy eyelids and a chunky yellow scarf on deep teal; grinning gray raccoon with black eye mask and crimson pompom cap on golden yellow; curious white seal pup with whiskers and navy blue knitted hat on coral.
Bottom row: smiling chestnut reindeer with tiny rounded antlers, black nose and red-and-cream scarf on mint green; cheeky cream snow leopard cub with black rosettes, whiskers and cobalt headphones on raspberry pink; friendly blue-gray husky with white muzzle, bright blue eyes and tongue out, turquoise scarf on amber.
Keep the entire seamless mosaic perfectly square and strictly 3×3.
```
