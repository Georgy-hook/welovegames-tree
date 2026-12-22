"""Loopable one-second coin scrape. The browser controls pressure and speed."""

import numpy as np


def foil(rate=44100):
    rng = np.random.default_rng(41125)
    hz = np.fft.rfftfreq(rate, 1 / rate)

    def band(lo, hi, source=None):
        # Circular filtering keeps the contact noise and its envelopes periodic.
        if source is None:
            source = rng.standard_normal(rate)
        shape = 1 / np.sqrt((1 + (lo / np.maximum(hz, 1)) ** 6) * (1 + (hz / hi) ** 8))
        shape[0] = 0
        wave = np.fft.irfft(np.fft.rfft(source) * shape, n=rate)
        return wave / wave.std()

    # Micro-slips of the rim alternate with more continuous paper friction.
    grain = np.tanh(band(42, 136))
    pressure = 1 + .32 * np.tanh(band(7, 27)) + .43 * grain
    body = .49 * band(350, 810) + .38 * band(790, 1630)
    grit = band(1480, 4780) * (.36 + .23 * grain)

    # Individual flakes spring free, briefly exciting the same metal modes.
    chips = rng.normal(size=rate) * (rng.random(rate) < 1100 / rate)
    ticks = .52 * band(730, 3900, chips)
    for center, width, gain in ((1390, 46, .23), (2850, 64, .125), (4430, 136, .085)):
        mode = 1 / (1 + 1j * (hz - center) / width) ** 2
        mode[0] = 0
        ring = np.fft.irfft(np.fft.rfft(chips) * mode, n=rate)
        ticks += gain * ring / ring.std()

    mid = pressure * (body + grit + ticks)
    side = .16 * band(1050, 4300)
    pair = np.column_stack((mid + side, mid - side))
    pair = np.tanh(pair / 5.2)
    pair -= pair.mean(axis=0)
    return pair * (.36 / np.max(np.abs(pair)))
