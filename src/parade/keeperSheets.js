// Use the part of each Blender action actually played by visitors.js.
// Spend more of the cells on the walk than on the hold. Each pair is
// [cell, clip seconds]. Lookup works in both directions for export and play.
const tracks = {
  Greet: {
    width: 144,
    cues: [
      [0, 1.33],
      [36, 3.82],
      [83, 8.38],
      [131, 12.19],
    ],
  },
  Tea: {
    width: 160,
    cues: [
      [0, 1.33],
      [34, 3.82],
      [110, 11.38],
      [155, 15.19],
    ],
  },
  Window: {
    width: 112,
    // Keep extra samples on the two long strides and the quick shuffle
    // across the tree. His boots stay still while he follows the lights.
    cues: [
      [0, 0.73],
      [4, 1.07],
      [8, 1.33],
      [24, 2.33],
      [34, 3.1],
      [47, 4.54],
      [58, 5.25],
      [67, 6.14],
      [79, 7.53],
      [91, 8.52],
      [94, 8.75],
      [127, 10.7],
      [131, 11.07],
    ],
  },
}

export function keeperSheet(clip) {
  const { width, cues } = tracks[clip]
  function map(value, from, to) {
    for (let i = 1; i < cues.length; i++) {
      const a = cues[i - 1],
        b = cues[i]
      if (value <= b[from]) {
        const p = Math.max(0, (value - a[from]) / (b[from] - a[from]))
        return a[to] + (b[to] - a[to]) * p
      }
    }
    return cues.at(-1)[to]
  }
  const cells = 12
  const height = 192
  const pages = (cues.at(-1)[0] + 1) / cells
  return {
    width,
    height,
    cells,
    pages,
    seconds: (index) => map(index, 0, 1),
    frame: (seconds) => Math.round(map(seconds, 1, 0)),
  }
}

// An interpolated offset would slide a planted shoe while its picture is
// still on the previous cell. Keep pose, ground anchors and travel together.
export function keeperPoseAt(sheet, offsets, contacts, seconds) {
  const index = sheet.frame(seconds)
  return {
    page: Math.floor(index / sheet.cells),
    cell: index % sheet.cells,
    contacts: contacts[index],
    dx: offsets[index],
  }
}
