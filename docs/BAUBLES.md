# Стеклянные подвески

## Модели для WebGL 2

Исходники Blender лежат в [baubles.blend](../models/baubles.blend) и [toppers.blend](../models/toppers.blend). При экспорте сохраните имена корней `Orb_*` и `Top_*`, единичный масштаб и цвета вершин. Камера смотрит со стороны +Z. У игрушки начало координат находится на верхней кромке проволочной петли, а низ стекла на Y = −1. У верхушки Y = 0 совпадает с краем гильзы, Y = 1 с самой высокой точкой. В медальон общей звезды встроен исходный `public/welovegames.png`.

Браузер запрашивает только выбранную верхушку из `public/tree/top-<ключ>.glb`. При ошибке загрузки или несовпадении имени узла он обращается к полной библиотеке `public/tree/toppers.glb`. После правок в Blender экспортируйте и библиотеку, и изменённые верхушки по отдельности. [Тест экспорта](../tests/tree-fittings.test.mjs) сверяет вершины, индексы, материалы, иерархию и логотип.

У полумесяца сохраните подвес `MoonPendant` в координатах glTF с X = 0,163, Y = 0,910, Z = 0. Звезда качается на подвесе при установке и движении ветвей. [Ограничитель](../src/tree/mounts.js) удерживает её в пределах 0,31 радиана, чтобы она не ударялась о край месяца.

Карта глубины учитывает, как насадка обжимает хвою. Для замера игра ставит её в конечное положение даже во время примерки. Если колечко попало на металл, [поиск опоры](../src/tree/support.js) проверяет соседние веточки с учётом расстояния до других игрушек. Этот сдвиг виден только на экране. Номер ветки и положение, которое сохранил игрок, остаются прежними.

Модели шаров нужны только для развески или примерки. Когда на ёлке от 60 игрушек и диаметр меньше 18 экранных пикселей, игра использует `baubles-small.glb`. При увеличении до 21 пикселя возвращается `baubles.glb` с рельефным узором. Разница между порогами предотвращает частое переключение при росте.

Для крупного плана в мастерской и в карточке загружается `baubles-detail.glb` с более плотной сеткой, округлыми кромками и петельками. Библиотека загружается по первому открытию и остаётся общей для всех форм. При ошибке доступна обычная `baubles.glb`. Все три версии используют одну систему координат росписи. Её проверяет [тест геометрии](../tests/paint-surface-geometry.test.mjs).

У исходной формы `classic` и шара `round` одинаковые стеклянные сферы радиусом 0,41 с центром в точке (0, −0,59, 0). В Blender при правках сверяйте обе пары сеток `Control_*` и `Orb_*`, включая золотую окантовку. В каждом GLB эти формы используют общие координаты и нормали. Материалы и цвета вершин у них разные. [Тест профиля](../tests/glass-profile.test.mjs) проверяет радиус и нормали стекла во всех трёх версиях, а [тест миниатюр](../tests/paint-thumbnail.test.mjs) следит за силуэтом при полном обороте.

На ветке стекло, металл и рисунок поворачиваются одной матрицей вокруг местной оси Y. При повороте одной игрушки обновляются только её экземпляры. В покое крупный план не запрашивает новые кадры, кроме анимированных смайликов. Чтобы проверить жесты и синхронизацию двух игроков, выполните `npm run test:turn`.

На стекле отражается та же площадь, что за ёлкой. Все игрушки на одном холсте [используют общую копию фона](../src/tree/reflections.js) размером 256 × 160 или 128 × 160 в узком окне. При повороте устройства или смене темы старое отражение остаётся до готовности нового. Если браузер не смог подготовить картинку, на игрушках сохраняются обычные блики.

Текстура смайлика повторяет изгиб стекла. Одинаковые рисунки на одной форме игра выводит за один вызов отрисовки. Для алого и синего шара используются снежинка и звезда без второй петельки. Файл `public/tree/star.webp` содержит звезду, выделенную по прозрачности из `public/art/moon.webp`. Анимированные смайлики воспроизводит браузер поверх объёмной формы. Этот же способ работает для картинок, которым сервер запретил загрузку в WebGL.

## Форма, цвет и синхронизация

У каждой игрушки есть форма `shape` и цвет стекла `finish`. В [палитре](../shared/baubles.mjs) восемь цветов и вариант `original`, который возвращает материал модели. Если у смайлика Twitch нет обоих полей, игра подбирает сочетание по ключу смайлика. У одинаковых смайликов в магазине, рюкзаке и гостях совпадает исходный вид. Явный выбор `classic` сохраняется даже без цвета. Старые игрушки с выбранной формой и авторские рисунки сохраняют своё оформление.

Примерка меняет только карточку. При сохранении игра отправляет одно действие `style` с идентификатором игрушки и изменёнными параметрами. На личной ёлке сервер обновляет ревизию, гости получают свежий список игрушек. На общей ёлке у копии свой идентификатор и оформление на момент отправки. В пакетах общей ёлки `rowFinishes` содержит только номера строк с выбранными цветами. Исходный цвет не занимает дополнительного места.

[Материал стекла](../src/tree/glassFinish.js) сохраняет светотень модели, блики, металл и печать. У окрашенной классической сферы серебристый край, у обычного шара золотой. Одинаковые формы разных цветов остаются в одном пакете отрисовки. У полностью непрозрачной росписи стекло скрыто под рисунком.

После `npm run build` запустите `node scripts/ornament-style.mjs` для проверки карточки в двух сессиях, сохранения и копий. Сценарий `node scripts/tree-crowd.mjs` проверяет 150 разноцветных игрушек на общей ёлке, включая рендер в отдельном потоке и восстановление после потери WebGL.

## Рюкзак, выбор формы и запасная графика

Шесть оригинальных подвесок созданы одним запросом в Image Gen с прозрачным фоном. Исходный лист 1536 × 1024, две строки по три ячейки 512 × 512. SHA-256 исходного PNG — `6142ef51757a424513be2e21ca921a9276898cc3c92dcec744b476046162cbf3`.

В папке `public/art/baubles/` лежат точные вырезки ячеек в WebP 224 × 224 с прозрачностью. При экспорте использованы ближайший сосед, качество 96 и качество альфа-канала 100. Ручной дорисовки не было. Сверху идут `round`, `drop`, `facet`, снизу — `star`, `heart`, `violet`. Смайлик остаётся отдельным слоем, анимированный вариант продолжает воспроизводиться. У исходного оформления `classic` остаётся собственная игрушка или смайлик с подвесом.

## Запрос к Image Gen

```text
One game-ready, transparent sprite atlas for a cozy winter tree decorating game. Wide landscape 3:2, EXACT REGULAR GRID of 3 columns by 2 rows, SIX equally scaled isolated front-facing sprites, one centred in each equal square cell, generous clear padding around every sprite including hanger. No dividers, no type or numbers. This coherent atlas will be sliced into its six cells by the game. A collection of hanging collectible glass Christmas baubles, fairy tale casual game art, very readable and bold at tiny scale, hand painted polished enamel, bright juicy jewel colours, dimensional refractive highlights, dark rim and a fine bright gold filigree trim around the outside edge, white curved specular glints on the upper left and warm reflected bounce light along the bottom edge. Each has the same short detailed gold fluted metal cap and one real thin oval upright golden wire hanging loop at 12 o'clock, facing us. Absolutely NO strings or bows, no dangling bits or drop shadows. Keep a wide open EMPTY softly shaded slightly lighter coloured area across the central face on every ornament as a place for a character sticker later. No opaque white circles, no symbols, no motif, no character, no sticker in the middle.
TOP row from left to right: 1 rich cranberry red spherical bauble, 2 wide azure ice-blue glass pear drop tapering to a bottom point, 3 emerald turquoise cut gemstone ornament with chunky beveled octagonal edges. BOTTOM row: 4 bright honey yellow five pointed star bauble with rounded inflated points and wide central face, 5 raspberry pink plump heart glass bauble, 6 purple violet glass spherical bauble. One whole ornament in every cell, never two. Exact centres of sprites in the grid, all at the same scale. Clear wide gaps. Everything OUTSIDE THE ORNAMENT silhouettes is fully TRANSPARENT.
```
