// The hat and the lid are separate CSS layers of the open pose.
// Other icons use the first cell when motion is disabled.
export function iconPose(name) {
  return name === 'games' || name === 'gift' ? 4 : 0
}
