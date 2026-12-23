// The preloaded player and all game surfaces use the same adapter hint.
// Standalone model previews and frame exporters don't load index.html.
export const webglOptions =
  globalThis.wlgGraphics ??
  Object.freeze({
    alpha: true,
    antialias: true,
    powerPreference: 'default',
  })
