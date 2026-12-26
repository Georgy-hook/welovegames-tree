import { Brush, Eraser, Hand, Moon, Sun, Undo2, Redo2, Trash2, Check, Pipette } from 'lucide-react'

const colors = [
  ['#152241', 'Чернила', 'Ink'],
  ['#ffffff', 'Снег', 'Snow'],
  ['#f73955', 'Вишня', 'Cherry'],
  ['#ff9440', 'Мандарин', 'Tangerine'],
  ['#ffda45', 'Золото', 'Gold'],
  ['#36c572', 'Хвоя', 'Pine'],
  ['#19cbde', 'Лёд', 'Ice'],
  ['#4070ff', 'Лазурь', 'Blue'],
  ['#9b54ed', 'Сирень', 'Lilac'],
  ['#fd78be', 'Роза', 'Rose'],
]

function Tool({ title, icon: Icon, ...rest }) {
  return (
    <button aria-label={title} title={title} {...rest}>
      <Icon aria-hidden size={19} strokeWidth={2.4} />
    </button>
  )
}

export function ToolBar({
  t,
  pad,
  ink,
  eraser,
  erase,
  dark,
  paper,
  surface,
  turning,
  turn,
  unavailable,
}) {
  return (
    <div className="paint-tools" role="group" aria-label={t('Инструменты', 'Tools')}>
      <Tool
        data-paint-brush=""
        title={t('Кисть', 'Brush')}
        icon={Brush}
        aria-pressed={!turning && !eraser}
        onClick={() => erase(false)}
      />
      <Tool
        data-paint-eraser=""
        title={t('Ластик', 'Eraser')}
        icon={Eraser}
        aria-pressed={!turning && eraser}
        onClick={() => erase(turning || !eraser)}
      />
      {surface ? (
        <Tool
          data-paint-turn=""
          aria-label={t('Рука · повернуть шарик', 'Hand · rotate ornament')}
          title={t(
            'Рука · тяни шарик. Можно крутить и правой кнопкой или с пробелом.',
            'Hand · drag to rotate. You can also right-drag or hold Space.',
          )}
          icon={Hand}
          aria-pressed={turning}
          disabled={ink.drawing || unavailable}
          onClick={() => turn(!turning)}
        />
      ) : (
        <Tool
          title={dark ? t('Светлая бумага', 'Light paper') : t('Тёмная бумага', 'Dark paper')}
          icon={dark ? Sun : Moon}
          onClick={() => paper(!dark)}
        />
      )}
      <Tool
        data-paint-undo=""
        title={t('Отменить', 'Undo') + ' (Ctrl+Z)'}
        icon={Undo2}
        disabled={ink.drawing || !ink.canUndo}
        onClick={() => pad.current.undo()}
      />
      <Tool
        data-paint-redo=""
        title={t('Вернуть', 'Redo') + ' (Ctrl+Y)'}
        icon={Redo2}
        disabled={ink.drawing || !ink.canRedo}
        onClick={() => pad.current.redo()}
      />
      <Tool
        data-paint-clear=""
        title={t('Очистить холст', 'Clear canvas')}
        icon={Trash2}
        disabled={ink.drawing || !ink.image}
        onClick={() => pad.current.clear()}
      />
    </div>
  )
}

export function Palette({ color, pick, t }) {
  const custom = t('Выбрать свой цвет', 'Choose a custom color')
  return (
    <div className="paint-palette" role="group" aria-label={t('Цвет кисти', 'Brush color')}>
      {colors.map(([value, ru, en]) => (
        <button
          key={value}
          title={t(ru, en)}
          aria-label={t(ru, en)}
          style={{ '--swatch': value }}
          aria-pressed={color === value}
          onClick={() => pick(value)}
        >
          {color === value && <Check size={16} strokeWidth={3.5} aria-hidden />}
        </button>
      ))}
      <label
        title={custom}
        style={{ '--swatch': color }}
        data-custom={!colors.some(([v]) => v === color) || undefined}
      >
        <Pipette size={17} strokeWidth={2.6} aria-hidden />
        <input type="color" aria-label={custom} value={color} onChange={(e) => pick(e.target.value)} />
      </label>
    </div>
  )
}

export function BrushSize({ t, size, resize, eraser }) {
  const Icon = eraser ? Eraser : Brush
  const caption = eraser ? t('Ластик', 'Eraser') : t('Кисть', 'Brush')
  return (
    <label className="paint-size">
      <Icon role="img" aria-label={caption} size={18} strokeWidth={2.4} />
      <input
        type="range"
        min="4"
        max="64"
        value={size}
        aria-label={t('Толщина', 'Size') + ' · ' + caption}
        onChange={(e) => resize(Number(e.target.value))}
      />
      <span>{size}</span>
    </label>
  )
}
