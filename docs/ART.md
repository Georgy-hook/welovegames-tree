# Иллюстрации и обучение

[«Гирлянда» и «Лови подарки»](ARCADE-ART.md) используют пять новых иллюстраций. Для обновления третьего урока на обоих языках выполните `npm run build`, затем `node scripts/guide.mjs --games`. Пересоберите проект, чтобы новые GIF попали в `dist`.

Площади и иконки созданы встроенным Image Gen для этой игры. Файлы лежат в `public/art/`. Для упаковки использованы точная нарезка листов по ячейкам и преобразование PNG в WebP с сохранением прозрачности. Дерево игрока и общая ёлка собираются во время игры по [модели ветвления](TREE.md). Готовые растровые ёлки на игровой сцене не используются.

Для главного экрана в `public/hud/` лежат компактные копии значков и фонов. Для вертикальных экранов с отношением сторон до 2/3 используется центральная часть площади на всю высоту. Если изменились оригиналы, выполните `npm run hud`, затем пересоберите игру. Параметры экспорта находятся в `scripts/hud-assets.mjs`.

| Файлы | Исходник |
| --- | --- |
| night.webp, day.webp | Зимняя площадь ночью и днём |
| avatar, coin, food, gift, game1–3, syringe, toy1–8 | Первый лист 4×4 |
| cup, games, bag, shop, fir-icon, chat, toys, box, snowman | Второй лист 3×3 |
| ../guide/1–4.gif, ../guide/en-1–4.gif | Записи действий в игре на двух языках |

## Огни поляны

Встроенный Image Gen создал [три фонаря в двух состояниях](../public/clearing/). Для каждого взяли ячейку с прозрачного листа 1536 × 1024, выровняли поля и экспортировали в WebP 224 × 224. Готовые изображения используются на снегу, в альбоме и в примерочной. Визуальные материалы VK в файлы игры не переносились.

<details>
<summary>Запрос Image Gen</summary>

```text
Create a production game asset sheet on TRUE transparent alpha. A precise 3 column × 2 row grid of six individually isolated cutouts for an original 2.5D cozy Russian winter village browser game. Landscape 1536 by 1024, cells 512 by 512, objects centered within their own cells, absolutely no borders, no labels, no lettering. Each object occupies ~76 percent of its cell height. Keep a completely transparent gutter on all sides of every icon; nothing touching any cell edge. No scene/background.
THREE magical collectible miniature WINTER LANTERNS placed on small low snow-dusted footings, all facing us in a gentle three-quarter game view. Correct believable three dimensional material, small caps of fresh cool blue snow. Polished hand-painted volumetric storybook game props, bold silhouette and readable ornament at 60px, gorgeous enamel, warm gold brass, glossy jewel glass, cool indigo edge shadows, strong design. Clear contact and subtle blue-purple ambient occlusion below the base, no patch of scenery, no large halos. Their silhouettes should be VISIBLY different from each other.
TOP ROW = ALL THREE ARE UNLIT, sleepy in soft moonlight. From left to right: (1) a squat, round red enameled vintage lantern with a cute bright red winter berry sprig on gold handle, ruby glass, (2) an ice blue hexagonal crystal lantern with beautiful faceted icy roof, a gold and silver Snowflake relief on its glass (3) a Scandinavian peaked purple lantern with cutout star patterns and little gold crescent moon finial above a curving aurora of green and violet glass.
BOTTOM ROW = EXACT SAME THREE objects from the top row, same position within cell, identical scale, feet, same angle and shape, but magically turned ON from inside. Left lantern has a vivid luminous coral red and warm yellow core, middle has radiant electric glacier cyan and frosty white core, right has a dazzling lit aurora core teal, lavender and hot pink with radiant gold star points. Light inside the glass illuminates the frame. Only six props in the file. No extra icons, no human or animal, no trees or landscape. Preserve transparent background outside cutouts. No writing.
```

</details>

## Подсказки Ути

Встроенный Image Gen создал новый лист для WELOVEYOLKI на прозрачном фоне. Образец персонажа взят из нашей мини-игры [«Лови подарки»](../public/arcade/present-duck.webp). В [public/guide](../public/guide/) хранятся только шесть вырезанных деталей в WebP с альфа-каналом. Исходный лист 1536 × 1024 в сборку не входит. Текст, нажатия, направление стрелки и расположение подсказки задаёт интерфейс. Загрузка GIF начинается при открытии «Как играть».

| Деталь | Файл | Границы вырезки по X и Y с исключённым правым и нижним краем |
| --- | --- | --- |
| Медальон и значок профиля | [duck.webp](../public/guide/duck.webp) | 40–449, 5–429 |
| Реплика | [speech.webp](../public/guide/speech.webp) | 449–1496, 14–396 |
| Действие | [honey.webp](../public/guide/honey.webp) | 12–759, 452–705 |
| Пропуск, повтор и подсказка | [blue.webp](../public/guide/blue.webp) | 769–1519, 452–705 |
| Завершение и переход к награде | [lime.webp](../public/guide/lime.webp) | 26–788, 761–1003 |
| Указатель | [pointer.webp](../public/guide/pointer.webp) | 948–1371, 740–1013 |

<details>
<summary>Запрос для Image Gen</summary>

```text
Make ONE production-ready transparent PNG texture atlas for a cozy premium holiday casual game tutorial UI. This is a new ORIGINAL UI sprite sheet, using the single attached tiny picture only as the mascot identity reference. Keep the character unmistakable: laughing, joyful bright golden yellow rubber duck with eyes squeezed into happy arcs, glossy orange wide open beak with tongue, outstretched little wings, peeking out of red gift with gold bow. Style: detailed hand painted polished dimensional game art, clear bold silhouettes at thumbnail size, magical snow village at Christmas, pure bright jewel colors, enamel and warm polished gold edge lighting, crisp antialiased edge highlights, consistent light from upper left.
Canvas LANDSCAPE 1536 by 1024, fully transparent empty space and transparent gutters. Exactly SIX SEPARATE NON-TOUCHING GUI cutouts laid out on strictly THREE ROWS following these rules. No other objects. ABSOLUTELY NO lettering, logos, numerals, icons inside the buttons, or words anywhere. Every cutout needs visible generous transparent margin on every side, NO elements crossing between cells. No scenery, no glow spill, no shadows on background, no checkerboard, no gridlines or dividers.
TOP ROW occupies y 0–425. LEFT 29%: ONE perfectly round circular gold-rimmed portrait medallion centered at x220 y211 size 372x372, with teal winter blue sky interior, very close portrait of this EXACT happy duck and red present INSIDE, face fills almost entire circle, thin golden rim sprinkled with a tiny snow cap and holly garnish, very readable. RIGHT 70%: ONE wide rounded speech balloon centered x975 y212, from x470 to x1490, height around 330px, warm ivory snow white completely opaque blank writing surface with a small triangle tongue pointing LEFT at the duck, delicate dimensional thin warm gold and icy blue beveled outline, a tiny cap of snow on top right with two little holly leaves and berries only at top right. 90% of the inside must be TOTALLY EMPTY pale ivory for dark game lettering added later. Separately cut out.
MIDDLE ROW y 455–730: TWO separate matching empty polished dimensional buttons horizontally with lots of room between, each 630px wide and 210px high. Perfectly front facing, rounded oblong puffy pillow shape with smooth bevelled gold rim and very thin dark brown outer keyline, restrained white reflection along top, clean broad BLANK label area. First at x380 y593 has a luminous honey yellow to orange enamel face, a tiny white snow cap on the top left corner only. Second at x1152 y593 has a deep sapphire ocean blue glossy enamel face for white lettering, a tiny white snow cap top left. No words, no symbols, no icons, no emblems, no bow.
BOTTOM ROW y 766–1024: exactly TWO separate objects. Left x385 y891 a THIRD MATCHING wide blank game button (same 630x210 shape) with a bright leaf green enamel face with a thin gold bevel. Right x1150 y891 only one BIG chunky thick glossy golden yellow 3D arrow pointing RIGHT (approx 315 wide, 204 high), vivid yellow center, orange bevel, tiny white enamel highlight, crisp orange-brown outline, no circle, no badge, no button behind arrow.
The purpose is one tightly organized usable game UI texture sheet. Keep strict alignment, all SIX pieces clearly distinct on transparent alpha, NO TYPE.
```

</details>

### Радость Ути

Встроенный Image Gen, режим редактирования по [портрету Ути](../public/guide/duck.webp). Когда игрок повесил игрушку, Утя вскидывает крылышки. [Медальон с прозрачным фоном](../public/guide/cheer.webp) сохранён в WebP 364 × 364. Браузер подгружает его при выборе ветки.

<details>
<summary>Запрос для Image Gen</summary>

```text
Create a SINGLE matching game UI reaction medallion icon, a joyful alternate pose of the very same original rubber duck mascot from the supplied image. Transparent alpha PNG, one cutout on a fully transparent background. Square. Preserve this identity exactly: same baby round bright yellow duck, tiny orange wide beak with happy pink tongue, same saturated soft 3D airbrushed illustrated finish, same scale, colors and full circular thin golden frame, same sprig of holly and snow on top left, same snowy blue night village interior, same red gift box with the big gold bow at the bottom. Keep the circular medal front view, centered at same scale with minimal safe margin all around. CHANGE THE EXPRESSION AND POSE to a delighted triumphant cheer when the player hangs an ornament. Duck looking right with a joyful little head tilt. Both stubby wings raised up high in an open V as if popping up from the red box, one just overlapping the rim. Wide open delighted eyes, very dark brown almost black ovals with large white sparkle highlights and twinkling golden star catchlights, rosy cheek blush, big happy laughing open bill. A few tiny luminous golden sparkles around its face inside the circle. Cute, clear gesture, readable at 64px. No writing, no text, no humans, no other characters, no additional limbs or accessories. Do not cut off the holly, the rim or the wings. No backdrop, no checkerboard and no shadow outside the frame.
```

</details>

## Оформление версии 0.2

Логотип взят из [профиля канала](BRAND.md). Смайлики загружаются [с Twitch](TWITCH.md). Все новые фоновые изображения, рамки и значки ниже созданы отдельно в Image Gen. Листы нарезаны по прозрачным промежуткам, пустые поля обрезаны по альфа-каналу. Заголовки и надписи на кнопках остаются текстом. Рамка panel растягивается по девяти областям с сохранением углов. Змейка составлена из головы, отдельных звеньев и хвоста. Её перемещение рассчитывается в [игровом цикле](GAMES.md).

- **soc2** — `medal1`, `medal2`, `medal3`, `love`, `lab`, `trade`, `ruler`, `sprout`, `mail`, `steal`, `find`, `friend`, `leaf`, `bolt`, `profile`, `link`.
- **stars2** — `top-gold`, `top-ice`, `top-ruby`, `top-moon`, `top-aurora`, `top-crown`.
- **nav2** — `my-tree`, `forest`, `book`, `shield`, `moon`, `sun`, `home`, `play`, `bag-star`, `face`, `close`, `menu`, `bell`, `gear`, `snow`, `heart-toy`.
- **frames2** — `cloud`, `bubble`, `green`, `blue`, `wood`, `ribbon`.
- **snake2** — `snake-head`, `snake-segment`, `snake-tail`, `card`, `target`, `snowball`, `game4`, `joystick`, `chest`.
- **Фоны** — `ice` и `lab-scene`. Для оправы смайликов служит `hanger`, для окон — `panel`.

## Домик с часами

Рамку для местного времени и даты сделал встроенный Image Gen. Оригинал лежит в `public/art/chalet.webp`, копия для игры в `public/hud/chalet.webp`. Время, день недели и дату выводит `LocalTime`. На узких экранах дату и время можно посмотреть в меню.

<details>
<summary>Запрос для Image Gen</summary>

```text
One gorgeous production-ready transparent cutout sprite, an empty winter village time and date display plaque for the lower left of a polished Christmas browser game. A very wide horizontal silhouette, overall width about 2.85 times its total height, fully visible in a wide landscape canvas, near frontal view. Entire sprite centered surrounded only by transparent alpha.
On the LEFT end only, occupying the first 30 percent of its width, a miniature warmly glowing timber chalet tucked into a little snowdrift with its steep A-frame snow-covered roof rising slightly above the sign. Honey gold window light, cranberry red roof detail, short chimney, one small dark emerald snow-dusted fir poking up beside the cottage on its far left. Enchanting, sculpted toy-like shapes, crisp silhouette, a few bold warm details legible at thumbnail size.
The cottage is attached to the LEFT edge of a wide, straight, deep midnight navy enamel nameplate, with a slim old gold beveled rim, gently rounded corners, and small pillows of dimensional white snow sitting along its upper OUTSIDE edge. Navy enamel, dark blue edges, a hint of reflected cool light. The right 68 percent of the silhouette must be a single absolutely BLANK, deep, calm navy face with generous uniform height all the way to its right edge, empty for two lines of live HTML type to be added later. No decorations in that area. Keep the snow on the edges. No perspective skew. No separate objects. The plaque is low and broad, rests on snow; no poles, feet or posts.
Style is luxurious hand-painted 2.5D casual game HUD art, soft volume with crisp highlights and strong silhouettes, exquisite clean edge antialiasing and cobalt shadows, beautiful at 230 x 82 pixels. No hard black cartoon outlines. No writing or characters, no digits, no icons on the blue, no markings, no clock face, no moon, no stars, no sun, no sky, no clouds, no smoke, no surrounding scene, no lettering, no background, no cast shadow outside silhouette, no extra samples or sheets.
```

</details>

## Снежная лотерея

Встроенный Image Gen создал лист значков, панораму прилавка, билет с тремя окошками и серебристую снежинку. Из прозрачного листа 2×2 вырезаны мешочек с монетами, значок билета, шар для розыгрыша и лисёнок. Подписи, шансы и таймеры выводятся в игре на выбранном языке.

| Файл в проекте | Где используется |
| --- | --- |
| `public/art/draw/pouch.webp` | Получение монет, главный приз |
| `public/art/draw/ticket.webp` | Кнопка лотереи, открытие билета |
| `public/art/draw/card.webp` | Лицевая сторона билета |
| `public/art/draw/foil.webp` | Стираемое покрытие каждого окошка |
| `public/art/coin.webp` | Курсор на билете и значок выигрыша |
| `public/art/draw/globe.webp` | Один из разных значков на пустом билете при полном рюкзаке |
| `public/art/draw/fox.webp` | Билет без приза |
| `public/art/draw/stall.webp` | Фон прилавка |

### Билет и снежинка

Ориентиром для обоих рисунков послужил игровой значок `ticket.webp`. У билета и снежинки сохранён прозрачный фон. На каждом окошке лежит отдельная копия покрытия. При движении монеты `src/scratchSurface.js` стирает альфа-канал только вдоль штриха. Когда игрок стёр 54% покрытия, остаток исчезает. При повороте экрана меняется размер билета, а стёртые участки остаются на месте.

Запросы к Image Gen для `card.webp` и `foil.webp`

```text
Use the provided small holiday ticket icon as art direction, design a NEW usable FRONT face of a horizontal, very wide Christmas scratch-off lottery ticket for a charming polished winter game. In a wide landscape output the complete ticket silhouette itself is about 3.40 times wider than tall, including a little space around it on transparent background. ONE perfectly level, straight, orthographic front view, centered both vertically and horizontally. NO tilt, NO perspective. Like the reference, saturated velvet scarlet-red ticket stock, a continuous slim sculpted bright golden border with a gleaming edge, subtle highlights at the top, and a short semi-circular cutout in EACH end, crisp dark outline. A small dash of piled white snow on the two outside upper corners only. The ONLY features inside the red ticket are THREE very large equally spaced, identical, perfectly round inset midnight blue BLANK wells with beveled polished gold rings, centered in one straight horizontal line. All 3 circles are the SAME SIZE. Their diameter including the rim should be 79% of ticket height. Centers at approximately 21.5%, 50%, 78.5% of the ticket width, half height. Each inner blue circle is empty and clean, softly lit navy, no illustration in it. The game places the interactive scratch seals inside these circles later. Keep the wells clearly separated. Subtle tiny gold diamond accents in gaps on the red paper. Same confident illustrative shading and soft highlights as the icon. Clean colorful rounded edges, legible at game scale. Preserve generous width so the whole ticket is about 3.4:1. No folded corner, NO symbols in wells, no numbers, no text, no writing of any sort, NO logo or watermark, no animals, no characters, no scene or outside background, no cast shadow. Transparent background.
```

```text
Use the ticket's chunky white six-armed snowflake as a visual reference only. Create the following different asset for the holiday game's scratch lottery interface: one circular SILVER scratch-off foil sticker, perfect unbroken circle facing straight forward, perfectly centered in a square transparent canvas. A large, bold, six-armed rounded intricate but very legible slightly raised brilliant white frosty snowflake embossed on a very lightly brushed metallic pale icy silver-blue foil disc, like a scratch lottery panel. One darker blue-silver undercut shadow on the snowflake for contrast. Make the snowflake about 70% of the disc's diameter. Restrained soft diagonal reflection bands sweeping across silver foil. Gentle blue-violet and aqua reflections, a few tiny star glints, saturated cyan at the lower right, thin slim silver bevel glint tracing the exterior. The silver foil is bright and COMPLETELY OPAQUE, well defined all around, to be scratched off by the player. Bright playful hand-painted casual Christmas game UI matching the reference. Graphic shading, not photoreal. Single isolated clean circular scratch field taking up 93% of the square, with FULL transparency outside, no cast shadow. No ticket, no words, no numbers, no gold, no red, no table, no other art or objects; only this ONE round shiny silver field with the raised snowflake.
```

### Лист значков

```text
Use case: stylized-concept. A single square 2-by-2 transparent game UI sprite atlas. Create FOUR polished collectible Christmas objects for an original cozy multiplayer Christmas tree mobile game, on a genuinely transparent alpha background. Each illustration completely inside its own quadrant, centered at (25%,25%), (75%,25%), (25%,75%), (75%,75%) respectively. Leave wide clear margins on every side of each separate sprite including a fully empty center cross gutter. No surrounding boxes, zero separators, no lettering or numbers, no buttons, no unrelated extra objects.
Style for all four: premium hand-painted 3D casual game icons, strong whimsical chunky silhouettes, charming dimensional sculpted cartoon volumes, crisp dark indigo outer line with lighter rim highlights, rich gradients painted by hand, jewel-like glossy enamel and polished luminous thick edged gold, strong warm top-left key, shadows within the object. High color saturation, graphic clean shapes that read at tiny size. No scene/background or cast shadows.
TOP LEFT: one overflowing emerald-green velvet drawstring coin pouch tied with a small crimson bow and sprig of holly, a few very large thick shiny golden coins spilling out at its foot. Each coin face is stamped with ONE big raised yellow five pointed star. One coin tilted towards us in front. Readable gold dominant at small size.
TOP RIGHT: one bold tilted horizontal warm red raffle ticket with a deep inset notch on either short end, ornate thick bright gold border and a very large white six-armed enamel snowflake in the center. A narrow stub indicated with a vertical perforation. Curved perspective, slight dynamic angle, two tiny flakes of resting snow. No text.
BOTTOM LEFT: a delightful ornate magical raffle snow globe machine, clear round glass bubble with luminous blue swirls of magic and a few bright scarlet and gold paper raffle tickets with white snowflake symbol tumbling inside, on a squat rounded carved polished midnight blue enamel pedestal trimmed in gold, small gold turning crank with red knob on right, tiny layer of snow on top with a sprig of holly and red berries. Keep it a single object, near symmetrical front view. No numerals.
BOTTOM RIGHT: a lovable original orange baby woodland fox with a cream fluffy tail and blue knit scarf, curled up sitting, eyes gently closed with a peaceful smile holding a small red raffle ticket with white snowflake close to chest in both paws. A simple sweet consolation mascot. No human.
The objects have clean cutout silhouettes across transparent background, absolutely NO outer glow, NO confetti outside, no text, no floor, no borders. Make all four fit completely, leave 7% of each quadrant in transparent padding.
```

### Прилавок

```text
Use case: stylized-concept. A wide 2.5:1 horizontal, cinematic, fully painted environment backdrop for a cozy premium Christmas casual game dialog. NOT a user interface, no lettering. Looking out from an outdoor timber raffle stall over a beautiful snowy nocturnal alpine pine forest and a few small warmly glowing cottages, distant dark cobalt mountains, a very soft turquoise aurora on the LEFT horizon. We are behind a low rustic wooden counter seen nearly straight-on. Narrow richly painted wood countertop along bottom 15% only, its edges lined in puffy white fresh snow, center flat and empty where the game will place a prize. Framing along the TOP edge only, short lush Christmas fir boughs, dust of snow, a delicate drooping wire string of small warm golden fairy lights and a couple of red gold baubles at upper corners. The inside MIDDLE and RIGHT TWO THIRDS are very dark, uncluttered twilight sapphire/navy blue negative space, dim indistinct treelines and softly falling snow only so UI copy can overlay clearly later. A little warm window light from a cottage and soft forest silhouettes near FAR LEFT EDGE. No focal object in the middle, no characters, no ticket, no signboard, no products on counter. Clean clear foreground to place our own artwork in the game. Rich hand-painted 3D polished cartoon illustration, soft warm highlights on wood and snow, magical depth, rich jewel tones and indigo shadows, cool blue night, high craftsmanship, subtle depth of field, welcoming Nordic Christmas market. Fill the image edge to edge, no border, no UI elements, no logo, no text or numerals anywhere.
```

## Запросы к Image Gen

### night

Use case: illustration-story. A lavishly illustrated full bleed environment background for a cozy beautiful winter village video game, widescreen landscape 16:9. NO UI, no lettering. A broad open gently snow-covered village plaza at blue hour under an enchanting rich cobalt to deep midnight indigo sky with many twinkling points of starlight, a bright crescent moon high right of center, a faint soft mint aurora barely in the distance, soft snowflakes. The entire middle half of the frame is OPEN empty, no tree in center; central focal point is an empty patch of fresh pale periwinkle snow at 80 percent from top where a separate game character will be placed. At the left and right sides beautiful close-by warmly lit snow-laden alpine timber cottages of different sizes, festive red roofs with thick round icing-like caps of snow, glowing windows, tiny chimney smoke, lush decorated wreaths and fairy lights under the eaves. Wooden fences with gold light strands lead the eye inwards from both sides. A traditional warm glowing lamp post left of center by the path. Layered silhouettes of spruce forests, snow capped mountains and tiny lights recede into atmospheric blue distance. Fir boughs and snowy bushes frame the bottom corners. Whimsical, very dimensional stylized hand-painted digital game illustration, thick painterly shapes, plush textures, subtle brush strokes and gorgeous luminous lighting like a premium holiday storybook game. Strong contrast of deep luminous blue-violet snow shadows and inviting buttery orange windows, harmonious, saturated and readable silhouettes. Eye level, wide establishing shot, horizon just below center. No people, no text, no marks, no buttons, no large central objects.

### day

Use case: lighting-weather. Edit this winter village game background for sunny winter morning, soft pastel clear sky-blue sunny winter sky with a few puffy peach clouds, no stars moon or aurora. Sunlit snowy mountains, soft cool blue shadows, roofs still cherry red, golden lights, warm, crisp and bright in fresh snow. Preserve all shapes, framing, open snow plaza, painterly storybook style and wide 16:9 composition exactly, do not add objects. No UI, no lettering.

### icons

Use case: stylized-concept. A meticulously arranged 4-column by 4-row grid sprite sheet of 16 different isolated game inventory icons on a TRUE TRANSPARENT background. Square canvas divided into 16 equal invisible square cells, each object EXACTLY centered in its cell with generous empty space padding; every object COMPLETELY separated, no overlap, no dividers, no text or labels. Gorgeous high quality hand-painted cozy Christmas mobile game icons, chunky 3D rounded shapes with crisp dark navy contour, glossy highlights, soft painted shading, rich vivid colors. Readable silhouettes at small size. Each cell has ONLY ONE large isolated icon, no button background or ground. Row 1 from left to right: (1) a chubby reddish-orange fox head wearing red Santa hat for profile avatar (2) bright gold coin embossed with a star (3) a green sack of fertilizer with sprout emblem and rolled-down beige top (4) red wrapped Christmas gift with big golden bow. Row 2: (1) two overlapping purple and blue playing cards showing a star, memory match icon (2) two snowballs and red winter mitten, snowball game icon (3) a cute smiling coiled bright green snake with red scarf (4) small purple potion syringe with glowing blue liquid. Row 3: Christmas hanging glass ornaments with little gold caps: (1) ruby red shiny ball with white snowflake (2) bright blue ball with little gold stars (3) golden bell tied with red satin ribbon (4) smiling gingerbread man with icing. Row 4: more ornaments with little gold caps: (1) cream-white smiling kitten face with pink nose (2) red white candy cane with green bow (3) tiny cute penguin with earmuffs (4) golden crescent moon with sleepy smile. Maintain centered placement in a regular 4x4 grid. No background, no writing.

### ui

Use case: style-transfer. This is a second set of game icons. Match the reference's hand-painted 3D polished shading, chunky navy keylines, gorgeous light, vivid colors. Make a NEW 3 by 3 grid of NINE different icons on a truly TRANSPARENT empty alpha background. Square canvas divided into 9 equal invisible square cells, one object EXACTLY centered in each cell with generous empty space padding; every object COMPLETELY separated, no overlap, no dividers, no text or labels. Each cell has ONLY ONE large isolated icon, no button background or ground. Upper row from left to right: (1) a shiny golden trophy with a star on front and red ribbons on handles (2) a blue violet video game controller with green and red buttons at a slight tilt wearing a tiny santa hat (3) a green and tan adventurer's rucksack with brown straps. Middle row: (1) a cute little snow-capped market stall with a striped red and white awning (2) a charming little decorated green christmas tree with a bright golden star (3) cheerful blue chat bubble with three white dots in front of a smaller purple bubble. Bottom row: (1) a pair of shiny red and gold baubles together with a sprig of holly, single icon (2) a deep purple mystery present box with yellow ribbon and big white question mark (3) a happy snowman head with blue winter hat and scarf and orange carrot nose. Keep centered within 3x3 even invisible grid.

Для day использовалась night как исходник. Для ui первый лист служил образцом стиля. Другие наброски цельных деревьев остались за пределами сборки.

## Запросы для второй версии

### soc2

Produce an actual production sprite atlas for a premium cozy winter multiplayer game. Square transparent RGBA PNG. Each cell has exactly one whole isolated icon, centered precisely within its own equal-size square cell, scaled to 70% of the cell with clear empty transparent margins. All rows and columns evenly distributed right up to canvas edges; NO drawn grid, NO tile backgrounds, NO cast shadows outside, NO labels, NO letters, NO numbers. Hand painted stylized dimensional cartoon fantasy game props with warm directional lighting, small shiny specular accents, gold details, rich deep navy rim outlines, rich local colors, simple bold chunky silhouettes legible at 32px. Consistent isometric toy style. Exactly 4 columns by 4 rows, sixteen separate icons. From left to right:
ROW ONE: gold medal with star on red ribbon; silver medal on blue ribbon; bronze medal on green ribbon; big ruby red heart.
ROW TWO: magical purple bubbling potion flask with golden pine sprig inside; two curved chasing exchange arrows one blue one green; golden measuring ruler; a bright green new seedling.
ROW THREE: creamy postal envelope with red wax seal; mischievous raccoon mask with black eye holes; magnifying glass blue lens in gold frame; two friendly round little snowmen side by side.
ROW FOUR: one emerald leaf; yellow lightning bolt; blue ID badge with cute fox portrait; two chunky linked golden chain links.

### nav2

Produce an actual production sprite atlas for a premium cozy winter multiplayer game. Square transparent RGBA PNG. Each cell has exactly one whole isolated icon, centered precisely within its own equal-size square cell, scaled to 70% of the cell with clear empty transparent margins. All rows and columns evenly distributed right up to canvas edges; NO drawn grid, NO tile backgrounds, NO cast shadows outside, NO labels, NO letters, NO numbers. Hand painted stylized dimensional cartoon fantasy game props with warm directional lighting, small shiny specular accents, gold details, rich deep navy rim outlines, rich local colors, simple bold chunky silhouettes legible at 32px. Consistent isometric toy style. Exactly 4 columns by 4 rows, sixteen separate icons. Center each in its own cell! From left to right:
ROW ONE: one evergreen Christmas tree with a golden star and red bobbles; cluster of three snowy blue pine trees; open red storybook with gold star; blue heraldic shield with brass rim.
ROW TWO: indigo crescent moon in front of two stars; a golden sun; a little snowy wooden chalet; game controller with golden coins.
ROW THREE: luxurious purple jewel box with star sticking out; grinning purple chat bubble sticker mascot; round cherry red enamel button with bold white X cross; blue round button with gold edge and three white hamburger menu lines.
ROW FOUR: glowing bell with ribbon; gold and blue mechanical cog; blue and white snowflake; glowing red dragonfruit-colored heart-shaped bauble with gold cap.

### snake2

Produce an actual production sprite atlas for a premium cozy winter multiplayer game. Square transparent RGBA PNG. Each cell has exactly one whole isolated icon, centered precisely within its own equal-size square cell, scaled to 70% of the cell with clear empty transparent margins. All rows and columns evenly distributed right up to canvas edges; NO drawn grid, NO tile backgrounds, NO cast shadows outside, NO labels, NO letters, NO numbers. Hand painted stylized dimensional cartoon fantasy game props with warm directional lighting, small shiny specular accents, gold details, rich deep navy rim outlines, rich local colors, simple bold chunky silhouettes legible at 32px. Consistent isometric toy style. Exactly THREE columns and THREE rows of equal height. 9 separate images. First row is TOP-DOWN body parts of a festive round emerald/turquoise green baby snake, directly overhead for a 2D game. No tile behind the art.
ROW ONE, LEFT to RIGHT: 1. a cute green snake HEAD ONLY, seen directly from above, nose pointing towards TOP of image, tiny red tongue poking UP, dark sparkling eyes on the left and right, rounded cheeks, red scarf along BOTTOM edge. 2. one ROUND FAT GLOSSY GREEN BALL segment of the same snake body with three lighter mint green scale spots, NO eyes and NO SCARF, no face. 3. a separate curved short green snake tail, wide rounded bulb at top and tip pointing DOWNWARDS.
ROW TWO: one vertical rounded rectangular ornate playing card back in deep indigo gold filigree with big white snowflake in the center; one red and white circular archery target seen directly from front; one white fluffy round snowball with blue shadows.
ROW THREE: one combo of three colorful luminous gem crystals with smiling faces clustered together; a red retro joystick with golden base; a golden sparkly treasure chest with blue velvet trim.

### stars2

Produce an actual production sprite atlas for a premium cozy winter multiplayer game. Landscape 3:2 transparent RGBA PNG. Each cell has exactly one whole isolated icon, centered precisely within its own equal-size square cell, scaled to 70% of the cell with clear empty transparent margins. All rows and columns evenly distributed right up to canvas edges; NO drawn grid, NO tile backgrounds, NO cast shadows outside, NO labels, NO letters, NO numbers. Hand painted stylized dimensional cartoon fantasy game props with warm directional lighting, small shiny specular accents, gold details, rich deep navy rim outlines, rich local colors, simple bold chunky silhouettes legible at 32px. Consistent isometric toy style. SIX opulent collectible ornaments for the TOP of an evergreen tree. Perfectly frontal and upright with very short golden cone socket at the very bottom, no other base, no hook or string above. Exactly THREE columns and TWO rows of equal height. Large, clear and luminous.
TOP ROW left to right: traditional faceted pure golden shining five point star; luminous icy blue snowflake with large diamond center; deep ruby red cut five pointed star in exquisite gold setting.
BOTTOM ROW left to right: brilliant golden crescent moon cradling a small star; bright iridescent aurora eight point crystal star shifting from mint via turquoise to luminous purple; a beautiful golden royal winter crown studded with sapphire gems and white fur trim.

### frames2

Landscape 1.65:1 transparent RGBA PNG game UI sprite atlas. Exactly SIX wide blank game HUD frames in precise TWO columns THREE equally high rows, isolated, axis aligned. Each component is centered in its cell and fills about 90% of cell width and 80% of cell height. Each is a wide horizontal silhouette (3:1 aspect), with generous clear transparent gutters between ALL. No grid lines. Premium stylized winter holiday fantasy casual game UI, hand-painted wood and enamel and soft golden highlight rims, dimensional dark blue contour. Frontal, straight on. ABSOLUTELY NO TEXT, SYMBOLS, LETTERS OR ICONS. Each sign has EMPTY uniform solid-colored face covering 85% of the shape, perfect for adding large labels later.
TOP ROW left: fluffy scalloped white cartoon cloud with a pale light blue shadow underside, empty white middle; right: a chubby navy blue speech bubble with small tail sticking down on the right, thin honey gold rim and little cap of white snow.
MIDDLE ROW left: tactile emerald green enamel long game button with bright gold beveled rim, a dusting of snow ONLY on corners; right: matching vivid royal blue enamel long game button with gold rim and snow on corners.
BOTTOM ROW left: wide rich dark chestnut wooden tavern sign outlined in gold with sculpted ends, festive holly sprigs on the ends and a layer of white snow on top; right: a deep wine red velvet banner with gold trimmed folded ribbon ends and little pine sprigs on the corners. All six are blank.

### ice

Square 1:1 edge to edge game background for a casual premium winter holiday arcade game. Perfectly TOP DOWN flat aerial view of the smooth deep blue frozen surface of a forest pond at midnight, the whole image is the unoccupied empty flat playing field. A touch of turquoise northern lights and starlight reflected in dark sapphire ice, faint skate scratches and subtle underlying hairline frost marks drowned in blue, still calm. At the extreme four corners only in the outer 5% trim hints of snow banks, snowy fir branch tips with tiny warm fairy lights. Keep 94% area dark even medium dark blue value for game sprites to read. Rich masterfully hand painted 2D storybook video game environment, gentle atmospheric lighting. No camera tilt, no horizon, no buildings, no people, no props, no UI, no lettering or symbols, no grid lines and no characters.

### lab-scene

A richly hand painted 2D storybook environment background for a cozy premium Christmas game. Wide 2:1 landscape. View from inside a magical alpine botanist's wood and glass greenhouse at blue hour, snowy mountain pines outside through arched frosted windows. A solid warm worn oak workbench spans the entire bottom fifth. At the FAR LEFT edge, a small ornate glass vial glowing teal with a tiny fir sprig, antique books. FAR RIGHT edge an amber potion bottle with a curl of pink sparkles, tiny golden candles. A few warm string lights on the top edge. Important: leave central 70% totally unoccupied, a quiet deep midnight blue backdrop with soft bokeh, used to place little tree game sprites later. Strong composition, beautiful warm/cool contrast, animated movie background, soft brushwork, crisp detailed rich color. No people, no text, no labels, no interface, no close trees in center.

### hanger

ONE single standalone empty round golden Christmas bauble picture FRAME. A premium casual game UI avatar border, front view straight on, true transparent PNG cutout including a completely transparent circular hole in the middle where the portrait will go later. Perfectly circular, made of a very THIN polished metallic gold rim, only 5 percent of the diameter in thickness, with deep navy hairline on the outer edge, little specular glints upper left. At the top of the circle is a small ribbed brass ornament cap and a tiny round ring for hanging. Minimal, clean, simple, iconic at 40px. NO backdrop, absolutely nothing filling the transparent center, NO people, NO picture, NO text, NO ribbons, NO foliage, no props, no ground shadow, NO glass ball inside it. Fill the square image with the entire empty frame, fit it all in canvas.

### panel

A single isolated beautiful winter game EMPTY OUTER BORDER for a popup. Portrait shape, 4:5 ratio, straight front view, transparent background PNG. Completely transparent empty inner hole. A precision hand painted narrow carved midnight blue wood outer molding bordered on either side by thin bright gold trim, large rounded ornate corners in the shape of carved golden scrollwork with small blue gems inset. Upper left and right corners have tiny evergreen needle clusters and a couple red berries and little snow banks, resting on the corners. Short carved ornamental bracket-like feet at the two bottom corners. A charming stylized 3D casual festive game UI element with tactile painted lighting, crisp outlines. The middle 80% of each edge must be thin straight and unadorned at uniform thickness to support nine-slice scaling in game. Border must be thin (just 3% width) at the middle. Corner ornaments stay within the outside 8% margin area. Empty transparent center is HUGE. Nothing inside the frame. No title above, no signage, no buttons, no words, no letters, no cast shadow, no background. Entire complete frame must fit on canvas with a little transparent margin outside.

## Зимние витрины

Для «Огней поляны» и «В гостях» использован встроенный Image Gen. Оба изображения созданы специально для WELOVEYOLKI. Фонари, искры, имена и изменения на ёлках игра подставляет отдельно.

| Назначение | Файлы в `public/clearing/` | Экспорт |
| --- | --- | --- |
| Снежная полка под северным сиянием | [showcase.webp](../public/clearing/showcase.webp) | 1152 × 768, WebP 90 |
| Домик, ели и мостик для списка гостей | [chalet.webp](../public/clearing/chalet.webp), [pines.webp](../public/clearing/pines.webp), [bridge.webp](../public/clearing/bridge.webp) | Три точные вырезки 1516 × 277 из прозрачного листа 1536 × 1024, x = 9, y = 45, 365 и 685. Ширина 1060, WebP 91 с альфа-каналом |

<details>
<summary>Запрос для витрины с фонарями</summary>

Create one exquisite ORIGINAL illustrated environment background plate for the lantern showcase in a cozy 2.5D Christmas winter village fantasy game. A landscape 3:2 horizontal composition with no UI, no lettering. Professional vibrant stylized animation background, hand painted with soft sculpted forms, luminous color, smooth light, like an enchanting holiday postcard and a lovingly art-directed casual game. Straight-on, eye-level with a broad uninterrupted curved SNOWY DISPLAY SHELF in the foreground spanning the whole width, smooth periwinkle snow top with a frosty pale cyan glistening front lip at 79 percent image height, under that reveal navy painted wood and tiny elegant gilded carved brass inlay at the lower edge. This is a miniature open market stall looking out into a deep winter scene. EMPTY STAGE. The entire middle 82% must remain uncluttered open blue negative space for three later large product cutouts (added by the game). No items on the ledge. At the extreme left and right edges rich framing fluffy snow-capped pine boughs, a few dark ruby winter berries, a couple tiny warm golden fairy light bokeh pinpoints and little hanging icicles from the framing branches. Top corners lightly fringed, top center largely open. In the distance layer misty sapphire spruce trees and snowy alpine mountain ridges on the horizon, tiny village with glowing amber windows ONLY at the far edges, tall rich deep midnight-blue sky with a sumptuous sweep of turquoise northern lights melting into violet and a few distinct small star twinkles. Crisp subtle suspended snow. The focal point is the EMPTY blue space immediately above the counter. Strong atmospheric perspective, bright cosy edge highlights, clear shapes, high saturation, no grain. Absolutely NO lanterns, lamps, candles, figures, characters, central tree, ornaments, animals, typography, marks, text, letters, panels, controls, icons, frames or logos. Fill entire canvas, no margin, no watermark.

</details>

<details>
<summary>Запрос для трёх пейзажей</summary>

Premium original casual winter game GUI asset. Make ONE transparent PNG sprite sheet of THREE SEPARATE ultra-wide horizontal clickable illustrated nameplates aligned in a vertical stack. TRUE transparent alpha outside each banner; NO writing or text, no mockup. Landscape 1536 by 1024. Exactly three parallel very wide panels of the same dimensions, each about 1460px wide, 268px high (aspect ratio approximately 5.5 : 1), with equal generous transparent vertical gutters. One panel centered in each horizontal third. Show their complete silhouettes, front-on, not perspective. Edge-to-edge design: each panel is a miniature decorated nocturnal snow village panorama on a softly beveled, slightly irregular elongated plaque with gilded brass thin trim and snowy sculpted top corners; tiny ornate filigree accents only in corners. Rich vivid art, high quality stylized painterly 2.5D like a Christmas fantasy game. NO characters, NO letters, NO numbers, NO icons, NO avatar circle or arrow, NO placeholders, NO cutouts in the panel. Keep the left and the middle two thirds of every panel CLEAR for overlaid player names to be added by code, a generous contiguous, very dark midnight-blue painted sky area, sparse subtle soft twinkles, NO OPAQUE object in this area. Concentrate all decorative vignettes into the far RIGHT QUARTER of each individual panel with no huge focal element. Very legible small silhouettes. Row 1: rich blue into teal aurora sky behind a snow-covered wooden chalet with shining orange windows and two tiny spruce trees on the far right. Row 2: midnight-indigo into plum dusk sky, elegant cluster of snow-capped fir trees with a glowing golden tiny holiday string of lights on far right, twinkling snow. Row 3: night cobalt sky and violet mountains, a charming little red arched snowy wooden bridge with a small amber lamp and a little distant glowing winter cottage on the far right. No text. All three are usable as premium horizontal game list rows. Leave the extreme left clean navy, allow only a very small amount of gold edge trim, snowy ridges only along lower right. No extra detail outside the plaques. Make these three visually distinct but with identical thickness, shape and proportions. Generous transparent padding between them.

</details>

## Мастерская рисунков

Встроенный Image Gen создал [значок мастерской](../public/paint/brush.webp) с прозрачным фоном (240 × 240) и [зимний интерьер](../public/paint/atelier.webp) (1000 × 667). В игре это два файла WebP. Подписи, цены и холст расположены отдельно. На фоне интерьера видна та же модель шарика, что и на ветке. Рисунок даёт сам игрок. Иллюстрации для магазина в его работу не попадают.

Кисть определяет точку касания на стекле модели и закрашивает соседние участки по расстоянию в 3D. В [развёртке](../src/tree/surfaceGeometry.js) размером 768 × 384 середина соответствует лицевой стороне, левый и правый края встречаются сзади. Кисть работает сразу по обе стороны этого стыка. Золотой узор и крепление остаются поверх краски.

Мастерская и ёлка используют одну схему развёртки, материал и исходный поворот. Ветер качает стекло и рисунок вместе. Для мелких игрушек на ветках браузер при загрузке уменьшает копию росписи до 384 × 192 или до 256 × 128 на устройствах с объёмом памяти до 2 ГБ. Крупный просмотр использует исходное разрешение. При отсутствии WebGL 2 миниатюры получают проекцию лицевой стороны из той же модели.

<details>
<summary>Запрос для значка</summary>

Create a single original premium Christmas-game SHOP ITEM ICON for the artist's studio. A charming chunky round aqua/teal glass Christmas ornament with a little gold crown cap, shiny gold rim and a loop on top. A single vivid gestural paint swirl in coral, yellow and ivory curves across its front, with an artist's thick polished red-handled brush with warm soft bristles tipped in golden paint leaning diagonally from lower left to upper right along the right side, going across a small part of the ornament, handle pointing up. A tiny sprig of pine needles and two festive berries embellish the cap on the left. Strong cohesive iconic silhouette, simple enough at small size, polished stylized 3D sculpted cartoon game icon, bold dark indigo outer edge, hand-painted animation quality, warm reflected gold bevels, bright glazed saturated colors, special glints and a little bright snow on top. Beautifully centered and optically balanced and fully in frame, isolated cutout, transparent alpha background, square canvas, the single icon fills 90 percent of the square. No base, no UI, no words, no letters, no watermark, no frame, no shadow plane, no white border, no floating particles.

</details>

<details>
<summary>Запрос для интерьера</summary>

One premium original festive art asset for WELOVEYOLKI, a high-end storybook Christmas village game. An illustrated landscape background for the winter ORNAMENT PAINTER'S ATELIER. Full bleed composition, horizontal ratio 3:2, rich dark midnight Prussian blue with teal and warm amber-gold light. The design has to work both as a close-up background plate for a real hanging ornament overlaid by the game and as a landscape banner. The central 60% of the width and upper middle are extremely clear and dark, a large area of softly lit sapphire negative space, a few softly sparkling gold star specks. Ornate sculpted cozy Christmas game icon detailing is gathered on the left and right edges, especially the lower sides. On the FAR RIGHT ONLY an arrangement of beautifully rendered miniature sable artist's paintbrushes, bristles tipped in bright gold, blue and bright cranberry-red paint, brass ferrules, polished wooden handles, standing in a chunky little enamel pot with a gold rim on a worn workbench, a few little open jars of jewel-like colored paint, brass trinkets. On the far LEFT a little low-angle scalloped wooden painter's palette, lush dollops of bright colorful paints, snowy pine sprig, red berries and a single little candle illuminating the edge. At the top corners evergreen tips and tiny glowing golden Christmas string lights. Window with small distant winter village lights out of focus behind, gently drifting snow at night, deep indigo center. Workbench surface only occupies bottom 12% of the image, no object in its middle. High-quality hand painted 2.5D holiday game illustration, saturated color, rich material highlights and careful craftsmanship. There must be NO hanging ball, NO existing ornaments, NO illustration in the middle, NO lettering, NO numbers, NO labels, NO characters, NO logo or watermark, NO interface, NO frame or panel, no border.

</details>
