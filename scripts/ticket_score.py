"""Offline ticket cues. Times are milliseconds after the reveal or prize lift."""

import numpy as np
from scipy import signal

if __package__:
    from .parcel_chimes import VOICES
else:
    from parcel_chimes import VOICES


# Attack, then modes (frequency ratio, amplitude, decay in milliseconds).
TIMBRES = {
    **VOICES,
    'ice': (1.3, [(1, .77, 95), (1.006, .23, 90), (2.05, .26, 40), (3.77, .12, 24)]),
    'coin': (.6, [(1, .41, 54), (1.11, .26, 39), (2.42, .33, 29), (3.91, .23, 17)]),
    'reed': (11, [(1, .89, 143), (2, .14, 88), (3, .32, 109), (5, .07, 70)]),
}


class Score:
    def __init__(self, duration, rate):
        self.rate = rate
        self.mix = np.zeros((round(duration * rate), 2))
        self.rng = np.random.default_rng(216)

    def note(self, ms, key, gain, voice, pan=0, length=1):
        attack, modes = TIMBRES[voice]
        out = self.mix[round(ms * self.rate / 1000):]
        t = np.arange(len(out)) / self.rate
        hz = 440 * 2 ** ((key - 69) / 12)
        # Reeds ease down in pitch as the breath runs out. Brass scoops up.
        bend = {'reed': .0016, 'brass': -.00105}.get(voice, .00021)
        phase = 2 * np.pi * hz * (t - bend * np.expm1(-38 * t))
        y = sum(amp * np.sin(phase * ratio) * np.exp(-1000 * t / (decay * length))
                for ratio, amp, decay in modes if hz * ratio < self.rate * .45)
        y *= -np.expm1(-1000 * t / attack)
        out += gain * y[:, None] * np.sqrt([1 - pan, 1 + pan])

    def brush(self, ms, gain, band, decay):
        out = self.mix[round(ms * self.rate / 1000):]
        t = np.arange(len(out)) / self.rate
        filt = signal.butter(2, band, 'bandpass', fs=self.rate, output='sos')
        air = signal.sosfilt(filt, self.rng.normal(size=out.shape), axis=0)
        out += gain * air * (np.exp(-t / decay) * -np.expm1(-8 * t / decay))[:, None]

    def render(self, peak, room):
        t = np.arange(round(.34 * self.rate)) / self.rate
        ir = self.rng.normal(size=(len(t), 2)) * (np.exp(-13 * t) * (t > .017))[:, None]
        ir /= np.linalg.norm(ir, axis=0)
        wet = signal.fftconvolve(self.mix.mean(axis=1, keepdims=True), ir, axes=0)
        y = np.tanh(.53 * (self.mix + room * wet[:len(self.mix)]))
        y = signal.sosfilt(signal.butter(2, 80, 'highpass', fs=self.rate, output='sos'), y, axis=0)
        fade = min(round(.13 * self.rate), len(y) // 4)
        y[-fade:] *= np.hanning(2 * fade)[fade:, None]
        return y * (peak / np.abs(y).max())


def seal(order, rate=44100):
    """Three steps of the same broken chord, independent of symbol and prize."""
    key = {0: 76, 1: 79, 2: 84}[order]
    s = Score(.39, rate)
    s.note(0, key - 12, .43, 'wood')
    s.note(3, key, .76, 'ice')
    s.note(33, key + 12, .18, 'glass', .21, .29)
    return s.render(.41, .12)


def _coins(s, jackpot):
    # A staggered flight followed by a low pocket click and a final bright rim.
    count = 15 if jackpot else 5
    for i, ms in enumerate(np.linspace(735, 1370, count)):
        pan = .49 - .94 * i / count
        key = s.rng.choice([79, 84, 86, 88, 91]) + s.rng.uniform(-.17, .17)
        level = s.rng.uniform(.27, .49) * (1.35 if jackpot else 1)
        start = ms + s.rng.uniform(-14, 14)
        s.note(start, key, level, 'coin', pan)
        s.brush(start, .24 * level, [1900, 7100], .014)
    s.note(1450, 72, .43, 'wood', -.2)
    s.note(1461, 84, .56, 'ice', -.2, .67)


def _fanfare(s):
    # Swung pickup and a brass section answering in sixths over walking bass.
    for ms, lead, lower, length in [(0, 67, 59, .32), (120, 72, 64, .62),
                                     (359, 76, 67, .31), (479, 77, 69, .33),
                                     (600, 78, 69, .29), (720, 79, 72, 1.17)]:
        s.note(ms, lead, .91, 'brass', .14, length)
        s.note(ms + 6, lower, .68, 'brass', -.25, length)
        s.note(ms, lead + 12, .52, 'celesta', 0, length)
    for ms, bass in [(0, 43), (120, 48), (359, 52), (479, 53), (600, 54), (720, 55), (960, 48)]:
        s.note(ms, bass, .83, 'wood', 0, 2.4)
    for key in [60, 64, 69, 74]:
        s.note(960, key, .41, 'brass', 0, .8)
    s.brush(120, .25, [1800, 7400], .069)
    s.brush(720, .28, [2300, 8200], .18)


def outcome(kind, rate=44100):
    duration, peak, room = {
        'coins': (1.66, .52, .12), 'gift': (1.48, .54, .29),
        'jackpot': (1.66, .65, .18), 'miss': (.84, .45, .11),
    }[kind]
    s = Score(duration, rate)
    if kind == 'coins':
        for ms, key in [(0, 76), (120, 79), (334, 84)]:
            s.note(ms, key, .76, 'ice', 0, 1.42)
            s.note(ms, key - 12, .55, 'wood')
        _coins(s, False)
    elif kind == 'gift':
        for ms, key, pan in [(0, 67, -.32), (55, 74, -.14), (120, 76, .13),
                             (204, 79, .29), (309, 81, .38), (470, 88, -.16), (726, 84, 0)]:
            s.note(ms, key, .67, 'celesta', pan, .83)
            s.note(ms + 28, key + 12, .19, 'star', -pan)
        for key in [60, 67, 76]:
            s.note(731, key, .32, 'glass')
        s.brush(150, .09, [1050, 4600], .32)
    elif kind == 'jackpot':
        _fanfare(s)
        _coins(s, True)
    else:
        s.note(0, 72, .64, 'reed', 0, .51)
        s.note(125, 69, .53, 'reed', 0, .46)
        s.note(268, 64, .55, 'reed')
        s.note(270, 60, .4, 'wood', 0, 1.52)
        s.brush(215, .42, [640, 2410], .21)
    return s.render(peak, room)
