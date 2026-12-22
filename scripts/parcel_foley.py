"""Original dry stereo foley for the first 1.38 seconds of prizeBox.render."""

import numpy as np
from scipy import signal


def foley(rate):
    rng = np.random.default_rng(81524)
    mix = np.zeros((round(1.38 * rate), 2))

    def clock(ms):
        return np.arange(round(ms * rate / 1000)) / rate

    def add(ms, wave, pan=0):
        pos = round(ms * rate / 1000)
        angle = (1 + np.asarray(pan)) * np.pi / 4
        mix[pos:pos + len(wave)] += np.column_stack((wave * np.cos(angle), wave * np.sin(angle)))

    def air(t, lo, hi):
        band = signal.butter(3, [lo, hi], btype='bandpass', fs=rate, output='sos')
        y = signal.sosfilt(band, rng.standard_normal(len(t)))
        return y / y.std()

    def glide(t, start, end, speed):
        # Integrate an exponentially relaxing pitch, keeping phase continuous.
        return 2 * np.pi * (end * t + (start - end) * speed * (1 - np.exp(-t / speed)))

    def gust(ms, length, start, end, gain, left, right, skew):
        t = clock(length)
        u = t * 1000 / length
        # Narrow, moving breath inside a wider rush of air.
        phase = glide(t, start, end, length * .00048)
        breath = np.real(signal.hilbert(air(t, 35, 155)) * np.exp(1j * phase))
        curve = np.sin(np.pi * u ** skew) ** 2
        add(ms, gain * curve * (breath + .39 * air(t, 620, 2800)), left + (right - left) * u)

    def shell(ms, pitch, level, pan=0):
        t = clock(138)
        p = glide(t, pitch * 1.57, pitch, .011)
        y = np.sin(p) + .58 * np.sin(2.23 * p) * np.exp(-42 * t)
        y += (.34 * np.sin(3.84 * p) + .21 * air(t, 470, 1650)) * np.exp(-85 * t)
        add(ms, level * y * (1 - np.exp(-950 * t)) * np.exp(-46 * t), pan)

    def rustle(ms, length, level, pan, low=1250):
        t = clock(length)
        # Sparse pressure peaks as adjacent folds in the wrapping release.
        folds = np.abs(air(t, 58, 240))
        y = air(t, low, low * 2.85) * (.4 + np.minimum(folds, 2))
        add(ms, level * y * np.sin(np.pi * t * 1000 / length) ** 2, pan)

    gust(0, 208, 1460, 370, .053, -.35, 0, 2.15)
    shell(200, 125, .76)
    t = clock(165)
    snow = air(t, 190, 815) + .47 * air(t, 1050, 3900)
    add(200, .22 * snow * (1 - np.exp(-465 * t)) * np.exp(-26 * t))
    rustle(204, 81, .052, -.27)
    rustle(219, 87, .026, .18, 610)
    shell(301, 172, .24, .12)
    rustle(272, 102, .034, .33)
    rustle(346, 55, .013, -.16)

    # Ground contacts at successive zero crossings of the accelerating roll.
    for i, ms in enumerate((495, 598, 682, 754, 820, 879)):
        side = (-1) ** i * .24
        amount = (.36, .51, .72, .87, 1, .84)[i]
        shell(ms, 212 + side * 85 + 6 * i, .099 * amount, side)
        rustle(ms - 32, 54, .037 * amount, side, 840)
        shell(ms + 12, 432 + 130 * side, .031 * amount, -side)

    gust(865, 131, 320, 1040, .051, .13, 0, 1.56)
    rustle(886, 104, .022, -.1, 745)

    # Lid seal breaks. Rising hollow pop and a short kick beneath the flying cap.
    t = clock(170)
    p = glide(t, 208, 565, .025)
    pop = np.sin(p) + .36 * np.sin(1.98 * p) * np.exp(-52 * t)
    pop += .29 * air(t, 950, 3700) * np.exp(-96 * t)
    add(1000, .92 * pop * (1 - np.exp(-1400 * t)) * np.exp(-37 * t))
    shell(1006, 147, .46)
    rustle(1000, 46, .06, -.22)
    gust(1009, 210, 425, 1780, .103, 0, -.92, .63)
    rustle(1050, 131, .023, -.65)
    shell(1158, 151, .086, .09)

    mix = signal.sosfilt(signal.butter(2, 55, 'highpass', fs=rate, output='sos'), mix, axis=0)
    mix = np.tanh(mix)
    window = signal.windows.tukey(len(mix), .009)[:, None]
    mix -= (mix * window).sum(axis=0) / window.sum()
    mix *= window
    return mix * (.53 / np.max(np.abs(mix)))
