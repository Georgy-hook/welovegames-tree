import { Decoder, Encoder, PacketType } from 'socket.io-parser'

// A compressed ornament batch can be followed by index-based turns or
// acknowledgements in the same tick. Decode public batches off the UI
// thread, but dispatch every packet in the original Socket.IO order.
export class BurstDecoder extends Decoder {
  constructor() {
    super()
    this.wire = new Decoder()
    this.wire.on('decoded', (packet) => this.receive(packet))
    this.pending = []
  }
  add(data) {
    this.wire.add(data)
  }
  receive(packet) {
    const [name, payload] = packet.type === PacketType.EVENT ? packet.data : []
    const packed = (name === 'worldDelta' || name === 'updates') && typeof payload === 'string'
    const crowded = name === 'players' && Array.isArray(payload) && payload.length >= 60
    if ((packed || crowded) && !this.disabled && !this.worker) {
      try {
        const worker = new Worker(new URL('./burstWorker.js', import.meta.url), {
          type: 'module',
          name: 'weloveyolki-updates',
        })
        this.worker = worker
        worker.onmessage = ({ data }) => {
          if (worker !== this.worker) return
          if (data === 'ready') {
            this.ready = true
            return
          }
          const row = this.pending[0]
          if (!row) return
          row.packet.data[1] = data
          row.waiting = false
          this.flush()
        }
        worker.onerror = worker.onmessageerror = () => this.fallback(worker)
      } catch {
        this.disabled = true
      }
    }
    const waiting = !!(packed && this.worker && this.ready)
    if (!waiting && !this.pending.length) return this.emitReserved('decoded', packet)
    this.pending.push({ packet, waiting })
    if (waiting) {
      const worker = this.worker
      try {
        worker.postMessage(payload)
        this.deadline ??= setTimeout(() => this.fallback(worker), 180)
      } catch {
        this.fallback(worker)
      }
    }
  }
  flush() {
    while (this.pending.length && !this.pending[0].waiting) {
      this.emitReserved('decoded', this.pending.shift().packet)
    }
    if (!this.pending.length) {
      clearTimeout(this.deadline)
      this.deadline = undefined
    }
  }
  // An unsupported or sleeping worker must never strand a receipt. The
  // original listeners can consume the unchanged compressed packet.
  fallback(worker) {
    if (this.worker !== worker) return
    this.disabled = true
    this.worker = null
    this.ready = false
    worker.terminate()
    for (const row of this.pending) row.waiting = false
    this.flush()
  }
  destroy() {
    this.worker?.terminate()
    this.worker = null
    this.ready = false
    this.disabled = false
    this.pending.length = 0
    clearTimeout(this.deadline)
    this.deadline = undefined
    this.wire.destroy()
    super.destroy()
  }
}

export const liveParser = { Encoder, Decoder: BurstDecoder }
