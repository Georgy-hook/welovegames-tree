import { expect } from '@playwright/test'

// Start both fingers on the rendered tree. Chromium dispatches real pointer
// events, including capture, cancellation and any compatibility click.
export async function pinchTree(page, spread = true, radii = [12, 24, 44, 64, 84]) {
  const view = page.locator('.view')
  const plant = view.locator('.plant')
  await expect(plant).toBeVisible()
  const box = await view.boundingBox()
  const tree = await plant.boundingBox()
  const x = box.x + box.width / 2
  const y = Math.max(box.y + 12, Math.min(box.y + box.height - 12, tree.y + tree.height / 2))
  const scale = await page.evaluate(() => visualViewport.scale)
  const session = await page.context().newCDPSession(page)
  try {
    const steps = spread ? radii : [...radii].reverse()
    for (const [index, radius] of steps.entries()) {
      await session.send('Input.dispatchTouchEvent', {
        type: index ? 'touchMove' : 'touchStart',
        touchPoints: [
          { id: 1, x: x - radius, y },
          { id: 2, x: x + radius, y },
        ],
      })
    }
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  } finally {
    await session.detach()
  }
  expect(await page.evaluate(() => visualViewport.scale)).toBeCloseTo(scale, 3)
  if (spread) await expect(view).toHaveAttribute('data-detail')
  else await expect(view).not.toHaveAttribute('data-detail')
}
