import { rulesFor } from '../../shared/arcade.mjs'

export function title(kind, t) {
  return {
    memory: t('Найди пару', 'Matching pairs'),
    snow: t('Снежки', 'Snowball duel'),
    snake: t('Змейка', 'Snake'),
    match: t('Смайлопад', 'Emote rush'),
    lights: t('Гирлянда', 'Light it up'),
    catch: t('Лови подарки', 'Gift catch'),
  }[kind]
}

export function mission(kind, medal, t) {
  const { seconds, goal, moves, gifts } = rulesFor(kind, medal)
  const time = t(seconds + ' с', seconds + 's')
  switch (kind) {
    case 'memory':
      return medal
        ? t('8 пар · ' + moves + ' ходов', '8 pairs · ' + moves + ' moves')
        : t('8 пар · ', '8 pairs · ') + time
    case 'snow':
      return medal
        ? t('Победа · 8+ из 12', 'Win · 8+ of 12')
        : t('Дуэль · 12 целей', 'Duel · 12 targets')
    case 'snake':
      return t('10 смайликов · ', '10 emotes · ') + time
    case 'match':
      return t(goal + ' очка · ' + moves + ' ходов', goal + ' pts · ' + moves + ' moves')
    case 'lights':
      return t('3 поля · ', '3 boards · ') + time
    case 'catch':
      return t(`${goal} из ${gifts} · `, `${goal} of ${gifts} · `) + time
  }
}

export function howTo(kind, medal, t) {
  const { seconds, goal, moves, gifts } = rulesFor(kind, medal)
  switch (kind) {
    case 'memory':
      return [
        [
          'card',
          t(
            `Откройте 8 пар за ${seconds} с. У каждой карты есть двойник.`,
            `Match 8 pairs in ${seconds}s. Flip two cards at a time.`,
          ) + (medal ? t(` У вас ${moves} попыток.`, ` You have ${moves} tries.`) : ''),
        ],
        [
          'find',
          t(
            'Две пары подряд дают подсказку раз за игру. Откройте карту, нажмите H или «Показать пару» и выберите двойника.',
            'Two matches in a row earn the round’s only hint. Flip a card, press H or tap “Show match” and pick its twin.',
          ),
        ],
        [
          'coin',
          t(
            'Все 8 пар принесут 30 монет. Если найдёте меньше, получите по 2 за пару.',
            'All 8 pairs pay 30 coins. Otherwise you earn 2 per pair.',
          ),
        ],
      ]
    case 'snow':
      return [
        [
          'target',
          t(
            'Попадите раньше соперника. Жмите на цель или её номер (1–9). Всего 12 целей, по броску на каждую.',
            'Hit the target first. Tap it or press its number (1–9). You get one throw per target, 12 in total.',
          ),
        ],
        [
          'snowball',
          t(
            'После 3 попаданий подряд увидите ряд следующей цели. Бот вступит в игру через 8 с поиска.',
            'Hit three in a row to see which row comes next. A bot joins after 8s if no player is available.',
          ),
        ],
        [
          'coin',
          t(
            'По 2 монеты за попадание и ещё 8 за победу.',
            'Earn 2 coins per hit and 8 more for a win.',
          ) +
            (medal
              ? t(
                  ' Для медали победите с 8 попаданиями или больше.',
                  ' Win with 8 or more hits to earn a medal.',
                )
              : ''),
        ],
      ]
    case 'snake':
      return [
        [
          'snake-head',
          t(
            `Соберите 10 смайликов за ${seconds} с. Поворачивайте свайпом, стрелками или WASD. Можно пройти сквозь край поля.`,
            `Collect 10 emotes in ${seconds}s. Swipe or use arrows or WASD. Cross an edge to wrap around.`,
          ),
        ],
        [
          'shield',
          t(
            'Щит спасёт от одного укуса за хвост в течение 32 шагов.',
            'A shield saves you from one tail bite within 32 steps.',
          ),
        ],
        [
          'snow',
          t('Снежинка замедляет змейку на 16 шагов.', 'A snowflake slows you down for 16 steps.'),
        ],
        ['leaf', t('Лист убирает до трёх звеньев хвоста.', 'A leaf trims up to three tail segments.')],
        [
          'coin',
          t(
            'Смайлик приносит 3 монеты. Каждый третий блестит и даёт 5.',
            'An emote pays 3 coins. Every third one sparkles and pays 5.',
          ),
        ],
      ]
    case 'match':
      return [
        [
          'game4',
          t(
            `Наберите ${goal} очка за ${moves} ходов и ${seconds} с. Выбирайте от 3 одинаковых смайликов, соседних по стороне.`,
            `Score ${goal} points in ${moves} moves within ${seconds}s. Tap groups of 3 or more matching emotes. Diagonals don’t count.`,
          ),
        ],
        [
          'bolt',
          t(
            'Смайлик в рамке даёт двойные очки. Группа от 6 удвоит и следующий ход.',
            'The featured emote scores double. Clear 6 or more to double any group next turn.',
          ),
        ],
        [
          'coin',
          t(
            'За победу получите 30 монет. Иначе по монете за каждые 3 очка, до 24.',
            'Win for 30 coins. Otherwise earn 1 per 3 points, up to 24.',
          ),
        ],
      ]
    case 'lights':
      return [
        [
          'arc-lamp',
          t(
            `Зажгите 3 поля за ${seconds} с. Нажатие переключает лампу и соседей по сторонам.`,
            `Light three boards in ${seconds}s. Tap a lamp to toggle it and its neighbors above, below, left and right.`,
          ),
        ],
        [
          'find',
          medal
            ? t(
                'По подсказке на поле. Первые 3 точных хода подряд дадут ещё одну.',
                'One hint per board. Your first three good moves in a row earn a spare hint.',
              )
            : t(
                'Подсказка вернётся через 8 с или за 3 точных хода подряд.',
                'Hints recharge in 8 seconds, or instantly after three good moves in a row.',
              ),
        ],
        [
          'bolt',
          t(
            'H даст совет. R вернёт лучшую позицию. «До цели» — минимум ходов до решения.',
            'H suggests a move. R restores your best position on this board. “To go” is the fewest moves left.',
          ),
        ],
        [
          'coin',
          t(
            'Все поля принесут 30 монет. Не успели? Учтём лучший результат.',
            'All three boards pay 30 coins. If time runs out, your best progress counts.',
          ),
        ],
      ]
    case 'catch':
      return [
        [
          'arc-sled',
          t(
            `Поймайте ${goal} из ${gifts} за ${seconds} с. Ведите сани пальцем, нажмите на полосу или ← →. После касания сразу двигайтесь дальше.`,
            `Catch ${goal} of ${gifts} gifts in ${seconds}s. Tap, drag or use ← → or A/D. Move on as soon as the gift touches the sled.`,
          ),
        ],
        [
          'coin',
          t(
            'Монета за каждый нечётный подарок. Ещё одна за каждые 4 подряд. Всего до 32 монет.',
            'Get 1 coin for gifts 1, 3, 5 and so on. Every 4 in a row add 1 coin. Up to 32 per round.',
          ),
        ],
        [
          'snowball',
          t(
            'Снежок сбивает серию и отнимает монету. За 4 подарка одна монета защищена.',
            'A snowball breaks the streak and costs 1 coin. Every 4 gifts secure one coin until the finish.',
          ),
        ],
        [
          'shield',
          t(
            'Щит ловит и на соседних полосах. Снежки не страшны 3 волны.',
            'A shield blocks snowballs and catches gifts in adjacent lanes for three waves.',
          ),
        ],
      ]
  }
}

// A single rule worth knowing before the first move, even if the player
// skipped the guide. Keep these short enough for a phone held sideways.
export function firstMove(kind, t) {
  switch (kind) {
    case 'memory':
      return t(
        'Две пары подряд дают подсказку. Она одна на всю игру.',
        'Find two pairs in a row to earn the round’s only hint.',
      )
    case 'snow':
      return t('На одну мишень даётся один бросок.', 'You get one throw per target.')
    case 'snake':
      return t(
        'За краем поля змейка появится с другой стороны.',
        'Cross an edge to come out on the opposite side.',
      )
    case 'match':
      return t(
        'Уберите сразу 6 смайликов, чтобы удвоить очки за следующий ход.',
        'Clear 6 emotes to double your next move.',
      )
    case 'lights':
      return t(
        'Нажатие меняет свет у лампы и её соседей по сторонам.',
        'Tap a lamp to switch it and its neighbors. Diagonals stay the same.',
      )
    case 'catch':
      return t(
        'Ловите подарки. Щит поможет достать их и на соседних полосах.',
        'Catch gifts. A shield lets you reach the next lane on either side.',
      )
  }
}
