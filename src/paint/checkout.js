import { useEffect, useRef, useState } from 'react'
import { prefs } from '../prefs.js'
import { actionId } from '../session'
import { isPaint, PAINT_PRICE, paintShapes } from '../../shared/paint.mjs'

const day = 86400000
function read(key) {
  try {
    const record = JSON.parse(prefs.getItem(key))
    if (
      record &&
      /^[a-f0-9-]{32,36}$/.test(record.requestId) &&
      paintShapes.includes(record.shape) &&
      (record.yaw === undefined ||
        (Number.isInteger(record.yaw) && record.yaw >= 0 && record.yaw < 360)) &&
      (record.surface === undefined || typeof record.surface === 'boolean') &&
      typeof record.image === 'string' &&
      Date.now() - record.at >= 0 &&
      Date.now() - record.at < day
    )
      return record
  } catch {
    /* An interrupted or invalid write isn't a purchase. */
  }
  return null
}

function clear(key, id) {
  if (read(key)?.requestId === id) prefs.removeItem(key)
}

// If the tab is closed between debit and acknowledgement, ask for a
// receipt before enabling a second payment. Looking it up never buys.
export function useCheckout({ me, act, status }, socket, pad, ink, shape) {
  const key = 'paint-payment-' + me.id
  const [pending, check] = useState(() => read(key))
  const [retry, again] = useState(0)
  const [failed, fail] = useState(false)
  const [saving, save] = useState(false)
  const [bought, complete] = useState(null)
  const lock = useRef(false)
  const unconfirmed = useRef(null)
  const latest = useRef(ink)
  latest.current = ink

  useEffect(() => {
    if (!pending || !socket || status !== 'online' || ink.loading) return
    let cancelled = false
    fail(false)
    socket
      .timeout(5000)
      .emitWithAck('paint:receipt', pending.requestId)
      .then((reply) => {
        if (cancelled) return
        if (!reply?.ok || (reply.result && !isPaint(reply.result.key))) {
          fail(true)
          return
        }
        // The original upload may still be travelling on a different
        // connection. Only an explicit retry of that exact draft reuses its id.
        unconfirmed.current = reply.result ? null : pending
        clear(key, pending.requestId)
        check(null)
        if (reply.result) {
          if (
            !latest.current.drawing &&
            !!latest.current.surface === !!pending.surface &&
            latest.current.image === pending.image
          )
            pad.current?.discard()
          complete(reply.result)
        }
      })
      .catch(() => {
        if (!cancelled) fail(true)
      })
    return () => {
      cancelled = true
    }
  }, [socket, status, key, pending, retry, pad, ink.loading])

  async function purchase(yaw = 0) {
    if (
      lock.current ||
      pending ||
      bought ||
      status !== 'online' ||
      !ink.image ||
      ink.tooLarge ||
      ink.drawing
    )
      return
    // Include a payment started in another tab during this editing session.
    const ongoing = read(key)
    if (ongoing) {
      check(ongoing)
      return
    }
    const previous = unconfirmed.current
    const record =
      previous?.shape === shape &&
      (previous.yaw ?? 0) === yaw &&
      !!previous.surface === !!ink.surface &&
      previous.image === ink.image &&
      Date.now() - previous.at < day
        ? previous
        : {
            requestId: actionId(),
            ...(yaw && { yaw }),
            shape,
            image: ink.image,
            ...(ink.surface && { surface: true }),
            at: Date.now(),
          }
    unconfirmed.current = null
    const drawing = pad.current
    prefs.setItem(key, JSON.stringify(record))
    lock.current = true
    save(true)
    try {
      const item = await act({
        type: 'paint',
        image: ink.image,
        ...(ink.surface && { surface: true }),
        shape,
        ...(record.yaw && { yaw: record.yaw }),
        price: PAINT_PRICE,
        requestId: record.requestId,
      })
      clear(key, record.requestId)
      drawing?.discard()
      complete(item)
    } catch (error) {
      // A server rejection leaves the draft intact. A transport failure
      // does not tell us whether the transaction was actually committed.
      if (error.message !== 'SERVER' && /^[A-Z_]+$/.test(error.message)) clear(key, record.requestId)
      else check(record)
    } finally {
      lock.current = false
      save(false)
    }
  }
  return { saving, bought, purchase, checking: !!pending, failed, verify: () => again((n) => n + 1) }
}
