// Read the uniforms actually passed to WebGL. This observes the production
// shaders, even if a hidden DOM fallback is still running its own animation.
export function probeTree() {
  const names = new WeakMap()
  window.firFrames = { socket: [], wave: [] }
  const gl = WebGL2RenderingContext.prototype
  const get = gl.getUniformLocation
  gl.getUniformLocation = function (program, name) {
    const location = get.call(this, program, name)
    if (location && (name === 'socket' || name === 'wave') && this.canvas.closest('.view .winter-fir')) {
      names.set(location, name)
    }
    return location
  }
  const send = gl.uniform4f
  gl.uniform4f = function (location, x, y, z, w) {
    const name = names.get(location)
    if (name) window.firFrames[name].push([x, y, z, w])
    return send.call(this, location, x, y, z, w)
  }
}
