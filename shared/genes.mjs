import { crownFor } from '../src/tree/stages.js'

export const GRAFT_LIMIT = 3
export const GENE_VIAL_LIMIT = 30
export const GENE_SEND_LIMIT = 30
export const FRIEND_LIMIT = 100
export const TRAITS = ['all', 'color', 'crown', 'species', 'tips']
// The order doubles as the compact roster's wire format. Only append new shapes.
export const CROWN_IDS = ['spire', 'classic', 'bell', 'oval', 'cascade', 'lantern', 'cushion', 'pagoda']
const tips = ['frost', 'amber', 'ruby']

// Older saves can prove just one graft from their second needle colour.
export function graftCount(tree) {
  return tree.grafts ?? (tree.secondary ? 1 : 0)
}

// Freeze the phenotype when filling the syringe. A first graft reveals the donor's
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
  // Leave unavailable traits alone on legacy donors.
  if (include('crown') && crown) next.crown = crown
  if (include('tips') && tips) next.tips = tips
  return next
}

// Attribute only what actually changed. A combined graft can inherit just
// one new trait and must not take credit for an earlier donor's work.
export function graftChanges(recipient, donor, trait = 'all') {
  const result = hybrid(recipient, donor, trait)
  const changes = []
  if ((recipient.secondary ?? null) !== (result.secondary ?? null)) changes.push('color')
  if (recipient.species !== result.species) changes.push('species')
  if ((recipient.crown ?? crownFor(recipient).id) !== (result.crown ?? crownFor(result).id))
    changes.push('crown')
  if (recipient.tips !== result.tips) changes.push('tips')
  return changes
}

export function graftStatus(recipient, donor, trait) {
  if (graftCount(recipient) >= GRAFT_LIMIT) return 'GRAFT_FULL'
  if (!graftChanges(recipient, donor, trait).length) return 'GRAFT_SAME'
}

// Older saves know only which option was selected. Modern combined grafts
// store changed keys as a flat string for the incremental profile protocol.
export function inheritedKeys(entry) {
  return entry.trait !== 'all' ? [entry.trait] : (entry.changed?.split(',') ?? TRAITS.slice(1))
}

export function latestDonors(history) {
  const current = new Map()
  for (const entry of history) for (const key of inheritedKeys(entry)) current.set(key, entry.id)
  return current
}

// The action already identifies the vial and the selected trait.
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
