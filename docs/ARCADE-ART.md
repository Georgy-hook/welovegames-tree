# Иллюстрации для мини-игр WELOVEYOLKI

Пять отдельных иллюстраций созданы во встроенном режиме Image Gen. У лампы, саней и двух обложек прозрачный фон. Долина заполняет поле. На экране браузер меняет положение готовых спрайтов, яркость ламп и подсветку клеток. Надписи, номера и управление остаются элементами интерфейса на выбранном языке.

В проект входят итоговые файлы WebP. Команда `node scripts/arcade-images.mjs` экспортирует уменьшенные копии из готовых изображений для первого показа меню. Полноразмерные обложки заменяют превью по мере загрузки. Эта же команда готовит уменьшенные копии значков для правил, льда и 18 игровых спрайтов в [public/arcade](../public/arcade). Размеры перечислены в [spriteSizes.js](../src/games/spriteSizes.js). Для монеты используется исходный значок панели.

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

## Обложка «Гирлянды»

[public/art/game5.webp](../public/art/game5.webp)

```text
Use case: stylized-concept
Asset type: Beautiful original match puzzle game cover icon for a Christmas mini-game menu, centered isolated on true transparent alpha.
One small casually tied strand of exactly THREE incandescent Christmas fairy lights. A chubby glowing gold-orange bulb hanging in the front center with a slightly smaller turquoise bulb tilted left, and a hot coral red bulb tilted right. Turned teal metal sockets clasped by thick warm gold rings. They are all connected at their tops by a curved short strand of deep pine green wire gathered into a loose loop, with a bright scarlet ribbon bow tying the wire at top. Well balanced compact near-square silhouette. Soft radiant point of light and one tiny white hot star glint INSIDE each of the colored glass drops. Visually readable at 72 pixels.
Style: highly polished cozy hand painted gouache and airbrush winter storybook casual game icon, bold and very saturated colors, soft 3D rounded chunky shapes, highlights, deep indigo clean ink outline, crisp and very expressive like a cute toy. Warm light stays on the glass.
Constraints: Full silhouette entirely inside square frame with only 6% empty margin around. Genuine transparent background outside ALL objects. No words, no faces, no border box, no panel, no background, no environment, no shadow plane or halo, no hands. No other objects.
```

## Обложка «Лови подарки»

[public/art/game6.webp](../public/art/game6.webp)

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
