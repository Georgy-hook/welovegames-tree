// Horizontal release speed in CSS pixels/ms. The glass follows the same
// angular scale used during the drag. Limit a throw to less than half a
// revolution so its shortest arc always matches the last wrist movement.
export function spinFromSwipe(velocity, degreesPerPixel) {
  const speed = Math.abs(velocity) - 0.1
  if (!(speed > 0) || !(degreesPerPixel > 0) || !Number.isFinite(speed * degreesPerPixel)) return null
  const strength = Math.tanh(speed * degreesPerPixel)
  const duration = Math.round(160 + 440 * strength)
  // The initial slope of ease-out quart is 4. Integrate the starting
  // angular speed so even a short flick comes smoothly to rest.
  const travel = Math.round((0.98 * strength * duration) / 4)
  if (travel < 2) return null
  const sign = Math.sign(velocity)
  return {
    duration,
    travel: sign * travel,
    // Positive rotation about the hook moves the bottom to the left.
    swing: -sign * (0.18 + 0.59 * strength),
  }
}
