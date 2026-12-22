import sharp from 'sharp'

// Only crop empty margins off existing captures. Every cell retains the
// projection centre of the game's 210px square. Reject a clipped outline,
// adjacent-cell bleed, or a change to any alpha value in the final WebP.
export async function packPoses(poses, { width, height, cells }, quality, label) {
  const tile = 210
  const x = (tile - width) / 2
  const y = (tile - height) / 2
  if (
    poses.length !== cells ||
    !cells ||
    cells % 4 ||
    !Number.isInteger(x) ||
    !Number.isInteger(y) ||
    x < 0 ||
    y < 0
  ) {
    throw Error('Invalid pose sheet ' + label)
  }
  const sources = await Promise.all(
    poses.map(async (pose, i) => {
      const original = sharp(Buffer.from(pose, 'base64'))
      const { data: alpha, info } = await original
        .clone()
        .extractChannel('alpha')
        .raw()
        .toBuffer({ resolveWithObject: true })
      const outside = alpha.some(
        (a, j) =>
          a &&
          (j < tile * (y + 1) ||
            j >= tile * (tile - y - 1) ||
            j % tile <= x ||
            j % tile >= tile - x - 1),
      )
      if (info.width !== tile || info.height !== tile || outside || !alpha.some(Boolean))
        throw Error('Empty or clipped pose ' + label + '/' + i)
      const input = await original.extract({ left: x, top: y, width, height }).png().toBuffer()
      return { input, left: (i % 4) * width, top: Math.floor(i / 4) * height }
    }),
  )
  const atlas = await sharp({
    create: { width: width * 4, height: (height * cells) / 4, channels: 4, background: '#0000' },
  })
    .composite(sources)
    .png()
    .toBuffer()
  const encoded = await sharp(atlas).webp({ quality, alphaQuality: 100, effort: 6 }).toBuffer()
  const [before, after] = await Promise.all(
    [atlas, encoded].map((b) => sharp(b).extractChannel('alpha').raw().toBuffer()),
  )
  if (!before.equals(after)) throw Error('Pose alpha mismatch ' + label)
  return encoded
}
