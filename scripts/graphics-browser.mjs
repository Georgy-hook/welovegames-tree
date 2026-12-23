import { chromium } from '@playwright/test'

// Use the full browser with native acceleration, including in headless mode.
// A silent software fallback would turn an art export or a GPU benchmark into
// a heavy CPU job. Software rendering is opt-in for runners without a GPU.
export const softwareRenderer =
  process.argv.includes('--software') || process.env.WLG_RENDERER === 'software'

export function graphicsOptions(
  { args = [], channel, software = softwareRenderer, ignoreDefaultArgs = [], ...rest } = {},
  platform = process.platform,
) {
  if (software)
    return {
      ...rest,
      channel,
      ignoreDefaultArgs,
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', ...args],
    }
  return {
    ...rest,
    channel: channel ?? 'chromium',
    ignoreDefaultArgs:
      ignoreDefaultArgs === true
        ? true
        : [...new Set([...(ignoreDefaultArgs || []), '--enable-unsafe-swiftshader'])],
    args: [
      '--enable-gpu',
      '--disable-software-rasterizer',
      ...(platform === 'win32' ? ['--use-angle=d3d11', '--force-high-performance-gpu'] : []),
      ...args,
    ],
  }
}

export function hardwareRenderer(renderer) {
  return (
    typeof renderer === 'string' &&
    renderer.trim().length > 0 &&
    !/swiftshader|llvmpipe|softpipe|software|basic render driver|\bwarp\b|^webkit webgl|^unknown$|^disabled$/i.test(
      renderer.trim(),
    )
  )
}

export async function launchGraphics(options = {}) {
  const config = graphicsOptions(options)
  const browser = await chromium.launch(config)
  if (config.args.includes('--use-angle=swiftshader')) return browser
  try {
    const session = await browser.newBrowserCDPSession()
    const { gpu } = await session.send('SystemInfo.getInfo')
    await session.detach()
    const renderer = gpu.auxAttributes?.glRenderer
    if (!hardwareRenderer(renderer))
      throw new Error(
        'Hardware rendering is unavailable (' +
          (renderer || 'no driver') +
          '). Check your graphics driver or set WLG_RENDERER=software on a CPU-only runner.',
      )
    if (process.env.WLG_GPU_LOG === '1') console.info('GPU', renderer)
    return browser
  } catch (error) {
    await browser.close()
    throw error
  }
}
