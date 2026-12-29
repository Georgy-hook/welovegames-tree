import { rulesFor } from '../../shared/arcade.mjs'
import { roundProgress } from './arcadeProgress.js'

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
          t(`Найдите 8 пар за ${seconds} с. `, `Match 8 pairs in ${seconds}s. `) +
            (medal
              ? t(`У вас ${moves} ходов.`, `You have ${moves} moves.`)
              : t(
                  'Значок глаза появится на картах, которые вы уже видели.',
                  'An eye marks cards you’ve already seen.',
                )),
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
            'Попадите первым! Жмите на цель или цифру 1\u2060–\u20609. На каждую из 12 целей один бросок.',
            'Hit the target first. Tap it or press its number (1\u2060–\u20609). You get one throw per target, 12 in total.',
          ),
        ],
        [
          'snowball',
          t(
            'Во время поиска можно размяться. Мишень меняет клетку. После 3 попаданий подряд покажем, где ждать следующую.',
            'Warm up while you wait. Targets never repeat back to back. Hit 3 in a row to see where to aim next.',
          ),
        ],
        [
          'coin',
          t(
            'По 2 монеты за попадание и ещё 8 за победу.',
            'Earn 2 coins per hit and 8 more for a win.',
          ) +
            (medal
              ? t(' Для медали выиграйте с 8+ попаданиями.', ' Win with 8 or more hits to earn a medal.')
              : ''),
        ],
      ]
    case 'snake':
      return [
        [
          'snake-head',
          t(
            `Соберите 10 смайликов за ${seconds} с. Свайп, стрелки или WASD. Края поля соединены.`,
            `Collect 10 emotes in ${seconds}s. Swipe or use arrows or WASD. Cross an edge to wrap around.`,
          ),
        ],
        [
          'shield',
          t(
            'Щит на 32 шага спасёт от одного укуса.',
            'A shield saves you from one tail bite within 32 steps.',
          ),
        ],
        ['snow', t('Замедление на 16 шагов.', 'A snowflake slows you down for 16 steps.')],
        ['leaf', t('Лист убирает до трёх звеньев хвоста.', 'A leaf trims up to three tail segments.')],
        [
          'coin',
          t(
            'По 3 монеты, каждый третий даёт 5. Для серии успейте за 12 шагов, пока горит фитиль.',
            '3 coins each, 5 for every third. Beat the 12-step fuse to keep your streak.',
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
            'Зажмите группу, чтобы увидеть очки. Смайлик в рамке даёт ×2. Группа от 6 удвоит следующий ход.',
            'Hold a group to preview its score. The featured emote scores double. Clear 6 or more to double the next move.',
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
            `Зажгите 3 гирлянды WELOVEGAMES за ${seconds}\u00a0с. Лампы переключаются крестом.`,
            `Light 3 strings for WELOVEGAMES in ${seconds}s. A tap flips a lamp and its 4 neighbors.`,
          ),
        ],
        [
          'find',
          medal
            ? t(
                'Одна подсказка на поле. Ещё одна за первую серию из 3 точных ходов.',
                'One hint per board. Your first streak of 3 earns one more.',
              )
            : t(
                'Подсказка вернётся через 8 с или за 3 точных хода подряд.',
                'Hints return after 8s or 3 good moves in a row.',
              ),
        ],
        [
          'bolt',
          t(
            'Проба двух ходов — жест между лампами или P + стрелки. N — совет, R — возврат.',
            'Drag between lamps or use P + arrows to preview two moves. N for a hint, R to restore.',
          ),
        ],
        [
          'coin',
          t(
            '30 монет за 3 поля. Время вышло? Учтём лучший результат.',
            'Clear all 3 for 30 coins. Out of time? Your best progress counts.',
          ),
        ],
      ]
    case 'catch':
      return [
        [
          'arc-sled',
          t(
            `Поймайте ${goal} из ${gifts} за ${seconds} с. Свайп, касание, ← →, A/D или 1–5.`,
            `Catch ${goal} of ${gifts} in ${seconds}s. Tap, drag or press ← →, A/D or 1–5.`,
          ),
        ],
        [
          'coin',
          t(
            'Монета за 1‑й, 3‑й, 5‑й… Ещё одна за 4 подряд. До 32.',
            '1 coin for gifts 1, 3, 5… +1 for 4 in a row. Max 32.',
          ),
        ],
        [
          'snowball',
          t(
            'Снежок прерывает серию и отнимает монету. Каждые 4 подарка защищают одну.',
            'Snowballs end streaks and cost 1 coin. Every 4 gifts protect 1 coin.',
          ),
        ],
        [
          'shield',
          t(
            'Щит от снежков на 3 волны. Сани ловят и рядом.',
            'Shields block hits and extend reach for 3 waves.',
          ),
        ],
        [
          'present-duck',
          t(
            'Хотите утку? До старта отправьте wlgNyduck в чат.',
            'For a duck, send wlgNyduck in chat before playing.',
          ),
        ],
      ]
  }
}

function ending(n, one, few, many) {
  if (n % 100 >= 11 && n % 100 <= 14) return many
  const digit = n % 10
  return digit === 1 ? one : digit > 1 && digit < 5 ? few : many
}

// The last screen explains one useful move without asking the player to
// read the whole guide. A draw needs a lead, not just another target.
export function retryTip(g, t) {
  if (!['crash', 'loss', 'timeout', 'draw'].includes(g.result)) return ''
  const left = roundProgress(g)?.left
  switch (g.kind) {
    case 'memory':
      return t(
        `${left === 1 ? 'Осталась' : 'Осталось'} ${left} ${ending(left, 'пара', 'пары', 'пар')}. Две пары подряд дают подсказку.`,
        `${left} ${left === 1 ? 'pair' : 'pairs'} left. Match two in a row for a hint.`,
      )
    case 'snake':
      return g.result === 'crash'
        ? t(
            `До цели ещё ${left}. Красная стрелка предупреждает об укусе.`,
            `${left} to go. A red arrow warns of a tail bite.`,
          )
        : t(
            `До цели ещё ${left}. Срежьте путь через край поля.`,
            `${left} to go. Take a shortcut through the edge.`,
          )
    case 'snow':
      return g.medal && left
        ? t(
            `До медали не хватило ${left} ${ending(left, 'попадания', 'попаданий', 'попаданий')}. Цель можно выбрать цифрой от 1 до 9.`,
            `${left} more ${left === 1 ? 'hit' : 'hits'} for a medal. Press 1–9 to aim.`,
          )
        : t('Бросок только один. Дождитесь мишени.', 'One throw per target. Wait for the bullseye.')
    case 'match':
      return t(
        `Не хватило ${left} ${ending(left, 'очка', 'очков', 'очков')}. Зажмите группу, чтобы увидеть очки.`,
        `${left} ${left === 1 ? 'point' : 'points'} short. Hold a group to check its score.`,
      )
    case 'lights':
      return t(
        `Осталось ${left} ${left === 1 ? 'поле' : 'поля'}. Проведите между лампами, чтобы проверить два хода.`,
        `${left} ${left === 1 ? 'board' : 'boards'} left. Drag between lamps to try two moves for free.`,
      )
    case 'catch':
      return t(
        `Не хватило ${left} ${ending(left, 'подарка', 'подарков', 'подарков')}. Со щитом сани ловят и на соседних полосах.`,
        `${left} ${left === 1 ? 'gift' : 'gifts'} short. A shield also catches gifts in adjacent lanes.`,
      )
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
      return t(
        'Ставки и казино — в сугроб! Одна цель, один бросок.',
        'Bury those betting ads in snow! One throw per target.',
      )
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
        'Ловите смайлики, GG, додо и пиццу. Щит ловит и по бокам.',
        'Catch emotes, GG, dodos and pizza. A shield covers both sides.',
      )
  }
}
