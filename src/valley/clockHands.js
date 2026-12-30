import { Matrix4 } from 'three'

// Both hands are modelled in the tower's frame at 12:00. Rotate around
// the spindle, then copy to the four facades, then place the whole clock.
export function setClock(batches, minute) {
  const body = batches.get('Clocktower')
  const tower = new Matrix4()
  body.getMatrixAt(0, tower)
  const pin = new Matrix4().makeTranslation(0, 4.44, 0)
  const local = new Matrix4()
  const turn = new Matrix4()
  const placed = new Matrix4()
  for (const [name, period] of [
    ['HourHand', 720],
    ['MinuteHand', 60],
  ]) {
    const hands = batches.get(name)
    if (!hands) continue // allow an older, still cached set of cottages
    hands.count = 4
    local
      .copy(pin)
      .multiply(turn.makeRotationZ((-2 * Math.PI * minute) / period))
      .multiply(turn.makeTranslation(0, -4.44, 0))
    for (let i = 0; i < 4; i++) {
      placed
        .copy(tower)
        .multiply(turn.makeRotationY(Math.PI * 0.5 * i))
        .multiply(local)
      hands.setMatrixAt(i, placed)
    }
    hands.frustumCulled = false
    hands.instanceMatrix.needsUpdate = true
  }
}
