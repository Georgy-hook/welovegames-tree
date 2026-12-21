# Зимние баннеры профиля

Для версии 0.4 встроенный OpenAI ImageGen создал одну оригинальную квадратную иллюстрацию из четырёх панорам. Ориентиром при составлении запроса была ночная сцена игры `public/art/night.webp`. Внешние изображения и готовые элементы в запрос не передавались. В игре баннеры загружаются с собственного сервера.

| Файл в public/art/profile | Сюжет | Верх вырезки в пикселях | Размер в байтах |
| --- | --- | ---: | ---: |
| b1.webp | Маяк в ледяной бухте | 0 | 67 088 |
| b2.webp | Праздничная площадь | 316 | 76 872 |
| b3.webp | Северное сияние | 630 | 79 256 |
| b4.webp | Алый дракон | 942 | 66 294 |

Локальный исходник `work/banners/atlas.png` имеет размер 1254 × 1254 и SHA-256 `ea4781f584db19060dffd57ac3e80572607f233d32f2c383db18b8b042b9b156`. Вырезки начинаются на 11 пикселей правее левого края. Каждая область 1232 × 308 уменьшена до 960 × 240 и упакована через sharp в WebP с quality 90 и effort 6. Зазоры между областями исключают попадание края соседней сцены в баннер.

## Размещение и контраст

Для контейнеров с другими пропорциями рекомендуем `object-position: 80% 35%`, чтобы сохранить акцент справа. Проверка миниатюр 320 × 80 показала, что яркие блики попадают в область ника. В центральной зоне от (80, 25) размером 130 × 30 минимальный расчётный контраст белого текста при чёрной подложке непрозрачностью 55% составил 4,84 к 1. Это оценка для указанной подложки и миниатюр, без учёта стилей интерфейса.

## Запрос к ImageGen

```text
Create one square high quality original game art atlas. EXACT GEOMETRY: four equal-height horizontal ultra-wide rectangular winter landscape paintings stacked vertically edge-to-edge. Each strip spans 100% of the width and exactly 25% height, aspect ratio 4:1. Hard cuts at 25%, 50%, 75%. Full bleed, no margins, no gutters, no border lines, no captions. Four distinct uninterrupted panoramas.
Style: lavish hand-painted casual Christmas game, sparkling tiny stars, playful saturated color, rich blue soft pillowy snow, rounded dimensional shapes, cinematic light and depth, exquisitely polished storybook fantasy. For each landscape compose a strong readable visual landmark around x=80%, centered vertically inside its strip with breathing space. Keep the middle and left softly shaded blue or indigo, subdued detail behind future white text, still fully painted scenery. No visible UI.
Top quarter: sapphire frozen ocean cove, drift ice glinting turquoise under stars, distant snowy cliff silhouettes. On the right a striking red and white striped coastal lighthouse with glowing amber lantern and a little warm cottage on a snowy rock.
Second quarter: cozy Christmas night over the plum-blue snow covered rooftops of an alpine town, tiny golden window lights receding into haze, a richly decorated illuminated fir beside a tall festive clock tower with warm orange light on the right, gentle chimney smoke.
Third quarter: emerald aurora ribbons in a deep teal night over dark snowy pine forest mirrored in a glassy lake; a cluster of sharply sculpted snowy mountain peaks with mint moonlit edges at right and a small crescent.
Bottom quarter: violet and magenta winter night over snowy crags, a magnificent scarlet winged eastern fantasy dragon flying freely above the peaks on the right, small enough to fit comfortably in its own strip, gracefully curved silhouette, luminous copper edges, ember trail, no closeup.
All four rows are original winter scenes. No people, portraits, faces looking at camera, text, logos, frames, or watermarks.
```
