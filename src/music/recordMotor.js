// Angular speed at 33 1/3 rpm. Integrate the exponential ramp over the
// interval, including the fraction before a pause or restart between frames.
const radiansPerSecond = (2 * Math.PI) / 1.8

const clamp = (x) => Math.max(0, Math.min(1, x))
const ease = (x) => x * x * (3 - 2 * x)
const parked = 0.425
const sweep = 0.252

// Angles are in the local axes of the two Blender pivots. A needle must
// clear the rim before travelling sideways, even when a seek is interrupted.
export function createPickup() {
  let time, track, sliding
  let lastTarget = parked
  let yaw = parked,
    lift = 0,
    winding = 1,
    running = false
  let shadowYaw = Infinity,
    shadowPitch = Infinity,
    shadowCrank = Infinity
  return {
    step(now, playing, reduced, audio, song) {
      const fraction = audio?.duration > 0 ? audio.currentTime / audio.duration : 0
      const position = Number.isFinite(fraction) ? clamp(fraction) : 0
      const target = playing ? 0.095 - sweep * position : parked
      const elapsed = time == null ? 0 : Math.max(0, now - time)
      const dt = Math.min(elapsed, 80)
      time = now
      if (reduced) {
        winding = 1
        lift = 0
        sliding = null
        yaw = target
      } else {
        if (playing && !running && winding === 1) winding = 0
        winding = clamp(winding + dt / 830)
        const change = playing && running && song !== track
        // Audio keeps advancing through dropped frames and during the lift.
        // Only a jump beyond that travel should restart the transfer.
        const advance =
          playing && running && audio?.duration > 0
            ? (sweep * elapsed * Math.max(0, audio.playbackRate ?? 1)) / (1000 * audio.duration)
            : 0
        const delta = lastTarget - target
        if (change || delta < -0.003 || delta > advance + 0.003) {
          sliding = { from: yaw, progress: 0 }
        }
        if (sliding) {
          if (lift < 1) lift = clamp(lift + dt / 165)
          else {
            sliding.progress = clamp(sliding.progress + dt / 395)
            yaw = sliding.from + (target - sliding.from) * ease(sliding.progress)
            if (sliding.progress === 1) sliding = null
          }
        } else {
          yaw = target
          lift = clamp(lift - dt / 215)
        }
      }
      running = playing
      track = song
      lastTarget = target
      const down = yaw === parked ? 0.027 : -0.0038
      const pitch = down - (down + 0.13) * ease(lift)
      const crank = 2 * Math.PI * ease(winding)
      const moving = !!sliding || lift > 0 || winding < 1
      if (!moving && !playing) time = undefined
      // Reuse the shadow while tracking an ordinary groove. Refresh as soon
      // as the arm has travelled a fraction of a pixel at the largest size.
      const shadow =
        Math.abs(yaw - shadowYaw) > 0.009 ||
        Math.abs(pitch - shadowPitch) > 0.006 ||
        Math.abs(crank - shadowCrank) > 0.02
      if (shadow) {
        shadowYaw = yaw
        shadowPitch = pitch
        shadowCrank = crank
      }
      return { pitch, yaw, crank, moving, shadow }
    },
  }
}

export function createRecordMotor() {
  let last
  let speed = 0
  let running = false
  let travel = 0

  function advance(now) {
    if (last != null && now > last) {
      const dt = Math.min(0.1, (now - last) / 1000)
      const target = running ? 1 : 0
      const tau = running ? 0.155 : 0.235
      const change = (target - speed) * -Math.expm1(-dt / tau)
      travel += radiansPerSecond * (target * dt - tau * change)
      speed += change
      if (!running && speed < 0.01) speed = 0
    }
    last = Math.max(last ?? now, now)
  }

  return {
    setPlaying(value, now) {
      if (running === value) return
      advance(now)
      running = value
    },
    reset() {
      travel = speed = 0
      running = false
      last = undefined
    },
    step(now) {
      advance(now)
      const angle = travel
      travel = 0
      return angle
    },
    get moving() {
      return running || speed > 0
    },
  }
}
