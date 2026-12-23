import { launchGraphics, hardwareRenderer } from './graphics-browser.mjs'

// This command is a local check. The game never sends graphics device names
// to the server. Verify a real context in addition to the Chromium process.
const browser = await launchGraphics({ software: false, channel: 'chrome' })
try {
  const page = await browser.newPage()
  const details = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2', {
      powerPreference: 'high-performance',
      antialias: true,
      alpha: true,
    })
    if (!gl || gl.isContextLost()) throw Error('WebGL 2 is unavailable')
    const debug = gl.getExtension('WEBGL_debug_renderer_info')
    if (!debug) throw Error('WebGL does not expose the driver name')
    return {
      driver: gl.getParameter(debug.UNMASKED_RENDERER_WEBGL),
      webgl: gl.getParameter(gl.VERSION),
      antialias: gl.getContextAttributes().antialias,
    }
  })
  if (!hardwareRenderer(details.driver))
    throw new Error('Expected hardware WebGL 2, got ' + details.driver)
  console.log({ browser: browser.version(), ...details })
} finally {
  await browser.close()
}
