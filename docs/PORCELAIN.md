# Фигурки под ёлкой

На общей поляне живут пять фигурок. У своей ёлки можно поставить любую из шести, включая барашка с часами, или оставить поляну пустой. В рюкзаке нажмите на барашка в заголовке. Нажатие на фигурку под ёлкой открывает ту же витрину. Кнопка в ней меняет только вашу поляну. Повторное нажатие убирает фигурку. Оба действия бесплатны.

## Как расставить фигурки

На своей поляне удерживайте фигурку примерно треть секунды и тяните по снегу. Если под пальцем подарок, граммофон или соседняя фигурка, игра подберёт ближайшее свободное место. Когда отпустите, появится ползунок поворота от 0° до 359°. Колесо над панелью меняет угол на 5°, с Shift на 1°. Круговая стрелка возвращает автоматическое место и исходный ракурс. Крестик закрывает панель.

С клавиатуры выберите фигурку клавишей Tab. Стрелки передвигают её, а с Shift поворачивают на 10°. F2 открывает панель. Нажмите Tab, чтобы перейти к ползунку. Там стрелки поворачивают на 1°, Page Up и Page Down на 15°. Escape отменяет незаконченный жест. Законченные движения сохраняются сразу. Если убрать фигурку через рюкзак, при следующей установке она получит автоматическое место.

На общей ёлке и в гостях фигурки можно рассматривать. Их расстановка защищена от изменений.

## Витрина

Стрелки по бокам и горизонтальный свайп меняют ракурс. На клавиатуре подойдут ← и →. Когда фокус на миниатюре, стрелки переключают фигурки. Escape возвращает в рюкзак либо на поляну. Без WebGL выбор работает по готовым картинкам.

## Как собиралась коллекция

[Эскиз](../models/porcelain-sketch.webp) задаёт пропорции, цвет и материалы. За основу взяты два референса игрока с керамическими зверятами и барашком, а также кадр поляны. В Blender у всех шести фигурок одна молочная глазурь, золотой кант и небольшая подставка. Кисти вылеплены по фотографиям фарфоровых фигурок. У Juice пальцы огибают мандарин, у Tabula руки держат палочку на разной высоте, у WELOVEGAMES большой палец поднят над согнутыми пальцами. У каждой кисти одна непрерывная поверхность от запястья до кончиков пальцев. Ориентиры для лепки — [упрощённые формы кисти у Proko](https://www.proko.com/course-lesson/simplifying-hand-sculptures) и [урок AMACO о керамических фигурах](https://amaco.com/resources/tutorials/making-the-figure-in-clay).

Для узнаваемости использованы открытые материалы. Там, где не было вида со спины и полного профиля, детали одежды и причёски дорисованы по эскизу. Фотографий в моделях и текстурах нет.

- [WELOVEGAMES](https://images.cybersport.ru/images/og/plain/79/79b7ff2c-11d4-45e4-aecd-b84b29b3d888.jpg) и [другой ракурс](https://img.championat.com/s/1350x900/news/big/c/y/strimer-welovegames-nazval-svoi-lyubimye-igry-on-cenit-klassiku_1637930814102028124.jpg) — кепка козырьком назад, гарнитура с микрофоном, усы и короткая бородка.
- [Tabula](https://t.me/tabula_russia/3978?single) и [кадр эфира](https://www.twitch.tv/tabula/clip/SparklingDrabPuppyHassaanChop-JfD_aCPyP5UZ8bW6) — длинные волнистые волосы, красные наушники, винный свитер и звезда.
- [BIGRUSSIANMUM](https://t.me/brm_game/5320) и [портрет](https://static-cdn.jtvnw.net/twitch-clips-thumbnails-prod/EnthusiasticSuperOcelotDogFace-HYhK5poutE-WyE0u/ba63f7c8-18e2-4bfc-ad89-238f30871c9f/preview.jpg) — каре, родинка, красное пальто с белым воротником.
- [Дмитрий Бэйл](https://legendarymode.ru/participants/dmitry_bale/) — бумажный пакет со складками, тёмные очки и синяя спортивная форма.
- [Juice](https://t.me/Juice_live/4784) — медная борода и зелёный свитер. [Мандарин](https://t.me/Juice_live/4804) стал частью композиции.

## Модели и проверка

1. Откройте [porcelain.blend](../models/porcelain.blend) в Blender. Сохраните имена шести родительских объектов `doll_…`, слой цвета вершин `Glaze` и начало координат у основания. Выгрузите сцену в [porcelain.glb](../public/parade/porcelain.glb) с материалами, активным цветом вершин и осью Y вверх. Анимаций у этих скульптур нет.
2. Выполните `node scripts/figurine-prints.mjs` на машине с аппаратным ускорением. Скрипт снимает модели камерой игровой витрины, обрезает прозрачные края и сохраняет шесть WebP высотой 288 пикселей. При замене уже опубликованной модели обновите номер `figureRevision` в [figureAssets.js](../src/tree/figureAssets.js) для модели и всех миниатюр.
3. Проверьте руки командой `node scripts/figurine-hands.mjs`. Скрипт проверяет все десять кистей, рукава и открытые предплечья Бэйла на разрывы, поперечные самопересечения и перепады нормалей соседних граней больше 60°. Для каждой руки Juice и Tabula он также проверяет две зоны касания мандарина или палочки. Положение кистей и цвет глазури заданы в скрипте в соответствии с текущими моделями.
4. Рассмотрите кисти спереди и с обеих сторон в витрине. Проследите линию от запястья к основанию большого пальца. Проверьте, как подушечка прижимает предмет, как согнуты остальные пальцы и не скрывает ли их одежда. Так можно поймать неестественную позу, даже если у сетки нет дефектов.
5. Запустите `npm run test:figurines`. Сборка упакует GLB с Meshopt. Тест повторит проверку рук на упакованной модели и сверит версию, которую действительно загрузил браузер. Браузерная проверка проходит выбор, перетаскивание, пересечения с подарками, поворот через 0°, сброс, снятие, возврат из витрины, перезагрузку, визиты, зимние сценки с зумом и рост с нуля до пяти подарков. Для групповых сценок дополнительно есть `node scripts/winter-company.mjs --growth` и `node scripts/winter-company.mjs --mutation`. Для тестов хранилища и маршрутов выполните `npm test`.

При исходном угле 0° поляне достаточно WebP. Витрина и повёрнутые фигурки используют один GLB. Для всех ракурсов на снегу работает одна камера WebGL, в памяти хранятся до 12 недавних кадров. После трёх секунд простоя игра освобождает рендерер. При потере WebGL остаётся исходное изображение.

Перетаскивание и поворот идут локально. После жеста клиент отправляет одно действие `figurePose` с координатами подставки в долях ширины и высоты поляны и углом в градусах. При смене размера окна, зуме и росте ёлки игра обходит препятствия на экране, сохраняя исходные координаты. При подключении список из шести фигурок помещается в одну битовую маску. Сохраняйте порядок идентификаторов в [общем списке](../shared/figurines.mjs).

Игра рассчитывает места от ствола к краям. Пока камера приближена, для расстановки используется высота на момент приближения. Зимняя сценка заранее оставляет проход с учётом будущего роста, подарков и расположения фигурок. В очень низком горизонтальном окне передняя фигурка рядом с граммофоном может ненадолго заслонить ноги прохожего.

## Запрос для эскиза в Image Gen

```text
Create a single beautifully legible CHARACTER SCULPTING REFERENCE SHEET, a horizontal 3 by 2 grid. Six DIFFERENT small static collectible ceramic Christmas figurines for a whimsical snowy Twitch village game. Style only from reference 1: smooth milky glazed ceramic, chunky rounded bodies with little limbs and tiny feet, shining painted eyes, lovely soft cheek blush, restrained gilt accents. The ornate lamb from reference 2 is the inspiration ONLY for the sixth subject. The snowy game screenshot sets colour and shape language ONLY. A designer's clean hand-drawn gouache and pencil model sheet on warm off-white drawing paper. For EACH of the six cells show ONE large full-height front view and a much smaller same-sculpt profile or rear three-quarter study at its side. Charmingly stylized, heads almost as tall as the whole body below, warm ivory porcelain hands and faces, lively painted brows and gently smiling mouths, chubby doll proportions, simple joined arm shapes, snow white boots, minimal round snowy porcelain foot with a gold painted line. Jewel-bright touches on white, smooth celadon glints. No photoreal people, no dramatic lighting or lettering, no background scene, no panels or type. All figures fully in frame.
1) Juice. Round-faced man, receding crew cut pale russet, thick copper drooping moustache and short ginger jaw beard, sage green pullover, holds a shiny orange mandarin with a green leaf in two hands.
2) Tabula. Girl with very long dark chestnut wavy hair, small red streamer headphones, merry playful wink, wine red sweater with white snowflake motif, holds a tiny gold star wand.
3) WELOVEGAMES. Cream hoodie with red heart and drawstrings, dark brown eyes, very short dark chin beard, narrow moustache and clean cheeks, a backwards black baseball cap with the U cutout and dotted strap on forehead, gaming headphones with cheek microphone, friendly raised thumb.
4) BigRussianMum. Dark espresso sleek centre-parted bob to jaw, smiling girl with expressive arched brows and eyeliner, tiny beauty spot at the mouth, in an elegant brilliant scarlet long flared coat with fluffy lapels, black dress and black boots.
5) Dmitry Bale. Male athlete, his entire head is hidden inside a little angular folded tan paper bag with a crisp ridge and black wayfarer sunglasses on the bag, no face visible, blue jersey, arms at hips.
6) The small white lamb of reference 2 with golden ram horns, layered ruffled wool, ruby collar, gold embellishments, mini Christmas tree and gold pocket watch, sweet and simplified into the same series.
```
