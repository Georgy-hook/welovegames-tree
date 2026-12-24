# Иллюстрации для мини-игр WELOVEYOLKI

Новые иллюстрации для мини-игр созданы во встроенном режиме Image Gen. У лампы, саней и шести обложек прозрачный фон. Долина заполняет поле. На экране браузер меняет положение готовых спрайтов, яркость ламп и подсветку клеток. Надписи, номера и управление остаются элементами интерфейса на выбранном языке.

В проект входят итоговые файлы WebP. Команда `node scripts/arcade-images.mjs` экспортирует уменьшенные копии из готовых изображений для первого показа меню. С первого кадра у каждой игры своя обложка и свой цвет рамки. Если полноразмерный файл повредился по дороге, на экране остаётся миниатюра. При старте партии браузер прекращает загрузку картинок, которые не понадобятся на поле. Эта же команда готовит уменьшенные копии значков для правил, льда и 18 игровых спрайтов в [public/arcade](../public/arcade). Размеры перечислены в [spriteSizes.js](../src/games/spriteSizes.js). Для монеты используется исходный значок панели.

Ниже приведены исходные запросы для принятых иллюстраций.

## Лампа

[public/art/arc-lamp.webp](../public/art/arc-lamp.webp)

```text
Use case: stylized-concept
Asset type: ONE opaque cutout for a Christmas video game. Isolated sprite on transparent alpha.
A single very round golden yellow Christmas fairy light in a forest green socket with a gold collar. Draw a compact plump tree ornament looking bulb, like a fat small pear or drop. Very short green fluted metal screw cap above, very wide round bulb below with a slightly pointy tip. Bright gold, lemon yellow, warm orange. A tiny bright star gleams inside the rich yellow glass. No visible electricity or cord at all. The bulb is opaque. It has a crisp continuous dark navy contour cutting directly to clear transparent alpha. Game collectible, highly readable at 40 pixels.
Style: highly polished cozy hand painted gouache and airbrush winter storybook casual game icon, bold very saturated colors, soft 3D rounded chunky shapes, highlights, deep indigo clean ink outline, crisp and expressive like a cute toy.
Composition: a single object upright centered and completely visible with 9% completely transparent margin all around. The coloring and highlights and little details MUST stay strictly INSIDE the silhouette, perfectly clean alpha outside that. Absolutely EMPTY transparent background. No text, no face, no airbrush outside contour, no glow spill, no aura, no other parts, no shadow or dust, no light beam, no particles, no legs, no hands, no external lighting effect. Square crop.
```

## Сани

[public/art/arc-sled.webp](../public/art/arc-sled.webp)

```text
Use case: stylized-concept
Asset type: Premium casual winter video game player sprite on genuine transparent alpha.
Primary request: One miniature, unmistakable Christmas sleigh viewed from the side facing right and very slightly above, the entire sleigh visible from nose to back, no reindeer, nobody riding it. Wide low EMPTY dark red cushioned open compartment to catch gifts, slightly raised backrest on left, two short elegant curled gold runners tipped up on right. Sidewall of the sleigh is rich scarlet lacquered wood edged with a thick glinting gold trim and one central cream six-pointed snowflake motif. Small green holly leaves with three cherry red berries at the nose. A little fresh snow clings to the top edge of the backseat.
Style: beautifully hand painted, whimsical Christmas storybook, classic cozy video game bonus icon, extremely saturated bright scarlet, emerald, warm gold, touch of turquoise, tactile brushwork, puffed 3D rounded forms, crisp chunky details, clean continuous deep indigo thin ink outline clearly separates the object from background. Easy to read even 55px wide.
Framing: compact silhouette, about 1.65 times as wide as tall. Sleigh sits completely level. Centered with a narrow margin of clear alpha all around it, occupies 90% of image width.
Avoid: Santa, people, animals, gifts, any cargo, reins, ground, shadow planes, environment, decoration outside object, text, letters, UI, badge, sparks, gradients behind. Truly transparent background everywhere including between the sleigh body and runners.
```

## Зимняя долина

[public/art/arc-valley.webp](../public/art/arc-valley.webp)

```text
Use case: illustration-story
Asset type: Square edge-to-edge background painting for a Christmas arcade game about catching presents in a small red sleigh. No UI, characters, presents or sleigh in the art.
Composition: a winter valley seen in gentle perspective a little above a snowy frozen lake. Broad, perfectly uncluttered open flat dusky periwinkle ice extends from horizon in upper third right to the bottom of frame. Keep the central 85 percent, and the WHOLE lowermost quarter open and free of foreground objects for colorful gameplay. No path. Only near VERY LEFT and RIGHT edges of the composition are silhouetted layers of blue teal pines with snow caps. Along the high horizon, a very distant sleepy little alpine Christmas village of tiny chalets nestled at the foot of soft rounded mountains, a few warm golden windows twinkling in the distance. A gentle ribbon of teal northern lights sweeps through a dark indigo starry sky in the top quarter. Few very soft brushed, faint bluish reflections of sky on the lake, no cracks.
Soft hand-painted richly colored, polished nostalgic holiday storybook game illustration, gorgeous immersive lighting, calm Nordic winter at blue hour. Shaded midnight blue and turquoise throughout, medium-dark ground to contrast with bright white snowballs in game, few small accents of amber in windows, subtle texture, no flat vector graphics. No falling snow, people, animals, buildings in foreground, large starbursts, shiny objects or high contrast lights. No frame or corners, no letters, no watermark or text. Square 1:1.
```

## Первый эскиз «Гирлянды»

Для финальной обложки ниже использовали игровую лампу и обновлённый набор значков.

```text
Use case: stylized-concept
Asset type: Beautiful original match puzzle game cover icon for a Christmas mini-game menu, centered isolated on true transparent alpha.
One small casually tied strand of exactly THREE incandescent Christmas fairy lights. A chubby glowing gold-orange bulb hanging in the front center with a slightly smaller turquoise bulb tilted left, and a hot coral red bulb tilted right. Turned teal metal sockets clasped by thick warm gold rings. They are all connected at their tops by a curved short strand of deep pine green wire gathered into a loose loop, with a bright scarlet ribbon bow tying the wire at top. Well balanced compact near-square silhouette. Soft radiant point of light and one tiny white hot star glint INSIDE each of the colored glass drops. Visually readable at 72 pixels.
Style: highly polished cozy hand painted gouache and airbrush winter storybook casual game icon, bold and very saturated colors, soft 3D rounded chunky shapes, highlights, deep indigo clean ink outline, crisp and very expressive like a cute toy. Warm light stays on the glass.
Constraints: Full silhouette entirely inside square frame with only 6% empty margin around. Genuine transparent background outside ALL objects. No words, no faces, no border box, no panel, no background, no environment, no shadow plane or halo, no hands. No other objects.
```

## Первый эскиз «Лови подарки»

Уточка и сани из эскиза пригодились для следующего набора подарков.

```text
Use case: stylized-concept
Asset type: Beautiful original sleigh arcade game cover icon for a Christmas mini-game menu, centered isolated on true transparent alpha.
One small glossy cherry red open sleigh facing up to the right in dynamic three-quarter view. The brightly polished warm gold runners curl up theatrically, a big simple white snowflake motif decorates the red wooden side, a little sprig of holly at the front. A huge jade green square present with a big golden ribbon bow is midair bouncing up lightly above the sleigh, a small purple gift in the sled. Upbeat, mischievous motion. Well balanced compact near-square silhouette. Visually readable at 72 pixels.
Style: highly polished cozy hand painted gouache and airbrush winter storybook casual game icon, bold and very saturated colors, soft 3D rounded chunky shapes, highlights, deep indigo clean ink outline, crisp and very expressive like a cute toy.
Constraints: Full silhouette entirely inside square frame with only 6% empty margin around. Genuine transparent background outside ALL objects. No words, no people, no faces, no border box, no panel, no background, no environment, no shadow plane or halo, no hands. No other objects.
```

## Чешуйка змейки

[Чешуйка](../public/art/snake-segment.webp) и [уменьшенная версия](../public/arcade/snake-segment.webp). Для правки во встроенном режиме Image Gen использованы прежние рисунки головы, корпуса и хвоста из набора snake2. В игре направление каждого звена совпадает с касательной к пройденному пути. Толщина корпуса составляет примерно две трети клетки. Граница поля отсекает только ту часть спрайта, которая уже показана с противоположной стороны.

> Create a single replacement transparent sprite for the trunk of this very same green winter snake, preserving the visual style and forest jade, mint and yellow color palette of this supplied game artwork. A single scalloped scale section seen top down in the direction of travel UP. One plump, slightly elongated organic oval, symmetrical left and right, dark forest-green narrow contour along both SIDES ONLY, headward at the top and tailward at the bottom. Smoothly rounded ends with broad continuous smooth jade green, no visible rings at the two ends: this section will overlap identical sections above and below by half while moving, so its vertical sides should be essentially parallel across most of its height. Emerald green in the centre and deep turquoise and dark teal curved shading on the far left and right, dimensional and smooth, like a glossy little silk snake. A restrained single pair of short lime-green glints at the far sides and a small soft golden teardrop scale peeking out midway down near the lower edge, pointing up to indicate forward travel. Very simple, even, confident forms, suitable as a mobile game sprite at 19 pixels height. No face or expression of any kind. No curved smile lines, no stripes, no rounded light rims across the ends. No seams, no ornaments or clothes. No drop shadow. Absolutely no new head, tail, character or accessories. The result is one isolated body scale, facing forward (upwards). It has a width to height ratio of about 0.9 and occupies the whole square canvas with a small consistent margin, bottom taper is soft. Preserve outside transparency.

## Зимняя ярмарка

Все девять иллюстраций созданы во встроенном режиме Image Gen. Билеты, кнопки, отделка и плитки экспортированы из отдельных листов на прозрачном фоне. У каждого элемента свой WebP в [public/arcade/fair](../public/arcade/fair). В основе дневной и мобильной панорам лежит ночной вариант для широкого окна. Для узкого телефона композиция нарисована заново, чтобы домики и ветки не растягивались. Заголовки, суммы, фокус клавиатуры и кнопки работают поверх арта независимо от языка.

При открытии окна браузер сначала показывает маленькие копии панорамы, билетов и кнопок. На экране правил и на игровых полях подгружаются только нужные элементы. В режиме с уменьшенным движением исчезают декоративные переливы и подпрыгивание, управление остаётся доступным.


### Билеты

[ticket-memory.webp](../public/arcade/fair/ticket-memory.webp) · [ticket-snow.webp](../public/arcade/fair/ticket-snow.webp) · [ticket-snake.webp](../public/arcade/fair/ticket-snake.webp) · [ticket-match.webp](../public/arcade/fair/ticket-match.webp) · [ticket-lights.webp](../public/arcade/fair/ticket-lights.webp) · [ticket-catch.webp](../public/arcade/fair/ticket-catch.webp)

```text
Art direction for the original WELOVEYOLKI Christmas arcade. Premium polished, tactile winter-fair game art, hand-painted cartoon, beautiful silhouettes, saturated jewel enamel, sculpted warm champagne gold piping, nocturnal glacial blue light, soft plum contact shadows, confidently rendered like a high-end storybook mobile game. Clear, graceful and legible at very small size. No lettering, numbers, brand marks, captions or watermarks anywhere. Clean full alpha, entirely transparent outside the individual silhouettes. Isolated game assets, straight front-facing orthographic view, no scene behind them, no cast shadows outside. No other objects between the requested items. Keep every item complete, uncropped, with a transparent margin on all four sides. This is a pure sprite asset sheet for extraction, not an interface mockup, not an illustration of a screen.
Landscape sprite sheet 3:2 aspect ratio. EXACTLY SIX blank almost-square decorative game tickets arranged in THREE columns by TWO rows, like a set of collectible exquisitely shaped little winter theatre windows. Even grid; the centres of the three columns are 1/6, 1/2, 5/6 of canvas width. The centres of the two rows are 1/4 and 3/4 of canvas height. Each independent complete sprite is nearly one-third canvas width and nearly half canvas height. Wide transparent seams in between for slicing. All six have the SAME silhouette, same size, same proportions, same perspective, same drawing style. The upper edge rises in a broad, gentle arch with a tiny ornate keystone like an art deco jewel, shoulders step out into rounded corners with a cap of real snow on just the top-left shoulder, tiny gold curls and inset corner jewels, lightly beveled metals. The lower edge has a gentle double scallop like a guild crest, not pointed. The frame is VERY slender (3% of width). Exquisite delicate color-coded engraved piping, pinpoints of icy reflected light, NO heavy bulky gold. Deep dark jewel-colored raised velvet or painted wood interiors, with a single subtle diffuse aurora rising from just behind a few tiny silhouettes of firs and twinkling stars VERY near the left and right edges. The central 85% of each ticket is blank dark and calm and almost flat, for a large illustration and white labels overlaid later. NO symbols or characters in the central area, no dividers or boxes or lines inside. Same layout, every ticket a distinct gorgeous color palette. Top row from left to right deep grape amethyst, night sky sapphire blue, deep evergreen teal emerald. Bottom row from left to right deep violet indigo, deep peacock turquoise with warm amber glints, deep vintage cranberry with copper ruby glints. Make them feel bespoke, rich yet uncluttered. Flat front view with uniform even padding between assets. Absolutely no titles or text, no mockup UI.
```

### Кнопки

[gold.webp](../public/arcade/fair/gold.webp) · [blue.webp](../public/arcade/fair/blue.webp) · [teal.webp](../public/arcade/fair/teal.webp) · [red.webp](../public/arcade/fair/red.webp) · [orb-gold.webp](../public/arcade/fair/orb-gold.webp) · [orb-blue.webp](../public/arcade/fair/orb-blue.webp) · [orb-teal.webp](../public/arcade/fair/orb-teal.webp) · [orb-red.webp](../public/arcade/fair/orb-red.webp)

```text
Art direction for the original WELOVEYOLKI Christmas arcade. Premium polished, tactile winter-fair game art, hand-painted cartoon, beautiful silhouettes, saturated jewel enamel, sculpted warm champagne gold piping, nocturnal glacial blue light, soft plum contact shadows, confidently rendered like a high-end storybook mobile game. Clear, graceful and legible at very small size. No lettering, numbers, brand marks, captions or watermarks anywhere. Clean full alpha, entirely transparent outside the individual silhouettes. Isolated game assets, straight front-facing orthographic view, no scene behind them, no cast shadows outside. No other objects between the requested items. Keep every item complete, uncropped, with a transparent margin on all four sides. This is a pure sprite asset sheet for extraction, not an interface mockup, not an illustration of a screen.
Square sprite sheet on transparent background. PRECISION LAYOUT. TOP ~72% of canvas is 4 separated horizontal button strips stacked vertically (one per row). Bottom quarter is a row of 4 separated ROUND medallions. COUNT eight disconnected objects in total. Straight-on, blank deliciously glossy wooden-enamel buttons. First four horizontal button bases each the SAME widescreen shape, aspect 5.2:1, broad and tall with a calm single uninterrupted empty face, plump bevel along bottom edge, thin luxe gold snow-frosted piping. Vintage boutique winter carnival, a very small amount of real white snow sits on just one corner. Each horizontal button is a horizontal hand-shaped plaque, curving and scalloped or wing-shaped at the ends. Curved ornate profiles at outermost left and right, smooth flat area reserved across the entire inner 90% for writing a caption later. No interior icons. Keep middle 80% of top and bottom edges straight across so they tile. Row 1 luminous golden tangerine amber full-width sunny primary button, Row 2 gorgeous sapphire deep blue full-width secondary button, Row 3 rich dark stormy blue teal, broad and clean, Row 4 deep ruby cherry red. Then in the remaining BOTTOM portion show exactly four round empty button bases, enamel circles set in delicate gold metal, rim catches a white glint: sapphire, honey amber, dark turquoise, cherry red, very simple with a very broad empty round space inside for overlaying a glyph later. No text. All button surfaces entirely opaque and fully filled. Full transparency outside the silhouettes.
```

### Ленты и отделка

[ribbon.webp](../public/arcade/fair/ribbon.webp) · [ribbon-blue.webp](../public/arcade/fair/ribbon-blue.webp) · [ribbon-green.webp](../public/arcade/fair/ribbon-green.webp) · [star.webp](../public/arcade/fair/star.webp) · [fir.webp](../public/arcade/fair/fir.webp) · [flake.webp](../public/arcade/fair/flake.webp) · [bow.webp](../public/arcade/fair/bow.webp)

```text
Art direction for the original WELOVEYOLKI Christmas arcade. Premium polished, tactile winter-fair game art, hand-painted cartoon, beautiful silhouettes, saturated jewel enamel, sculpted warm champagne gold piping, nocturnal glacial blue light, soft plum contact shadows, confidently rendered like a high-end storybook mobile game. Clear, graceful and legible at very small size. No lettering, numbers, brand marks, captions or watermarks anywhere. Clean full alpha, entirely transparent outside the individual silhouettes. Isolated game assets, straight front-facing orthographic view, no scene behind them, no cast shadows outside. No other objects between the requested items. Keep every item complete, uncropped, with a transparent margin on all four sides. This is a pure sprite asset sheet for extraction, not an interface mockup, not an illustration of a screen.
Square sprite sheet 1:1, on true transparent background. In the top 3/4 of the sheet place exactly three full width beautifully flowing horizontal silk festival award ribbons, each horizontal and separated from the one underneath by a generous transparent gutter. Three rows, three different single banners, each banner 6:1 aspect ratio. Top ribbon rich cranberry/cherry red velvet with a single narrow gold stitched trim running all the way around both edges, front facing, main wide 85% band very gently arched upwards, folded at each end with fishtail ends emerging behind it, subtle satin highlights at the outer edges. Second banner same shape but deep royal navy midnight blue with gold, third banner same but rich holly green. Each one wide enough to write on later with an empty unbroken large clean opaque centre, no ornamentation or emblems in the middle.
At the very bottom quarter, below all ribbons, add exactly four separated compact small accent assets arranged horizontally from left to right, each taking roughly one quarter of canvas width. First a tiny gleaming champagne gold four point star with two small attendant twinkles. Second a little clump of green fir with three scarlet berries and cap of fresh white snow. Third a beautiful large sculptural six-point icy white snowflake. Fourth a miniature shiny scarlet silk gift bow with tiny gold bell. All objects with clean silhouettes and full alpha transparency outside, no backdrop. No lettering or words.
```

### Ночная панорама

[theatre.webp](../public/arcade/fair/theatre.webp)

```text
This art is a single premium game overlay background for an original Christmas fair arcade window. Wide 4:3 landscape illustration, edge-to-edge ITSELF the game window mounted in a hand-crafted arched carved midnight-blue and gold theatre proscenium. A broad almost rectangular ornate frame with gently recessed rounded corners of dark turquoise lacquered wood and polished gold inlay, rising to a soft arched centre at the very top. All details are confined to the outer 4% of the image. Top corners of the wood overlaid with a little cluster of elegant fresh evergreen boughs, ruby ornaments, a few golden incandescent bulbs on a string, snow. Top centre is unadorned. Thin vertical side stiles, bottom on both left and right tiny silhouettes of snowbound toy houses glowing amber, fir boughs, small lit windows, snow banks. A couple of warm pin-lights nestled along the sides. The large interior is uninterrupted, deeply saturated, deep dark navy blue winter night with a barely visible blue-green northern aurora, sparse dusting of starlight and a faint atmospheric winter forest panorama silhouetted along the bottom 6%. Richly lit edges, DARK and unbusy centre for legibility all the way from near the top to near the bottom. Entire shape fully contained within canvas, front view orthogonal, transparent only on the outside of its curving outline. This is a polished, beautifully hand-painted 2D game graphic in a tactile storybook illustration style, confident shapes, material and craft, cinematic color. Entire interior is opaque dark night sky. No insets, subtitles, boxes, inner panels, letters, text, glyphs, interface, header, logo, characters or buttons. Very important, it is a single open theatre with negative space, never put detail in the middle or the top centre.
```

### Дневная панорама

[theatre-day.webp](../public/arcade/fair/theatre-day.webp)

```text
Make the exact matching daytime LIGHT THEME variant of this dark winter carnival theatre board for a video game UI. Preserve every feature of the silhouette, size, viewing angle, border width, narrow gold trim, arched top outline, little cottages and christmas branches. The negative space inside must all become very light, softly glowing frosty ice blue, nearly snow white throughout the centre with soft morning sun, a pearl sky, subtle snow dust and a pale misty blue tree line just along the bottom. For high contrast dark text added later. Polished blue enamel carved frame with gold piping, little warm bulb glints, joyous vibrant red ornaments and snowy green firs on the edges. Footprint unchanged, preserve transparency outside. Blank centre, no text, captions, logos, characters, emblems or buttons, absolutely no new objects in the middle.
```

### Ночная панорама на телефоне

[phone.webp](../public/arcade/fair/phone.webp)

```text
This is a portrait-phone adaptation of the supplied 4:3 landscape empty winter theatre board for a video game. Recompose as a tall VERTICAL 9:16 asset for narrow mobile display. Maintain its art direction, preserve the beautifully painted Christmas branches and red ornaments, midnight azure wood frame with very thin gold trim, central dip in the arch and a calm aurora over snowy cottages at the bottom, at believable sizes, not stretched or squeezed. Frame stiles and all decorative motifs are extremely slim, less than 4% of the width, with very tiny ornaments, delicate details on the outer edge only. The rest must be a broad empty screen of deep midnight navy blue winter sky, a faint sweep of aurora in the upper quarter, restrained stars and little else, to allow for content added later. Almost entirely opaque, true transparency just outside the intact board silhouette. Whole board visible from the front with a very narrow clear margin. No cropping. No new elements, no graphic overlays, no lettering or text of any kind. Exact same fantasy winter fair product in vertical orientation.
```

### Дневная панорама на телефоне

[phone-day.webp](../public/arcade/fair/phone-day.webp)

```text
Make the exact matching daytime LIGHT THEME variant of this dark winter carnival theatre board for a video game UI. Preserve every feature of the silhouette, size, viewing angle, border width, narrow gold trim, arched top outline, little cottages and christmas branches. The negative space inside must all become very light, softly glowing frosty ice blue, nearly snow white throughout the centre with soft morning sun, a pearl sky, subtle snow dust and a pale misty blue tree line just along the bottom. For high contrast dark text added later. Polished blue enamel carved frame with gold piping, little warm bulb glints, joyous vibrant red ornaments and snowy green firs on the edges. Footprint unchanged, preserve transparency outside. Blank centre, no text, captions, logos, characters, emblems or buttons, absolutely no new objects in the middle.
```

### Игровые плитки

[glass-berry.webp](../public/arcade/fair/glass-berry.webp) · [glass-blue.webp](../public/arcade/fair/glass-blue.webp) · [glass-amber.webp](../public/arcade/fair/glass-amber.webp) · [glass-green.webp](../public/arcade/fair/glass-green.webp) · [glass-plum.webp](../public/arcade/fair/glass-plum.webp) · [glass-aqua.webp](../public/arcade/fair/glass-aqua.webp) · [glass-off.webp](../public/arcade/fair/glass-off.webp) · [glass-on.webp](../public/arcade/fair/glass-on.webp) · [glass-night.webp](../public/arcade/fair/glass-night.webp)

```text
A pristine high end puzzle game sprite sheet with exactly NINE BLANK game tiles, identical aligned rounded squares with the rounded-off corners of 22 percent radius, arranged in a perfectly aligned 3x3 regular grid on an entirely transparent background. Square sheet, flat orthogonal camera straight from the front. Same width and height in every tile, each about 30 percent of canvas width. Clear even 3 percent transparent margins BETWEEN ALL nine tiles and on the outer edges. Absolutely no scene behind. These are cohesive handcrafted game pieces for a winter arcade, with squishy softly bevelled tactile polished glass sides like vintage sweets and holiday hard candy. Translucent-looking glacial enamel rendered fully opaque inside. One bright reflected crescent highlight toward upper left edge, slim bottom cut facets, delicate darker outline, specks of gold in the bevel, very clean and simple, physically lit, charming, art directed for a luxurious festive game, matching an illustrated snowy fair. The entire middle of every tile is completely empty, very subtly shaded, reserved for overlaying a big image later. 100 percent blank glowing tile faces. No cracks or markings or designs in the middle.
Colour specification by tile: first row left to right soft warm cranberry red candy, blue sapphire, and rich butterscotch amber, the second row: deep emerald jade green, amethyst violet purple, ice-blue glacial teal. All these are medium-dark enough that a lighter multicolour icon will read clearly above them. Bottom row is different because for the lightbulb puzzle: left unlit very dark desaturated navy opaque frosted icy glass; middle RADIANT LUMINESCENT GLOWING PALE LEMON warm white inside a gilded golden candy rim; right frost-dark deep navy nearly-black blue frozen lake tile with thin pale icy rim. Exactly these nine, same size. No symbols or graphics, no letters, no text, no writing of any kind, no logo. True alpha outside nine silhouettes.
```

### Плашки для подписей

[label-navy.webp](../public/arcade/fair/label-navy.webp) · [label-frost.webp](../public/arcade/fair/label-frost.webp) · [label-holly.webp](../public/arcade/fair/label-holly.webp)

```text
A sheet of three independent BLANK horizontal game nameplate assets from a polished storybook winter night fair, landscape 3:2 format, three vertical tiers, precisely one sprite in each row, each occupies 96% of the width and 30% of total height. Transparent gap between each row. Each banner is a wide HORIZONTAL blank enameled plaque, about 5:1 width to height. Tasteful clean understated graphic design. Top and bottom edges of every panel absolutely straight from side to side, short stepped cutout curved chamfers on corners only. Super thin finely polished champagne gold 2px inlaid hairline at the outline, small exquisite flared corners at the extreme left end and right end. Very simple almost flat, mild bevel, NOT bulky. No flourishes or shapes extending outside the edges. Extremely subtle snow speckles near very corners. Each plaque has a broad empty uninterrupted opaque surface for text to be added later. Everything inside them should be DARK, smooth and nearly solid. No snow, no highlights cutting across interior face, patterned at very edges only. Top row dark sapphire midnight blue lacquer with a tiny inset sapphire stud on the extreme left and right tips; second row dark forest emerald teal lacquer with tiny malachite studs. Third row is different, IVORY white ice enamel panel with pale icy blue rim for a light game mode. These plaques have 88% of width and 80% of height BLANK negative space, NO characters NO letters NO emblem NO words NO symbols NO icons. Perfect frontal orthographic 2D game graphic, exactly 3 separate objects on real transparent alpha. Frame each fully with transparent margin all around. Matching the quality of a hand-painted fairytale, classy, tactile.
```

## Смайлики в подарках

Игрушки лежат в отдельных файлах. Откройте [утку](../public/arcade/present-duck.webp), [оленя](../public/arcade/present-deer.webp), [кота](../public/arcade/present-cat.webp), [чат](../public/arcade/present-chat.webp), [сердце](../public/arcade/present-heart.webp) или [пряник](../public/arcade/present-cookie.webp). Они остаются в игре без доступа к Twitch.

```text
Create a single high quality TRANSPARENT cutout game art sheet for the fan game WELOVEYOLKI. Use the supplied cover as the reference for the characters, shapes, red and gold holiday sleigh, materials and art direction. ONLY six chunky 3D Twitch-style emote presents. These are isolated physical pickups falling into a sled in the game. Exactly SIX SEPARATE ISOLATED cutouts, in a perfectly regular orthogonal 3 column × 2 row grid landscape sheet with transparent empty padding. All six have the SAME APPROXIMATE WIDTH & HEIGHT and their visual centres are located at x=16.666%,50%,83.333%, y=25%,75%. Each object fits comfortably in its own SQUARE cell with a full 9% safe inset from all four edges of its cell and absolutely NO overlap. Transparent background and clear empty gutters, no outlines around the cells. Front view, fully upright, no ground, no scenery, no drop shadows behind, no loose particles, stars or flying parts, no strings, no text, no numerals, no logos or lettering. They are NOT round ball ornaments, these are expressive emotes peeking out of tiny OPEN festive gifts.

Each pickup shows ONE adorably bold reaction emote HEAD peeking out of the open top of a very short and wide jewel-coloured square GIFT BOX with a gold stripe of ribbon down its centre, and a tiny sculpted shiny gold bow on the front, just tall enough to read as a gift at very small sizes. NO lids. The emote is HUGE, filling top TWO THIRDS of each image, the box is ONLY BOTTOM THIRD. Make faces legible, with very simple and chunky features, conveyed almost like a Twitch sticker, hand painted bright volumetric enamel, highlights, crisp silhouette, golden reflections and warm bounce light. Match the gorgeous quality of the 3D duck & reindeer in supplied art, not flat vectors.
TOP LEFT: the exact happy laughing yellow duck with orange bill, arched eyes closed, as on the cover, in a red present.
TOP CENTRE: The exact big-eyed little chestnut brown reindeer face with big red nose, compact antlers all within the cell, in an emerald green present.
TOP RIGHT: the mint kitten with white sugar icing on its head from the cover, cheeky wink, in a cranberry red present.
BOTTOM LEFT: the chunky shiny amethyst PURPLE SPEECH BUBBLE with pointy tail and a white delighted happy face inside it as on the cover, in a red present.
BOTTOM CENTRE: the pink puffy ruby HEART from the cover, with two cute sparkling dot eyes and tiny happy smile in an emerald green present.
BOTTOM RIGHT: a gleeful gingerbread cookie face with white icing on top and a warm open smile and two red candy cheeks peeking from a sapphire blue present.
Check there are exactly six small separate emotes with a gift box each, three by two, isolated on transparent.
```

### Коробка для смайлика канала

[Передняя стенка с лентой](../public/arcade/present-box.webp) закрывает нижний край смайлика с Twitch. Сам смайлик приходит с CDN, исходная картинка остаётся у владельца.

```text
The reference image is an emote arcade game sprite sheet. Need exactly ONE new reusable empty gift box for the same game, so that the game can put a different emote in it. Draw only the tiny red GIFT BOX BASE under the DUCK on the first present. No duck, no head, no characters at all. ONE EMPTY broad short OPEN red gift box, with one large sculpted golden ribbon stripe and the detailed generous shiny pale gold bow on the front. Same festive glossy metallic cranberry red gift box as in the sheet, slightly wider on the upper edge, with rounded corners. Same frontal straight-on camera view, seen very slightly from above, showing a narrow horizontal dark red inside opening. Short height, a WIDE object, close to TWO AND A HALF TIMES as wide as tall. The bow is on the FRONT of the box and not above it. At the top edge of the opening include a narrow gold rolled lip, but NO lid. ONE reusable standalone game sprite occupying 90% width of a 2:1 landscape canvas, centered, isolated on transparent. Gorgeous polished volumetric surfaces, crisp silhouette. No other presents or objects, no characters, no particles, no floor, no shadow, no typography, nothing else.
```

### Подпись канала в меню

Для подписи на ленте использована вторая строка. [Знак канала](BRAND.md) перенесён с аватарки Twitch отдельным слоем. Надпись «Мини-игры» остаётся текстом на выбранном языке.

```text
Ultra precise clean two-line typesetting specimen as a flat black mask on a PURE WHITE opaque (#ffffff) sheet of paper. Widescreen, no perspective. This will become an elegant game event poster title. The ONLY words, spelled literally, as two separate horizontal lines centred on the sheet, are
WELOVEYOLKI
WELOVEGAMES
Use solid PURE BLACK modern geometric sans serif type like Gilroy with a perfectly circular "O". The first line is bold 800 weight, second line semibold 600 weight, a refined and professional sports stream. Both lines must span 92% of the full canvas width. Both text lines are BIG, left and right edges optically aligned, no extra spacing within the words, just a moderate even comfortable natural letter spacing. Always straight baseline. Make sure adjacent glyphs do not touch, allow a little air even between the E, V, and Y. Horizontal generous white gap separating the two words. First line letters are W,E,L,O,V,E,Y,O,L,K,I - EXACTLY 11 letters. Second line letters are W,E,L,O,V,E,G,A,M,E,S - EXACTLY 11 letters. All letters at the same cap height and in a consistent font within a word. Absolutely clean professionally typeset vector-like finish. No extra marks, no dividers, no ink smudges, no handwritten or decorative stylisation, no symbols, no icons or logos; absolutely flat two tone black and white. These are plain uppercase text words.
```

## Голова змейки на поле

На [голове](../public/art/snake-head.webp) вид сверху. Глаза по бокам, ноздри у края мордочки, красный шарф сзади. Для [мобильного поля](../public/arcade/snake-head.webp) и [подсказки](../src/games/previews/rule-snake-head.webp) использован тот же рисунок. Силуэт мордочки замкнут.

```text
Edit this exact video game sprite very precisely. This is the overhead arcade board, top-down view looking down at the TOP OF THE HEAD of a green snake swimming forwards towards the TOP EDGE of the screen. Transparent background. Preserve the reference image exactly in composition, orientation, colours and dimensions, same gold and black glossy eyes on the sides, same shape and happy cheeks, same green scales and same short red scarf with golden snowflake at the BOTTOM, same dark outline and same bright emerald colours. This is an edit to REMOVE THE TONGUE. Remove the entire red fork from the top, smoothly restore the intact rounded green silhouette of the snout where the tongue used to be. The outer contour above the two nostrils is now a gently rounded, perfectly smooth and uninterrupted horizontal dark stroke on the outer edge of the green snout. Leave the pair of small nostrils intact and symmetrically placed on that projecting muzzle just as before. No mouth seen from this top down view. NOTHING sticks out of the head. NO red above the bottom scarf. No extra ornaments, no other body parts. Everything above that smooth snout contour must be completely transparent. Only this one compact snake head and scarf sprite, centered, entire silhouette visible, keep transparent padding around the sprite. Transparent background.
```

## Шесть обложек

Каждая плитка в меню и её маленькая копия используют одну и ту же иллюстрацию. Для подбора цветов и пропорций сравнивали крупный рисунок с предметами на игровом поле.

### Олень в санях

Из листа взяли сани с оленем для [«Лови подарки»](../public/art/game6.webp). На борту видны снежинка и остролист. Остальные три обложки получили отдельные иллюстрации ниже.

```text
Make a premium 2 by 2 SQUARE transparent sprite sheet of FOUR ISOLATED individual menu icons for a custom WELOVEGAMES streamer browser arcade. NO WORDS. I supply this game's emotes in gift boxes (the cast) plus the matching ingame red sleigh. Show the faces as Twitch emotes. This is a new year's game for the Twitch chat of WELOVEGAMES. The project is WELOVEYOLKI. Bright enamel game art on alpha, thick joyful shapes, very rounded satin bevels, crisp contact shadows and lots of glossy golden bounce-light. Each icon must be one compact, visually DISTINCT, readable chunky silhouette at 72px, using a clear disciplined hierarchy, large emotive faces. Use ALL of the following instructions.

Arrange in a perfectly aligned 2 COLUMN x 2 ROW GRID, four equal square invisible cells. Use only a single icon in the centre of each of the four quadrants, with absolutely no overlap, 7% transparent safe margin within each of the four square cells. No backplate, no ground, no loose elements or particles, no rays or glow halo around icons, actual transparency outside the silhouettes.

TOP LEFT, "Matching pairs": a fan of exactly two royal blue collectible game cards with warm gold gothic filigree and bevel trim. One is angled slightly left, the other slightly right. Each card features the SAME LARGE happy laughing yellow duck FACE as the reference emote. Both must show exactly the same sunny duck expression in the pair, without any boxes, visible on both cards. Tiny white four-point Gamepad plus in the upper corner, otherwise no symbols or letters.
TOP RIGHT, "Snowball duel": large purple joyful speech bubble emote from reference as a solid dimensional character wearing a cosy RED Santa hat with fluffy trim and pompom. It has raised a fluffy red mitten with a white snowflake and is holding one LARGE round white snowball in the foreground ready to throw. The white face with eyes and a cheerful smile is fully visible on the purple chat bubble body. Thick white snow on bottom. A compact, charming winter brawler.
BOTTOM LEFT, "Emote rush": a triangular cluster of three big different lively CHAT EMOTE heads snug together WITHOUT gift boxes. One top ruby pink heart with face, one lower left grinning mint frosted cat head, one lower right amethyst twinkly smiling speech bubble. Bright adorable chunky sculptural emotes. They are grouped tight, facing the viewer on a tiny curved gold laurel base, like the world's cutest trophy.
BOTTOM RIGHT, "Gift catch": a bright gold-runner scarlet sleigh from the second supplied reference image, side-on angled three quarters towards the viewer. An ENORMOUS adorable brown reindeer twitch emote head from my reference is beaming at the viewer from inside it, tiny antlers, expressive huge round eyes and big shiny bright red nose, next to a wrapped green gift with large gold bow. Use gold trim. No driver. One particularly readable silhouette, one sleigh.
Exactly four icons, 2 by 2 grid. Uncompromisingly clean transparency throughout the channels between them, no text, no writing of any kind or mockup screen.
```

### Лампа

Правая половина листа для [«Гирлянды»](../public/art/game5.webp). Левый эскиз в игру не вошёл.

```text
Premium game illustration asset sheet. Two individual menu icons, horizontal landscape canvas EXACTLY 2:1, aligned in one row side by side with a completely transparent background. Match the first supplied reference (4 menu icons) precisely in dimensionality, style, materials and scale. The theme is winter minigames for the WELOVEGAMES Twitch chat. The reference icons are JUST a style and characters guide, DO NOT reproduce those four icons; there are exactly TWO NEW icons. Each fits comfortably in its own SQUARE cell, top and bottom padding 7% and generous clear margins at sides. Absolutely clean cutout silhouettes separated by an empty transparent gutter. Vibrant polished hand painted, jeweled enamel, vibrant and welcoming, golden highlights and soft contact shadows. Rounded forms and clear shapes distinct at only 72px. NO TEXT, NO LOGOS.
LEFT centred x=25%, y=50%: a single curled up emerald green little SNAKE with golden eyes and a large cute round snake head, two nostrils, tiny red forked tongue flicking towards a shiny bright pink heart emote with a cute smiling face near its nose as if trying to catch it. Body in an S behind the head. Snake has the same red scarf with golden snowflake and the same exact face as the SECOND supplied reference (front view snake head). Scarf and head MUST dominate icon, no hat. A snake, no hands or feet, no gift box or playing card, no more than one heart near the tongue. Please make it a great match for that game's own snake.
RIGHT centred x=75%, y=50%: a CHRISTMAS STRING LIGHTS icon. The golden luminous plump Christmas lightbulb from the THIRD image reference, but this time with a tiny happy Twitch style smile and open eyes made of white light in the glass. It is the large star of this image. Gold glow is strictly confined within the silhouette. Above it a tight group of lovely snowy green fir tips and red holly berries, a looping curved emerald electric cable with two smaller clearly visible glossy red and blue Christmas bulbs to its sides. A sweet friendly luminous warm festive golden lightbulb with its two companions. No heart, no other characters on this icon.
EXACTLY TWO hero icons side by side. Transparent space surrounding each. No lettering, no background.
```

### Карточки и снежок

Слева [«Найди пару»](../public/art/game1.webp) с одинаковыми утками и синими ромбами на картах, справа [«Снежки»](../public/art/game2.webp) с мишенью из игры.

```text
A precisely art-directed two-icon correction pass for our original winter minigames WELOVEYOLKI. One transparent LANDSCAPE sheet 2:1, two SEPARATE icons in a single row side-by-side, each centred in its own invisible SQUARE cell, empty transparent gutter between, NO OVERLAP at all. Left icon x25%, y50%. Right icon x75%, y50%. A clear empty 6% padding on ALL sides of EACH icon, nothing cropped. No blank extra icons. Absolutely no decoration or marks outside the main two silhouettes. Glossy 3D casual game painterly enamel, rich saturated jewel colours, expressive cheerful faces at even 64px. No letters, no text, no canvas or shadow behind. Exactly two small compact square silhouettes.
LEFT ICON — PAIRS. Two dark royal indigo cards in a gently spread fan, with two identical very happy gold duck emotes. This is a faithful edit of the FIRST image. KEEP the EXACT lively laughing duck faces, closed eyes, red tongues, beak shape and proportions, same position scale and card inclination. Change ONLY the playing cards to match the SECOND reference. Their face under the ducks is VELVETY DARK INDIGO with a delicate darker purple harlequin pattern, not electric blue. Same chunky warm gold curled corner filigree and raised frames on both as the second image, encrusted with ONE blue diamond at the middle of the gold border on top, BOTTOM gold border same blue diamond in the middle. Do NOT draw the white snowflake in the middle as that is on the other side of a card. Remove the white pluses completely. No crosses, no markings or card suits. Two matching cards, identical cartoon duck iconic expression.
RIGHT ICON — SNOWBALL DUEL. Edit the THIRD image. Keep the same adorable purple speech-bubble emote with the white smiling face, closed happy eyes and the rich red Santa hat with thick white fur trim and pompom. Same scarlet mitten embroidered with the white snowflake in the lower RIGHT corner, holding one fluffy round icy pale blue white snowball in the foreground like in the last reference. CRITICAL CHANGE: Its other red mitten (our LEFT) now holds UP an authentic wooden round TARGET from the FOURTH image, exactly like the target of this arcade. Big CLEAR red and cream concentric rings, one red centre bullseye, gold edge with four round-headed brass studs at cardinal directions; the target is about HALF the height of the whole icon and visually distinct from the face. The red mitten supports the target from UNDERNEATH. One red-white target on viewer's left, one white fluffy snowball on viewer's right. Keep the whole happy face visible. The character is emerging from a soft snowdrift. Don't add any more sets of eyes, balls, hands, props or characters.
Look at the five supplied reference icons and keep the exact palette. Clear empty gutter between the two icons, true transparent alpha outside. TWO SQUARE ICONS SIDE BY SIDE only.
```

### Игрушки для «Смайлопада»

В [значке](../public/art/game4.webp) три знакомые игроку замены смайликов Twitch. В запасном наборе есть алый шар, пряник и пингвин.

```text
Accurately update the first reference, a single transparent app icon for the original WELOVEYOLKI emote matching puzzle game. Make an edit to only replace the three faces that make up this trophy to match the actual ornaments of our game. Preserve the same tight triangular arrangement, the glossy 3D rounded enamel with dark navy edging and bright rim light, playful expressive characters, and the SAME small gold leaf and bow base from the FIRST reference. No extra icons. SQUARE image. The NEW characters are from the next three supplied reference images. Match these three references IN EVERY DETAIL AND COLOUR.
At the top centre, replace the heart with the ruby red Christmas bauble with gold cap, one WHITE snowflake exactly as on the second image; this is a real Christmas ornament, no face on it. At bottom left replace the cat with the smiling gingerbread emote from the third image. Keep the rounded brown gingerbread smiling face, little crescent black eyes, pink cheeks, green bow tie, two big red buttons, white icing; short arms and tiny feet partly hidden by the gold bow at the bottom, head very prominent. At the bottom right replace the purple chat bubble with a BIG dark navy and creamy white baby penguin face from image 4. IMPORTANT exact red earmuffs, white fluffy ruffs, black closed laughing crescent eyes, little orange triangular beak and rosy pink cheeks, smiling. The gingerbread and the penguin have equal visual weight and should be as big as on the first icon for legibility. Keep each outline distinct even while touching softly together. No metal attachment loops visible on gingerbread or penguin. Keep warm gold laurel base, gold bow. Exactly THREE faces/objects in a triangular cluster, the ruby snowflake ornament above the two smiley ornament emotes, on the little gold trophy bow base, cheerful and solid. No heart, no gift boxes, no cat, no chat bubble. No separate sparkles, no lettering whatsoever. One single isolated compact game badge on transparent ground. No background, no extraneous decoration or glowing halo. Keep a little empty clear space around the silhouette on all sides. It must resolve extremely well at just 64 pixels.
```

### Змейка в шарфе

Первый рисунок для меню. Когда змейка смотрит на зрителя, видна улыбка. На поле камера сверху.

```text
ONE adorable but anatomically clear baby emerald green snake mascot icon for a beautiful winter game, isolated on transparent. Single square cutout, full figure. Make this the most charming videogame icon. Hand-painted polished 3D rounded enamel with soft diffuse transitions, juicy colors, strong highlights and a clean, simple silhouette.

We are at the animal's EYE LEVEL, eye-level 3/4 front view. The baby snake is upright, its neck rises vertically from a tidy single coil with a graceful tapered tail curving up on the left. The head is comically big. The snout projects to our RIGHT, horizontal and LEVEL. Its FACE is anatomically arranged like a cartoon reptile: TWO big glossy dark brown eyes high in the upper half of the head, arched soft brow above, pupils looking to our RIGHT. Prominent rounded mint-green snout protrudes UNDER the eyes, with TWO very little nostril dots on the rounded tip of that muzzle at a LOWER LEVEL than the eyes. Immediately BELOW the muzzle is one CLEAR BROAD JOYFUL OPEN SMILE: curved upper lip, a dark burgundy smiling crescent-shaped mouth cavity and distinct smooth warm vanilla cream LOWER JAW and round chin below the mouth. The chin connects naturally into a cream-coloured belly. Happy open toothless mouth. NO protruding tongue, absolutely nothing coming out of its face. Smooth planes on the CHEEKS, SNOUT, MOUTH and CHIN, with subtle cheek blush. Keep all the scale pattern on its back, outside the FACE only. A cosy rich scarlet scarf around the NECK BELOW the lower jaw with two thin gold stripes, a single gold embroidered snowflake and a red fringed tail flowing to the left.
A single small polished bubblegum-pink heart-shaped happy Twitch emote with a cute smiling face floats ABOVE and to the RIGHT near the snake's gaze. The eyes are looking directly at the little heart. Keep a little clear transparent air gap between the heart and the nose. The heart doesn't touch the eyes, face or snout. NO projecting tongue, no thread, no fangs, no limbs, no hair, no eyelash extensions, no ears, no hats, no other elements. Head and eyes upright, never top-down. Entire silhouette including heart inside canvas with safe transparent margin on all four sides. High-end mobile minigame icon; polished, warm and friendly at small size. No square frame, no canvas shadow, no writing and no background.
```

#### Сверка с полем

У глаз янтарная радужка, на шарфе золотая снежинка, на животе светлые щитки. Для сравнения использовали игровые спрайты.

```text
EXACT palette match and design adjustment on the FIRST user-supplied sprite, WELOVEYOLKI's young snake mascot. Keep this same polished, friendly volumetric 3/4 front view happy snake icon, open toothless smile with no protruding tongue, curled body and tail, red scarf, small cute pink smiling heart, same clear pose looking at that heart. It must be 100% recognizably the SAME SNAKE AS IN THE GAME assets supplied in images 2, 3 and 4, using the same materials all over the character.

IMPORTANT: Replace the grass green, lime, yellow and cream on the snake in image 1 completely. All snake skin from the forehead, cheeks, snout and jaw to the neck and tail must be a striking COOL BLUE-GREEN glossy EMERALD JADE like reference 2's turquoise head. The predominant colour MUST match the cool teal of the large iridescent enamel scale from reference 3. Use exactly the colours of 2, 3, 4. Teal midtone #009976, blue-green shadows #004c48, highlights #22da99. Replace its pale yellow belly, muzzle and chin with the slightly brighter JADE MINT scales like the central highlights of the tail in ref 4. NO lemon yellow or cream belly. Skin is polished gem enamel with the same big rounded teal scale plates as on the game head, around five scales across the forehead. Add back the TWO round pistachio light green cheek spots from ref 2. Bright black eyes with amber rims and white glints, eyebrows as teal scale ridges, short rounded muzzle with two nostrils, small deep smiling crescent mouth cavity below the muzzle, no tongue sticking out. RICH deep crimson red satin scarf with ONE embroidered gold snowflake AT THE FRONT, two thin gold stripe rings on both sides, exactly the scarf seen in reference 2; retain the fringed scarf tail at left. The body and tapering lifted tail have the same chunky blue-green scalloped scales as references 3 and 4, with dark teal edges. Glossy 3D dimensional casual game icon, clear silhouette, cooler white balanced lighting. Preserve heart placement upper right, full cute pose upright, absolutely not top-down. Both pupils directed to the heart. Make this look like the supplied head from above had sat up and looked at the little heart. Do not copy the flat arrangement of additional references, they are the palette guides. ONE single compact cutout with a small safe transparent margin on all four sides. No frame, no loose particles or glow outside the silhouette, no text, no shadows on background. True transparent square background.
```

#### Окончательный цвет

[Готовая обложка](../public/art/game3.webp) и [её миниатюра](../src/games/previews/snake.webp). Зелёный цвет чешуи дополнительно сверили с головой, телом и хвостом в игре.

```text
Precisely retouch the FIRST image, the original cartoon game icon of a friendly little Christmas snake lifting its head to look at the smiling pink heart from the game WELOVEYOLKI. THE ONLY CHANGE IS A VERY SMALL COLOUR CORRECTION ON THE SNAKE. Please preserve its design and exact shapes.
Match the green of the other reference images that are the SAME snake in game. Reduce blue on the head and lift the green on the scales a little. We want rich JEWEL EMERALD GREEN like the second image's face seen from above (mid green #00ad60, shadows #006b41, sunlit #38db76). Keep the tail a slightly darker saturated emerald with subtle mint reflections like image 4. The overall hue of the head and jaw should be very close to HSV 151°, like #009956, and the body about 158°. Do not go into yellow-green, olive or blue-cyan. The top arches over eyes a lighter emerald. The snake has two small round lighter pistachio green cheek spots just like image 2; retain the lovely pistachio belly and cheek spots. Keep the two distinct tiny nostrils, lower jaw, the large amber rimmed pupils looking at the heart, smiling mouth, WITHOUT TONGUE sticking out of the mouth. The little happy smile is exactly the current one. Keep the exact rounded big scales like a jewel on body. Keep the festive crimson scarf with exactly ONE full embroidered golden snowflake centred on the front between the gold stripes. Keep the EXACT same pretty pink smiling heart, same position in upper right, clearly SEPARATE from the face. Absolutely do not let the nose touch the heart. Keep the same curled pose, 3/4 front view. Absolutely no new objects or loose details: only one character and its little pink smiling heart in this icon. The remaining images are only the color references. Deliberate high end, sculpted 3D casual game app illustration. One compact, beautiful, legible silhouette, centered on a square sheet, completely inside the canvas, small transparent margins on all sides. Isolated transparent background, no cast shadows outside, no lettering.
```

## Баннер WELOVEYOLKI

[Как собран баннер](BRAND.md#баннер-для-ссылки). Ёлка, игрушки, поляна, сани и персонажи взяты из игры. Знак WELOVEGAMES выделен из аватарки канала. Ниже три запроса для остальных слоёв.

### Две строки названия

У каждой строки свой слой. Для маленького размера проверили расстояния между буквами и контраст.

```text
Ultra precise geometric type specimen in BLACK on PURE WHITE. Very wide LANDSCAPE 2.2:1 sheet. ONLY TWO lines of clean typeset uppercase sans-serif letters on two straight baselines, one exact word per line. Left aligned. First line reads WELOVEYOLKI. Second line reads WELOVEGAMES. This is a polished professional sports streaming community title graphic, a sparse black and white printer's mask.
The words are:
WELOVEYOLKI
WELOVEGAMES
Use meticulous, minimal European geometric sans serif typography like Gilroy or geometric Montserrat with a perfectly circular "O". First word has a professional BOLD weight 710. Second word in MEDIUM 550 weight. Dominant clean geometric near-circular G with short horizontal bar, wide open counter in each O, a proper sloped a-frame A on the lower line, pure verticals. The most important thing is comfortable, consistent MODERATE OPEN tracking with noticeable even natural white space between letters on BOTH lines. A minimum gap of roughly 9% of the height of the letter between neighbouring letterforms. Make WELOVEYOLKI only 87% of the full sheet width on its line. Make WELOVEGAMES 91% of the full sheet width on its own line. Full cap height equal in each word. Clear whitespace for the full width between the TWO LINES. Optical kerning, never join ANY characters and no touching anywhere. No serif, no leaning, no italics. The sheet should look just like a flat digital specimen of black typeset sans text on white, no paper texture, no shadows, no colour or decorated lettering. No other marks at all, no label, no writing or letters other than these two exact words in English. Bold WELOVEYOLKI up top and Medium WELOVEGAMES underneath. Make every straight edge perfect.
```

### Сумерки слева

На фоне с домиками полупрозрачная тень помогает прочитать обе строки. Она лежит за ёлкой.

```text
A single empty TRANSPARENT cinematic black vignette overlay for the LEFT side of a winter game streamer photo. PNG RGBA. No background behind this overlay. 1.905 : 1, WIDE LANDSCAPE. Only the effect of a transparent cool near-black navy blue shadow that will darken the left half, while the right half MUST be completely empty alpha transparent. Think of one broad soft feathered area of midnight-blue colour grading fading smoothly AWAY horizontally from the left to transparent near the centre, invisible in the right half. It is not a physical object. Deep dark tinted blue (almost black) with about 76 percent opacity at the very LEFT, makes the whole left third very dark, then softly fades gradually out to ZERO opacity a bit past the middle. Fills the full height at the left edge, no margin. No opaque flat background anywhere. Organic soft vignette edge in the middle, whisper-faint dreamy snowy mist with just a hint of stardust only in shadow, very subtle. No visible borders, no stripes, no straight edge in the centre. Beautiful sophisticated fine film grain. This is a separate foreground overlay asset that casts a large shadow for white typography later. NO scenery at all, no lettering, no icons, no text or lights, no logo, no trees, no mountains, no characters, no distinct snowflakes, absolutely nothing but the transparent feathery left-hand shadow. Do NOT draw a checkerboard, true alpha on the right half is essential.
```

### Снег из-под полозьев

Шлейф продолжает линию полоза у поверхности снега.

```text
One isolated transparent cutout game VFX asset. The supplied images are our OWN GAME showing the exact art style and palette for reference. Create ONLY a single dynamic, shallow, wide plume of blue and white powder, snow dust and flying clumps of soft snow kicked up by the metal runners of a fast Christmas sled as it dashes from left to right. We are adding this to the snowfield of the village later in a layered editor. Absolutely NO sled, NO characters, NO background and NO letters, JUST the flying stream of snow. Long WIDE panorama, ALPHA on all sides. Cinematic painted Disney-like winter fairy tale light effects, soft painterly snow texture. Side view very close to the ground. It is an asymmetrical wedge shape of kicked up snow travelling backwards toward the LEFT. A narrow, straight horizontal line of compressed snowy powder at the very bottom, across ~79 percent of the total image width. A few wisps streaming rearward, partly see-through mist. A small lively splash of snow off the far LEFT end of this line sends streamers of snow curving UP towards upper LEFT (x=14% y=45%), fading into fine sparkly flakes and scattered icy clumps. Hint of tiny scattered flecks. From the middle towards the right it rapidly tapers into a very low and thin irregular line of snow being gently brushed aside on the ground, some little white crystals, glints up in the air but mostly clear alpha above this one line. Absolutely no tall waves on the right, no high blobs. No hard edge at the bottom, it blends with the ice, slight dark blue lavender contact shadow in the thinner powder. Predominantly luminous *cool blue lavender and periwinkle*, shaded soft powder in night blue #515fa8, midtone #879be6, snow crystals white and a very gentle hint of reflected warm gold. Pale blue, minimal. A few sparkling icy glints in the fine airborne powder to the LEFT. Sparse, organic, painterly, dimensional, realistic windblown movement. All snow is gently fading towards edges and onto transparent. No frame or cut-offs, generous transparent margins around all the elements. Empty background is true transparent. Only this small warm-lit spray of flying snow, no letters, no game UI, nothing else.
```
