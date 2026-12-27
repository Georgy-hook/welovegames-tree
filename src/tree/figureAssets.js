// A single revision keeps the field, cabinet thumbnails and model in sync
// across the public cache. Increment when replacing the Blender master.
export const figureRevision = 2
export const figureImage = (id) => '/tree/figurines/' + id + '.webp?v=' + figureRevision
