import { gzip } from 'node:zlib'

// Keep the full public JSON for old clients. A match only confirms the
// ornaments. Presence, growth, votes and tinsel still need a fresh response.
export function guestTree(store) {
  return (req, res) => {
    const tree = store.tree(req.params.id, req.get('If-Tree-Items') ?? '')
    if (!tree) return res.status(404).json({ error: 'TARGET' })
    res.vary('Accept-Encoding')
    const encoding = req.acceptsEncodings('gzip', 'identity')
    if (!encoding) return res.status(406).end()
    const { itemsTag, ...body } = tree
    if (itemsTag) res.vary('If-Tree-Items').set('X-Tree-Items', itemsTag)
    if (encoding === 'identity') return res.json(body)

    // Same threshold as the session snapshot. Avoid the zlib queue for small
    // updates unless the requester specifically disallowed identity.
    const plain = req.acceptsEncodings('identity')
    const json = JSON.stringify(body)
    const size = Buffer.byteLength(json)
    res.type('application/json')
    if (plain && size < 8192) return res.send(json)
    gzip(json, { level: 2 }, (error, compressed) => {
      if (res.destroyed) return
      if (plain && (error || compressed.length >= size)) return res.send(json)
      if (error) return res.status(500).end()
      res.set('Content-Encoding', 'gzip').send(compressed)
    })
  }
}
