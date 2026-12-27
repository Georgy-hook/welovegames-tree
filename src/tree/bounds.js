// A growth marker needs the final branch position even on the first
// frame of the size animation.
export function plantedBounds(plant) {
  if (!plant?.hasAttribute('data-growing')) return plant?.getBoundingClientRect()
  const view = plant.parentElement.getBoundingClientRect()
  const height = view.height * Number(plant.style.getPropertyValue('--size'))
  const width = height * 0.8
  const top = view.top + (view.height * parseFloat(plant.style.top)) / 100
  return new DOMRect(view.left + (view.width - width) / 2, top, width, height)
}
