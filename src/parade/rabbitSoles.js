// Heel and toe spans in each 320px sprite. Bottom is the lower edge
// of the last opaque pixel, not its zero-based row. During a bound the
// weight rolls from the rear foot to the two outstretched front paws.
export const rabbitSoles = [
  [[109, 221, 300]],
  [[100, 147, 300]],
  [[39, 65, 300]],
  [[122, 207, 300]],
  [
    [123, 190, 300],
    [194, 239, 299],
  ],
  [[123, 190, 301]],
  [[92, 119, 299]],
  [[74, 99, 300]],
  [[70, 109, 301]],
  [[41, 69, 300]],
  [[31, 60, 300]],
  // The two reaching toes are still separated on the descent. A single
  // broad pad here put the shadow in the strip of air between the toes.
  [
    [198, 226, 299],
    [237, 267, 300],
  ],
  [
    [190, 220, 300],
    [228, 254, 300],
  ],
  [
    [173, 196, 297],
    [207, 246, 300],
  ],
  [[170, 223, 300]],
  [
    [169, 226, 300],
    [99, 163, 300],
  ],
  // The rear pad carries the seated poses. The forepaw only grazes
  // the bank and must not move that contact forward on a nod.
  [[124, 201, 300]],
  [[128, 203, 300]],
  [[132, 208, 301]],
  [[108, 181, 301]],
]
