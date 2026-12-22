import { mkdir, readdir } from 'node:fs/promises'
import { basename, join } from 'node:path'
import sharp from 'sharp'
import { iconPose } from '../src/iconPose.js'

// Exact, unscaled cuts of the existing artwork. Encode the decoded pixels
// losslessly so a player who turns motion on sees the same resting pose.
export async function exportIconPoses(hud) {
  const sheets = join(hud, 'motion')
  const still = join(hud, 'still')
  await mkdir(still, { recursive: true })
  const files = (await readdir(sheets)).filter((file) => file.endsWith('.webp'))
  await Promise.all(
    files.map(async (file) => {
      const source = sharp(join(sheets, file))
      const { width, height } = await source.metadata()
      if (width !== height * 5) throw Error('Expected five square poses in ' + file)
      const left = iconPose(basename(file, '.webp')) * height
      await source
        .extract({ left, top: 0, width: height, height })
        .webp({ lossless: true, effort: 5 })
        .toFile(join(still, file))
    }),
  )
}
