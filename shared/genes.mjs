import { crownFor } from '../src/tree/stages.js'

export const GRAFT_LIMIT = 3
export const TRAITS = ['all', 'color', 'crown', 'species', 'tips']
// The order doubles as the compact roster's wire format. Only append new shapes.
export const CROWN_IDS = ['spire', 'classic', 'bell', 'oval', 'cascade', 'lantern', 'cushion', 'pagoda']
const tips = ['frost', 'amber', 'ruby']

// Older saves can prove just one graft from their second needle colour.
export function graftCount(tree) {
  return tree.grafts ?? (tree.secondary ? 1 : 0)
}

// Freeze the phenotype at offer time. A first graft reveals the donor's
// latent needle tips, which can then pass through later generations.
export function donorTraits(tree) {
  const { color, species } = tree
  const crown = tree.crown ?? (tree.seed != null ? crownFor(tree).id : undefined)
  const tip = tree.tips ?? (tree.seed != null ? tips[tree.seed % tips.length] : undefined)
  return { color, species, crown, tips: tip }
}

export function hybrid(recipient, donor, trait = 'all') {
  const { species, color, crown, tips } = donorTraits(donor)
  const next = { ...recipient, grafts: graftCount(recipient) + 1 }
  const include = (key) => trait === 'all' || trait === key
  if (include('species')) next.species = species
  if (include('color')) next.secondary = recipient.color === color ? null : color
  // Older offers have no saved crown or tips. Keep the agreed appearance.
  if (include('crown') && crown) next.crown = crown
  if (include('tips') && tips) next.tips = tips
  return next
}

export function graftStatus(recipient, donor, trait) {
  if (graftCount(recipient) >= GRAFT_LIMIT) return 'GRAFT_FULL'
  const result = hybrid(recipient, donor, trait)
  if (
    recipient.species === result.species &&
    recipient.secondary === result.secondary &&
    recipient.tips === result.tips &&
    (recipient.crown ?? crownFor(recipient).id) === (result.crown ?? crownFor(result).id)
  )
    return 'GRAFT_SAME'
}

// A changed price, offer id or recipient id is already covered by the action.
// Compare the visible traits only, so watering, votes and ornaments cannot
// invalidate an otherwise unchanged preview.
export function graftPreview(recipient, donor, trait) {
  const result = hybrid(recipient, donor, trait)
  return JSON.stringify([
    recipient.color,
    recipient.secondary,
    recipient.species,
    recipient.crown,
    recipient.tips,
    result.secondary,
    result.species,
    result.crown,
    result.tips,
    result.grafts,
  ])
}
