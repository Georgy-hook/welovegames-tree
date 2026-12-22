"""Synthetic reeds, muted brass, flute and bowed strings for WELOVEYOLKI."""

from functools import lru_cache
from math import exp, pi

import numpy as np
from scipy import signal


RATE = 44100
TAU = 2 * pi
# Rise, release, initial scoop in cents, vibrato in cents, air band, air level.
_VOICES = {
    'clarinet':  (.024, .106, 19,  6, (730, 3500), .031),
    'trumpet':   (.032, .153, 43, 14, (770, 3500), .031),
    'flute':     (.039, .135, 23, 12, (1080, 4620), .041),
    'accordion': (.029, .116,  8,  1, (380, 2500), .016),
    'strings':   (.155, .455, 13, 15, (770, 4300), .025),
}


@lru_cache(maxsize=12)
def _band(low, high):
    return signal.butter(2, (low, high), btype='bandpass', fs=RATE, output='sos')


def _noise(rng, size, band):
    y = signal.sosfilt(_band(*band), rng.standard_normal(size))
    return (y / y.std()).astype('f')


def _ramp(x):
    u = np.clip(x, 0, 1)
    return u * u * (3 - 2 * u)


def _level(voice, k, f):
    """Excitation by harmonic number, body resonances by absolute frequency."""
    hz = f * k

    def peak(center, width):
        return exp(-((hz - center) / width) ** 2)

    if voice == 'clarinet':
        # A stopped bore suppresses even modes, less so in the clarion register.
        leak = .12 + .40 / (1 + exp((470 - f) / 60))
        reed = (1 if k % 2 else leak) / k ** .92
        return reed * (.87 + .44 * peak(1100, 450) + .43 * peak(2480, 570))
    if voice == 'trumpet':
        # Round lip pulse, with the two pass bands of a cup mute.
        bell = .57 + .61 * peak(860, 290) + 1.29 * peak(1590, 500)
        return bell * exp(-.215 * (k - 1)) / k ** .24
    if voice == 'flute':
        # The air jet's octave is stronger in the middle register.
        return (.96 + .52 * peak(1250, 540)) / k ** 2.26
    if voice == 'accordion':
        return (.74 + .65 * peak(720, 230) + .61 * peak(2110, 460)) / k ** .86
    body = .70 + .32 * peak(470, 160) + .42 * peak(950, 290) + .51 * peak(2270, 610)
    return body / k ** .97


def _player(voice, f, t, length, rng, offset, rise):
    """Integrate pitch at control rate so changing the vibrato never jumps phase."""
    _, _, scoop, depth, _, _ = _VOICES[voice]
    dt = .002
    s = np.arange(0, t[-1] + 2 * dt, dt)
    delay = rng.uniform(.055, .15)
    movement = _ramp((s - delay) / .20)
    pace = rng.uniform(4.65, 5.55)
    vib = np.sin(TAU * pace * s + .32 * np.sin(8 * s) + rng.uniform(0, TAU)) * movement
    knots = np.arange(0, s[-1] + .072, .072)
    wander = np.interp(s, knots, rng.normal(0, 1.6, len(knots)))
    pitch = offset + wander + depth * vib
    pitch -= scoop * rng.uniform(.65, 1.18) * np.exp(-s / (rise * .69))
    pitch -= scoop * .42 * _ramp((s - length) / .095)
    # Accumulate in double precision, then keep small angles for the oscillator bank.
    phase = TAU * f * dt * np.cumsum(np.exp2(pitch / 1200))
    p = (np.interp(t, s, phase) % TAU).astype('f')
    breath = np.interp(t, s, vib).astype('f')
    bow = voice == 'strings'
    delay = rng.uniform(0, min(.025, length * .09)) if bow else 0
    tongue = _ramp((t - delay) / rise)
    bloom = 1 - .57 * np.exp(-t / .033) - .42 * _ramp((t - length) / .061)
    if voice == 'trumpet':
        bloom += .14 * np.exp(-((t - rise * 2.2) / .039) ** 2)
    brightness = bloom + .085 * breath + .07 * np.sin(t * 14 + rng.uniform(0, TAU))
    low = np.zeros_like(t)
    upper = np.zeros_like(t)
    start = rng.uniform(0, TAU)
    for k in range(1, min(18, int(7200 / f)) + 1):
        amp = _level(voice, k, f) * exp(-(f * k / 3980) ** 2)
        # Different bell/bore phase lags on the upper modes avoid a sharp sawtooth crest.
        phi = start * k + .33 * k ** 1.36 + rng.normal(0, .28 if bow else .11)
        partial = amp * np.sin(k * p + phi)
        if k <= (1 if voice == 'clarinet' else 2):
            low += partial
        else:
            upper += partial
    return (low + upper * brightness) * tongue * (1 + breath * (.062 if voice == 'flute' else .026))


def wind(voice, note, length):
    """Render a mono float32 MIDI note at 44.1 kHz. Length in seconds excludes release."""
    rise, tail, _, _, band, air = _VOICES[voice]
    rng = np.random.default_rng((202612, tuple(_VOICES).index(voice), int(note), round(length * RATE)))
    rise = min(rise * rng.uniform(.85, 1.12), .42 * length)
    tail = min(tail, .063 + 1.12 * length)
    t = np.arange(round((length + tail) * RATE), dtype='f') / RATE
    f = 440 * 2 ** ((note - 69) / 12)
    if voice == 'strings':
        # Four independently bowed desks, each with its own timing and vibrato.
        players = ((-7, .60), (-2, .92), (2, 1.), (7, .63))
    elif voice == 'accordion':
        # Two gently beating unison reeds and a quieter 16-foot rank (octave below).
        players = ((-2, 1.), (min(11, 3500 / f), .50), (-1202, .34))
    else:
        players = ((rng.uniform(-1.5, 1.5), 1.),)
    out = np.zeros_like(t)
    for offset, level in players:
        out += level * _player(voice, f, t, length, rng, offset, rise)
    body = out[round(rise * RATE):round(length * RATE)]
    out *= .325 / max(.05, np.sqrt(np.mean(body * body)))
    # The air rush starts just before tone. The key closes softly at note-off.
    hiss = _noise(rng, t.size, band)
    out += .32 * air * hiss * (1 + 3.6 * np.exp(-t / .018))
    if voice != 'strings':
        key = _noise(rng, t.size, (170, 950))
        out += key * (.017 * np.exp(-t / .009) + .009 * np.exp(-abs(t - length) / .009))
    pressure = 1 + .055 * np.sin(TAU * rng.uniform(.62, 1.20) * t + rng.uniform(0, TAU))
    pressure *= 1 - .073 * _ramp((t - length * .6) / (length * .4))
    pressure *= _ramp(t / .007) * (1 - _ramp((t - length) / (t[-1] - length))) ** 2
    out *= pressure
    # Gentle compression of coincident reeds/bows, leaving isolated winds almost linear.
    # Remove DC and soften very high partials introduced by the saturation.
    out = signal.sosfilt(_band(44, 5950), np.tanh(out * 1.125)).astype('f')
    out *= _ramp((t[-1] - t) / .015)
    # A rare alignment of all four bows can briefly overshoot after filtering.
    # Adjust the whole note, never clip the crest.
    peak = np.max(np.abs(out))
    if peak > .98:
        out *= .98 / peak
    return out
