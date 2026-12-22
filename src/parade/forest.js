import { star, hide, lantern } from './fox.js'
import { hurdles, leaf } from './rabbit.js'
import { juggle, mail, tower, bells, race, avalanche } from './performers.js'

const acts = {
  'rabbit-hurdles': [hurdles, ['packed-snow']],
  'rabbit-leaf': [leaf, ['leaf']],
  'elf-juggle': [juggle, ['toy1', 'toy2', 'toy3']],
  'elf-mail': [mail, ['mail']],
  'elf-gifts': [tower, ['gift', 'box']],
  'penguin-bells': [bells, ['bell']],
  'penguin-race': [race, ['rabbit']],
  'penguin-avalanche': [avalanche, ['packed-snow']],
  'fox-star': [star, ['top-gold']],
  'fox-hide': [hide, ['snow-friend']],
  'fox-lantern': [lantern, ['top-gold']],
}

export const forest = Object.fromEntries(Object.entries(acts).map(([id, [, props]]) => [id, props]))

export function playForest(stage) {
  const [play, props] = acts[stage.id]
  play(stage, props)
}
