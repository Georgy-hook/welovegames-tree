import { HOUR } from './draw.mjs'

// The original stays on the device. Only a single square crop is sent.
export const AVATAR_SOURCE_BYTES = 4 * 1024 * 1024
export const AVATAR_SOURCE_PIXELS = 16 * 1024 * 1024
export const AVATAR_SIDE = 128
export const AVATAR_MAX_BYTES = 128 * 1024
export const AVATAR_BASE64_LENGTH = 4 * Math.ceil(AVATAR_MAX_BYTES / 3)

export const AVATAR_LIMIT = 5
export const AVATAR_WINDOW = 24 * HOUR
