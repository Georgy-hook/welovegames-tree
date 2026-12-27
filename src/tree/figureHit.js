// In close-up a visitor's row stays behind the near branches and gifts.
// A transparent part of the tree or the camera surface can otherwise
// block every visible figurine. Use native shape + hit slop underneath,
// without moving the snow row in front of the fir, or cloning any buttons.
export function exposedFigure(view, e) {
  if (
    !view.hasAttribute('data-detail') ||
    !view.hasAttribute('data-figurines') ||
    view.matches('[inert],[data-placing],[data-dragging]')
  )
    return
  const plant = view.querySelector('.plant')
  if (e.target !== view && e.target !== plant) return
  const button = document
    .elementsFromPoint(e.clientX, e.clientY)
    .find((el) => el.matches('.figure-field:not([inert]) > [data-figure]'))
  if (!button || button.parentElement.parentElement !== view.parentElement) return
  if (e.target === plant && plant.coversScene?.(e.clientX, e.clientY) !== false) return
  return button
}
