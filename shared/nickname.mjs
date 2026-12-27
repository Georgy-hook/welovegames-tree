export const NICK_MIN = 2
export const NICK_MAX = 16

const normalize = (value) => value.normalize('NFKC').trim().replace(/\s+/gu, ' ')

// Keep chat and display names on the same Unicode rules. Joiners belong
// inside emoji sequences only. Reject invisible-only text and bidi controls.
export function playerText(value) {
  const normalized = normalize(value)
  const visible = normalized.replace(
    /(?<=\p{Extended_Pictographic}[\uFE0F\p{Emoji_Modifier}]?)\u200D(?=\p{Extended_Pictographic})/gu,
    '',
  )
  const valid =
    !/[\p{Cc}\p{Cs}\p{Cf}]/u.test(visible) &&
    /[^\s\p{M}\p{Default_Ignorable_Code_Point}\u2800]/u.test(normalized)
  return { normalized, length: [...normalized].length, valid }
}

export function nicknameInfo(value, savedName = '') {
  const { normalized, length, valid } = playerText(value)
  // An existing Twitch or legacy display name may exceed the new limit.
  // Preserve its exact spelling when an older client submits it with a photo.
  const unchanged = !!savedName && (value === savedName || normalized === normalize(savedName))
  return {
    normalized: unchanged ? savedName : normalized,
    length,
    unchanged,
    valid: unchanged || (valid && length >= NICK_MIN && length <= NICK_MAX),
  }
}

let segmenter
export function limitNickname(value, savedName = '', previous = savedName) {
  if (value === savedName) return value
  const normalized = normalize(value)
  const length = [...normalized].length
  // Keep the original input and caret while typing, including a space
  // before the next word. Let legacy names be shortened one key at a time.
  if (length <= NICK_MAX) return value
  const before = normalize(previous)
  // Backspacing through an old nickname must not delete all its trailing
  // characters. A paste over the entire name is a new name, not a deletion.
  let start = 0
  while (start < previous.length && previous[start] === value[start]) start++
  const beforeLength = [...before].length
  if (beforeLength > NICK_MAX && value.length < previous.length && previous.endsWith(value.slice(start)))
    return value
  // At the limit, an insertion must not silently shave off the last letter.
  if (beforeLength >= NICK_MAX && value.endsWith(previous.slice(start))) return previous
  if (!Intl.Segmenter) return previous
  // Charge code points just like the server, but never cut a joined emoji in half.
  segmenter ??= new Intl.Segmenter(undefined, { granularity: 'grapheme' })
  let room = NICK_MAX
  for (const { index, segment } of segmenter.segment(normalized)) {
    room -= [...segment].length
    if (room < 0) return normalized.slice(0, index).trimEnd()
  }
  return normalized
}
