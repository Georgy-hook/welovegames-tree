# Свет на поляне

Источник света привязан к панораме. Днём солнце греет правый край кроны. Ночью тот же край ловит холодный лунный свет. Слева тёплые окна подсвечивают передний план. Снег отражает свет снизу. Направления, цвета и плотность теней заданы в [fieldLight.js](../src/fieldLight.js).

## Что учитывает игра

- В [firLights.js](../src/tree/firLights.js) направление света учитывает наклон снежной плоскости. В мастерской росписи и на ветках стекло освещается одинаково. Ближние тени от шариков на хвое рассчитываются отдельно со стороны окон.
- [needles.js](../src/tree/needles.js) учитывает наклон побегов, укрытие верхними ветками, снег и свет лампочек. На одну ветку приходится максимум одна лампочка. Её цвет и расстояние от ствола хранятся вместе с данными ветки. Эти значения не меняют глубину в местах крепления игрушек.
- [shadePass.js](../src/tree/shadePass.js) использует карту глубины ёлки и подарков для проекции на снег. Дальние ветки дают более мягкие края. Копия проекции 480 × 144 обновляется асинхронно. В очереди остаётся только последний запрос. При приближении камеры и росте дерева положение проекции следует за стволом. При потере WebGL остаётся контактная тень.
- [paradeShadows.js](../src/parade/paradeShadows.js) проецирует силуэт текущего кадра сценки. Подпрыгнувший персонаж отрывается от тени. Бегущие персонажи и керамика темнеют под кроной. Для этого игра читает сохранённую проекцию у ног. Эти тени приближённые, скрытая от зрителя сторона объекта в них не видна.
- У граммофона собственная тень от модели на снегу. У фигурок в покое используются [дневные](../public/tree/figurines/day/) и [ночные](../public/tree/figurines/night/) снимки из того же 3D-рендера, который работает при повороте. После замены моделей или изменения их света обновите снимки командой `node scripts/figurine-prints.mjs --field`.

## Проверка

`npm run test:field-light` собирает игру и проверяет освещение на ПК и в мобильной эмуляции Chromium. В проверку входят смена темы и ёлки, изменение масштаба, рост дерева, поворот керамики, цвет ламп и глубина мест крепления. Для проверки движения персонажей после сборки выполните `node scripts/winter-camera.mjs`.

## Лучи

[Маска лучей](../src/tree/shafts.webp) создана встроенным ImageGen. [Стили](../src/tree/field-light.css) совмещают её с солнцем и луной, выбирают оттенок и яркость для каждого времени суток. На узком экране источник остаётся за границей панорамы. Если браузер не поддерживает маску по яркости, этот слой пропускается.

### Точный запрос к ImageGen

> Use case: optical effect plate for a 16:9 winter video game. Create only the light, a beautiful single set of soft neutral white atmospheric sunshafts on pure black, for additive screen blending. Camera looking toward a hidden light source high on the RIGHT. The precise vanishing point is at 76 percent of the width and 12 percent of the height of the canvas. A fan of delicate beams streams diagonally DOWN AND TO THE LEFT from that one high point through a thin veil of winter mist towards the central clearing, ending softly at about 80 percent frame height. Hand-painted cinematic soft volume light, irregular subtle alternating widths and gaps, 4 or 5 clear, sweeping, feather-edged shafts and a few filaments. Bright enough to read as real rays. Velvety gradients, very subtle natural atmospheric texture, luminous pearly white, monochrome. Taper gently into black on every edge. Negative space must be pure black. No sun disc, no moon, no starburst, no lens flare, no geometric triangles, no lasers, no distinct particles, no set, no sky, no trees, no ground or objects, no illustration of a light fixture, no borders, text or watermark. Wide horizontal 16:9 landscape framing, black field.
