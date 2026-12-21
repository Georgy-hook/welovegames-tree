export const clamp = (x) => Math.min(1, Math.max(0, x))
export const mix = (a, b, x) => a + (b - a) * x
export function ease(x) {
  const t = clamp(x)
  return t * t * (3 - 2 * t)
}
export const arc = (x) => 4 * clamp(x) * (1 - clamp(x))
