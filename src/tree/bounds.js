// Observers for the presents, visitors and gramophone need the destination
// layout, not a smaller transformed box on the first frame of the animation.
export function plantedBounds(plant) {
  if (!plant?.hasAttribute('data-growing')) return plant?.getBoundingClientRect()
  const view = plant.parentElement.getBoundingClientRect()
  const height = view.height * Number(plant.style.getPropertyValue('--size'))
  const width = height * 0.8
  const bottom = view.bottom - (view.height * parseFloat(plant.style.getPropertyValue('--raised'))) / 100
  return new DOMRect(view.left + (view.width - width) / 2, bottom - height, width, height)
}
