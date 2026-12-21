# Рамки для аватаров

В каталоге `public/art/profile/` лежат четыре прозрачные рамки WebP размером 400 × 400 пикселей. Поместите круглое фото по центру квадрата, оставьте по 16% с каждой стороны и наложите рамку поверх. Диаметр фото составит 68% ширины квадрата. Обрезайте по кругу только фотографию, чтобы сохранить кончики снежинки и короны.

| Файл | Название | English | Вырезка из атласа, x и y | Ширина × высота | Центр фото в атласе |
| --- | --- | --- | --- | --- | --- |
| f1.webp | Ледяная искра | Frost spark | 0, 0 | 606 × 606 | 316, 313 |
| f2.webp | Пламенный рубин | Blazing ruby | 606, 0 | 648 × 606 | 932, 310 |
| f3.webp | Северное сияние | Northern lights | 0, 606 | 606 × 648 | 312, 933 |
| f4.webp | Корона зимы | Winter crown | 606, 606 | 648 × 648 | 927, 934 |

## Подготовка и проверка

Встроенный Image Gen с параметром `transparent_background: true` создал один атлас 1254 × 1254. SHA-256 исходного PNG — `969e605f0c37bd7da60fc21a75db1a6f04776b948423684b07845bc99dad42ce`. Координаты в таблице отсчитываются от верхнего левого угла. Для каждой вырезки в Sharp добавили прозрачные поля до 656 × 656 так, чтобы центр отверстия оказался в точке (328, 328). Затем уменьшили до 400 × 400 и упаковали в WebP с параметрами `quality: 95`, `alphaQuality: 75`, `effort: 4`.

У всех четырёх файлов центральный круг радиусом 90 пикселей и крайние строки и столбцы полностью прозрачны. По границе фотографии на радиусе 136 пикселей проверили 720 направлений. Минимальное значение альфа-канала составило 252 из 255, поэтому край фотографии скрыт за ободком.

В Chromium проверили лису и сову в каждой рамке на светлом и тёмном фоне при ширине 156, 80, 48 и 32 пикселя. Для списка игроков лучше отвести хотя бы 48 пикселей. При 32 пикселях рамки различаются по цвету и силуэту, но лицо занимает всего около 20 пикселей.

## Запрос к Image Gen

```text
Create a single square RGBA game UI asset atlas on real transparency. Four premium collectible CIRCULAR avatar frame overlays, no avatars inside. Exactly two columns and two rows of equal square cells. One perfectly round ring seen directly from the front per quadrant, equal scale. Each circle centered in its own quadrant, with their centers at 25% 25%, 75% 25%, 25% 75%, 75% 75% of canvas. Each cell has at least 5% clear margin beyond all decorations. No touching, no labels, no grid lines.
IMPORTANT: each ring has a VERY LARGE fully transparent EMPTY round cutout in its center, hole diameter about 70% of its cell width. Perfectly circular smooth inner contour; no ornament intrudes across it. Each continuous opaque rim is about 6% of cell width. The completely empty areas, inside all four rings AND outside, must be genuine alpha zero. Transparent PNG. No disks, no portraits, no background, no solid colors or checkerboard in holes, no floating particles or shadows outside the rim.
Art direction: exquisite hand-painted 2D casual Christmas fantasy game inventory icons. Radiant jewel colors, bold dark indigo outline around all edges, strong bevels, crisp clean silhouettes, upper-left white glints, saturated contrast, beautifully rounded cartoon volumes. Readable at 48 pixels. Restrained bold iconic decoration, no tiny clutter.
Top left: frost ring of bright cyan and white faceted glacier ice with a sparkling six-point snowflake attached to the outside of its upper left edge, smaller ice crystals on lower right.
Top right: ruby red crystal ring with narrow polished gold trim; swept sculpted orange flames rising along outer sides, and a brilliant red diamond jewel in a gold setting at six o'clock.
Bottom left: aurora borealis, a luminous violet to mint emerald swirling ribbon ring edged in midnight indigo, with a large gleaming four-point white polar star at upper right, two smaller star gems at lower left.
Bottom right: imperial Christmas ring of warm burnished gold with bold royal blue gems, an elegant small golden three-point crown centered on top, tiny white ermine trim on lower sides.
The four hoops share a precise common circular template, thin enough to leave the center open for a player's face. All decorative accents grow OUTWARD. Keep all silhouettes fully inside their individual quadrants.
```
