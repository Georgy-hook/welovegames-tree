"""Polar Lights (6/8) and Toy Parade (swing 4/4). Times are quarter notes."""


def polar_lights(b):
    # Dorian sixth B against a D pedal. The two dotted beats soften into
    # three quarter notes under the Rhodes solo and once more in the coda.
    # Bass, second bass note, rootless piano voicing, upper string voices.
    changes = {
        'D': ('D2', 'A2', 'F3 C4 E4 A4', 'A3 E4 B4'),
        'G/D': ('D2', 'B2', 'G3 B3 E4 A4', 'B3 D4 A4'),
        'C/D': ('D2', 'C3', 'G3 B3 C4 E4', 'G3 E4 G4'),
        'Em': ('E2', 'B2', 'G3 D4 F#4 B4', 'B3 D4 F#4'),
        'A': ('A1', 'E2', 'G3 B3 C#4 F#4', 'C#4 E4 B4'),
        'A7b9': ('A1', 'C#2', 'G3 Bb3 C#4 E4', 'Bb3 E4 G4'),
        'G': ('G2', 'D3', 'F3 B3 E4 A4', 'B3 E4 A4'),
        'F': ('F2', 'C3', 'A3 C4 E4 G4', 'C4 E4 A4'),
        'Bb': ('Bb1', 'F2', 'A3 D4 E4 G4', 'D4 F4 A4'),
        'Am': ('A2', 'E2', 'G3 C4 E4 B4', 'C4 E4 G4'),
        'D7': ('D2', 'F#2', 'F#3 C4 E4 B4', 'C4 E4 A4'),
        'Gm': ('G2', 'D3', 'F3 Bb3 D4 A4', 'Bb3 D4 F4'),
        'C7': ('C2', 'G2', 'E3 Bb3 D4 A4', 'Bb3 E4 G4'),
        'F/A': ('A2', 'C3', 'F3 C4 E4 G4', 'A3 C4 E4'),
        'Bm': ('B1', 'F#2', 'A3 D4 F#4 C#5', 'A3 C#4 F#4'),
        'E7': ('E2', 'G#2', 'G#3 D4 F#4 B4', 'B3 D4 G#4'),
        'As': ('A1', 'E2', 'G3 B3 D4 E4', 'B3 D4 E4'),
        'DM': ('D2', 'A2', 'F#3 B3 E4 A4', 'A3 D4 F#4'),
    }
    # One row per bar: harmony, foreground, optional answering phrase.
    # The answer passes to the mallets when the flute takes the lead.
    intro = [
        ('D', 'D5 - - . . A4'),
        ('G/D', 'B4 - E5 - - .'),
        ('C/D', '. G4 B4 D5 - .'),
        ('As', 'E5 - - . A4 C5'),
    ]
    theme = [
        ('D', 'E5 - D5 A4 - .'),
        ('G/D', 'B4 - - . A4 G4', '. . . E5 - D5'),
        ('D', 'F4 A4 C5 E5 - D5'),
        ('C/D', 'G5 - - - . .', '. . B4 A4 - G4'),
        ('Bb', 'F5 - E5 D5 A4 .'),
        ('Am', 'C5 - - B4 - E4', '. E5 - . G5 -'),
        ('Em', 'G4 B4 D5 F#5 - E5'),
        ('A', 'C#5 - - . A4 C5', 'E5 - B4 - . .'),
    ]
    reply = [
        ('D', 'E5 - D5 A4 - E4', '. . . . A5 E5'),
        ('G', 'B4 - - D5 B4 .'),
        ('F', 'A4 C5 E5 G5 - E5', 'C5 - - . . .'),
        ('Em', 'F#5 - - . E5 D5'),
        ('Gm', 'Bb4 - A4 G4 - D4', '. D5 - F5 - .'),
        ('C7', 'E4 G4 Bb4 D5 - E5'),
        ('F/A', 'C5 - - - A4 .', '. . G5 E5 - C5'),
        ('D7', 'B4 A4 F#4 E4 - .'),
    ]
    bridge = [
        ('Gm', 'D5 - - . Bb4 A4', '. . G4 D4 - .'),
        ('C7', 'G4 - E4 G4 D5 E5'),
        ('F', 'A5 - - G5 E5 .'),
        ('Bb', 'D5 - - - . .', '. A4 C5 E5 F5 -'),
        ('Em', 'B4 - D5 F#5 - A5'),
        ('A', 'G5 E5 C#5 B4 - A4', 'C#4 - - . . .'),
        ('Bm', 'F#4 - A4 D5 - C#5'),
        ('E7', 'B4 - - . . .', '. . D5 G#4 B4 E5'),
    ]
    solo = [
        ('Am', '. E4 G4 B4 C5 E5'),
        ('D7', 'F#5 - E5 C5 A4 .'),
        ('Gm', 'Bb4 A4 G4 . F4 D4', '. . . D5 - A5'),
        ('C7', 'E4 - G4 A4 Bb4 D5'),
        ('F', 'E5 - C5 - A4 -'),
        ('Bb', 'G4 A4 C5 D5 E5 .', 'F5 - - . . .'),
        ('Em', 'B4 - D5 F#5 A5 F#5'),
        ('A7b9', 'E5 C#5 Bb4 G4 - .'),
    ]
    crest = [
        ('D', 'A4 - - D5 - E5', '. F4 A4 . . .'),
        ('G/D', 'B5 - A5 G5 - .'),
        ('C/D', 'E5 - D5 B4 G4 .', '. . . D5 E5 G5'),
        ('D', 'F4 - A4 E5 - -'),
        ('Bb', 'D5 - E5 F5 A5 .', '. . . . E5 D5'),
        ('Gm', 'G5 - - D5 Bb4 .'),
        ('As', 'A4 B4 D5 E5 - -', '. E4 G4 B4 - .'),
        ('A7b9', 'C#5 - Bb4 G4 A4 C5'),
    ]
    return_home = [
        ('D', 'E5 - D5 A4 - .', 'A4 - F4 D4 - .'),
        ('G/D', 'B4 - E5 D5 - B4'),
        ('D', 'F4 A4 C5 E5 - A5'),
        ('C/D', 'G5 - - . E5 D5', '. B4 - G4 - .'),
        ('Bb', 'F5 - E5 D5 - A4'),
        ('Gm', 'Bb4 A4 G4 D4 - .', 'D5 - - F5 - D5'),
        ('Em', 'E4 G4 B4 D5 F#5 .'),
        ('A', 'E5 - - C#5 B4 A4'),
    ]
    coda = [
        ('D', 'D5 - - . . .', '. . A4 B4 E5 -'),
        ('G/D', 'B4 - A4 - G4 -'),
        ('C/D', 'E4 G4 B4 D5 - .'),
        ('D', 'F5 - E5 D5 - .', '. A4 - F4 - .'),
        ('Em', 'B4 - - . D5 E5'),
        ('A', 'C#5 - - . . A4'),
        ('DM', 'F#4 A4 B4 E5 - .'),
        ('DM', 'D5 . . . . .'),
    ]
    # High, displaced reflections at the ends of the phrases.
    for index, notes in [
        (1, 'E5 A5 B5'), (7, 'G5 E5 B4'), (18, 'G5 A5 C6'),
        (26, 'D5 F#5 A5'), (35, 'Bb5 G5 E5'), (43, 'G5 E5 C#5'),
        (51, 'A5 F#5 E5'), (56, 'B4 D5 F#5'),
    ]:
        b.line('celesta', index * b.beats + 2.0, notes, .093, .37, step=.25, gate=.81)
    for index, pitch in [(0, 'D6'), (20, 'Bb5'), (36, 'A5'), (44, 'E6'), (58, 'F#6')]:
        b.note('bells', index * b.beats + .047, pitch, .88, .041, .21)
    bar = 0
    for part, lead, intensity in [
        (intro, 'vibes', .78), (theme, 'vibes', .94), (reply, 'flute', .91),
        (bridge, 'flute', 1), (solo, 'rhodes', .95), (crest, 'flute', 1.03),
        (return_home, 'vibes', .98), (coda, 'vibes', .81),
    ]:
        for i, (symbol, phrase, *answer) in enumerate(part):
            t = bar * b.beats
            root, reply_note, keys, strings = changes[symbol]
            level = intensity * (1, .95, 1.04, .91)[i % 4]
            gain = {'vibes': .171, 'flute': .149, 'rhodes': .218}[lead]
            b.line(lead, t, phrase, gain * level, -.09, gate=.94)
            if answer:
                voice = 'vibes' if lead == 'flute' else 'flute'
                b.line(voice, t + .022, answer[0], .106 * level, .24, gate=.91)
            if bar == b.bars - 1:
                b.note('bass', t, root, .81, .235)
                b.chord('rhodes', t, keys, .78, .047, -.21, .03)
                b.note('bells', t + .04, 'D6', .55, .038, .25)
                return
            if bar != 0:
                moving = part is solo or (i % 4 == 2 and part is not coda)
                b.note('bass', t, root, .89 if moving else 1.96, .289 * level)
                if moving:
                    b.note('bass', t + 1.51, reply_note, .82, .232 * level)
                elif bar in (7, 15, 23, 39, 47):
                    b.note('bass', t + 2.48, reply_note, .43, .183)
            if part is solo:
                # The mallet dyads mark three against the bass's two.
                for beat in (0, 1, 2):
                    if (i + beat) % 4:
                        b.chord('vibes', t + beat, keys.split()[1:3], .68, .052, .28)
            else:
                delay = (0, .51, .01, 1.49)[i % 4]
                b.chord('rhodes', t + delay, keys, 1.31 if delay else 2.17,
                        .061 * level, -.29, .039)
            if part is not solo and bar not in (0, 3, 11, 19, 27, 43, 55, 57):
                b.chord('strings', t + .15, strings, 2.73, .024 * level, .17, .013)
            if 4 <= bar < 52:
                if i % 2 == 0:
                    b.drum('swish', t + .02, .014 * level, -.23)
                if part in (bridge, solo, crest) or i % 4 == 2:
                    b.drum('ride', t + 1.51, .017 * level, .29)
            bar += 1


def toy_parade(b):
    # Each row carries the harmony, cornet-like muted trumpet and clarinet.
    # Eight swung eighths per bar. The clarinet takes the lead in the trio.
    # The bass walks through the written four-note lines on the return.
    changes = {
        'Bb': ('Bb1 D2 F2 Eb2', 'D3 G3 C4 F4'),
        'Bb7': ('Bb1 D2 F2 Ab2', 'D3 Ab3 C4 F4'),
        'D7': ('D2 F#2 A2 F#2', 'F#3 C4 E4 A4'),
        'Gm': ('G2 F2 D2 A1', 'F3 Bb3 D4 A4'),
        'G7': ('G2 F2 D2 B1', 'F3 B3 D4 A4'),
        'Cm': ('C2 Eb2 G2 Gb2', 'Eb3 Bb3 D4 G4'),
        'F7': ('F2 Eb2 C2 A1', 'Eb3 A3 D4 G4'),
        'Eb': ('Eb2 G2 Bb2 F2', 'G3 Bb3 D4 F4'),
        'Ed': ('E2 G2 Bb2 E2', 'G3 Bb3 Db4 E4'),
        'Bb/F': ('F2 G2 Bb2 Ab2', 'F3 Bb3 D4 G4'),
        'C7': ('C2 E2 G2 E2', 'E3 Bb3 D4 A4'),
        'Fm': ('F2 Ab2 C3 F2', 'Ab3 C4 Eb4 G4'),
        'Ab': ('Ab2 C3 Eb3 Ab2', 'G3 C4 Eb4 Bb4'),
        'Abm': ('Ab2 B2 Eb3 Gb2', 'Gb3 B3 Eb4 Ab4'),
        'Eb/G': ('G2 F2 Eb2 D2', 'G3 Bb3 D4 F4'),
    }
    rest = '. . . . . . . .'
    intro = [
        ('Bb', 'Bb4 . . F4 D4 . F4 .', rest),
        ('G7', '. . B4 - A4 . G4 .', '. D4 F4 . . . . B4'),
        ('Cm', rest, 'C5 Eb5 G5 - Eb5 D5 C5 .'),
        ('F7', 'A4 . F4 . . . . F4', 'C5 . A4 . . Eb4 E4 F4'),
    ]
    first = [
        ('Bb', 'D5 - . Bb4 F4 . G4 Bb4', rest),
        ('D7', 'A4 - F#4 . . . . .', '. . . A4 C5 E5 D5 C5'),
        ('Gm', 'Bb4 . D5 F5 E5 D5 . .', 'Bb4 - . . . . G4 A4'),
        ('Bb7', 'F5 - - . . D5 C5 Bb4', 'Ab4 F4 D4 . F4 . . .'),
        ('Eb', 'G4 - . G4 Bb4 . C5 D5', '. Eb4 . . . G4 . .'),
        ('Ed', 'E5 - Db5 . . . . .', '. . . G4 Bb4 Db5 E5 G5'),
        ('Bb/F', 'F5 D5 Bb4 . D5 - . .', 'F5 - . . . A4 Bb4 D5'),
        ('G7', 'B4 - . D5 . . . .', '. . G4 . F5 D5 B4 G4'),
        ('Cm', 'Eb5 - . C5 G4 . A4 C5', 'C4 - . . Eb4 . G4 .'),
        ('F7', 'D5 - C5 A4 . . F4 A4', '. . . . Eb5 D5 C5 .'),
        ('Bb', 'Bb4 - - . D5 . Bb4 .', 'D4 F4 G4 A4 Bb4 . D4 .'),
        ('F7', '. . . . . F4 G4 A4', 'C5 A4 F4 Eb4 C4 . . .'),
    ]
    second = [
        ('Bb', '. F4 . G4 . Bb4 . .', 'D5 - F5 D5 Bb4 . G4 Bb4'),
        ('D7', 'A4 - . . F#4 . A4 .', 'C5 A4 F#4 . A4 C5 D5 E5'),
        ('Gm', 'Bb4 . . D5 . . . .', 'F5 D5 Bb4 G4 . Bb4 D5 F5'),
        ('Bb7', 'Ab4 . F4 . D4 . . .', 'Ab5 - G5 F5 D5 . Bb4 .'),
        ('Eb', 'G4 Bb4 C5 . . . D5 .', '. . . G5 F5 Eb5 . Bb4'),
        ('Ed', 'Db5 . Bb4 G4 E4 . . .', 'G5 - E5 . . Db5 Bb4 G4'),
        ('Bb/F', 'F4 - . . . D5 C5 Bb4', 'D4 F4 G4 A4 Bb4 . . .'),
        ('G7', 'B4 D5 F5 . . . . .', '. . . A5 G5 F5 D5 B4'),
        ('Cm', 'G4 - . . Eb4 . G4 .', 'C5 Eb5 G5 A5 G5 Eb5 D5 C5'),
        ('F7', 'A4 C5 . A4 F4 . . .', '. . F5 D5 C5 A4 F4 .'),
        ('Bb', 'Bb4 - . F4 D4 . F4 .', 'D5 . . . . F4 G4 A4'),
        ('Bb7', 'Ab4 . . . . . . .', 'Bb4 D5 F5 Ab5 G5 F5 D5 Bb4'),
    ]
    trio = [
        ('Eb', rest, 'G4 - Bb4 C5 D5 - Eb5 F5'),
        ('Eb', 'G4 . . . . Bb4 G4 .', 'G5 - - F5 Eb5 . . .'),
        ('Fm', rest, '. Ab4 C5 Eb5 G5 F5 Eb5 C5'),
        ('Bb7', 'F4 - D4 . . . . .', 'D5 - . F4 Ab4 Bb4 D5 F5'),
        ('Eb', 'G4 . G4 . Bb4 - . .', 'G5 - F5 Eb5 D5 Bb4 G4 .'),
        ('Ab', 'C5 . . . . . Ab4 .', '. Eb5 C5 Bb4 Ab4 G4 . .'),
        ('Abm', rest, 'Gb4 Ab4 B4 Eb5 Gb5 Eb5 B4 Ab4'),
        ('Eb/G', 'G4 . . Eb4 G4 . . .', 'G4 - - . . Bb4 D5 Eb5'),
        ('C7', 'E4 . G4 . Bb4 . C5 .', 'E5 - D5 C5 . Bb4 G4 E4'),
        ('Fm', 'C5 - Ab4 . . . . .', 'F4 . . C5 Eb5 G5 Ab5 G5'),
        ('Bb7', 'F4 . . . . D5 C5 Bb4', 'F5 D5 Bb4 Ab4 F4 . . .'),
        ('Eb', 'G4 . Bb4 Eb5 . . . .', 'Eb4 . . . F5 Eb5 Bb4 G4'),
        ('Gm', 'D5 - . Bb4 . . . .', '. G4 Bb4 D5 F5 D5 Bb4 G4'),
        ('C7', 'E5 . D5 C5 . . . .', 'E4 . . . G4 Bb4 D5 E5'),
        ('Cm', 'Eb5 . C5 . G4 . . .', 'G5 - Eb5 C5 . Eb4 G4 Bb4'),
        ('F7', 'F4 - - . . . . F4', 'A4 C5 F5 Eb5 D5 C5 A4 .'),
    ]
    breaks = [
        ('Bb', 'Bb4 . . . . . . .', 'D5 . . . F5 D5 Bb4 G4'),
        ('G7', 'B4 . . D5 F5 . D5 B4', 'G4 . . . . . . .'),
        ('Cm', 'C5 . . . . . . .', 'Eb5 . C5 Eb5 G5 A5 G5 Eb5'),
        ('F7', 'A4 . C5 D5 Eb5 C5 A4 F4', 'C5 . . . . . . .'),
        ('Bb', rest, rest),
        ('G7', rest, rest),
        ('C7', 'C5 . E5 . G5 . . .', 'E4 . G4 . Bb4 . . .'),
        ('F7', '. . . . F4 - G4 A4', '. . . . A4 - Bb4 C5'),
    ]
    shout = [
        ('Bb', 'D5 - . Bb4 F4 . G4 Bb4', 'F5 D5 Bb4 . D4 F4 G4 .'),
        ('D7', 'A4 - F#4 . . A4 C5 D5', 'E5 C5 A4 F#4 A4 . . .'),
        ('Gm', 'F5 . D5 Bb4 G4 . . .', 'Bb4 . . . D5 Eb5 E5 F5'),
        ('G7', 'B4 D5 F5 . . D5 B4 .', 'G5 - - F5 D5 . . G4'),
        ('Cm', 'Eb5 - . C5 G4 . A4 C5', 'G5 Eb5 C5 . Eb4 G4 . .'),
        ('C7', 'E5 . D5 C5 . . . .', 'Bb4 . . . G4 C5 D5 E5'),
        ('F7', 'F5 D5 C5 A4 . C5 F4 A4', 'A4 . F4 . G5 . Eb5 C5'),
        ('Bb', 'Bb4 - - . . . . .', 'D5 F5 G5 F5 D5 Bb4 F4 .'),
    ]
    tag = [
        ('Eb', 'G4 . . Eb4 Bb4 . C5 D5', '. Eb5 D5 Bb4 G4 . . .'),
        ('Ed', 'E5 . Db5 . Bb4 . . .', 'G5 . E5 . Db5 Bb4 G4 E4'),
        ('F7', 'A4 . C5 . . F4 G4 A4', 'F4 . A4 . . A4 Bb4 C5'),
        ('Bb', 'Bb4 - . . . . . .', 'D5 - . . . . . .'),
    ]
    # Two bars for the pianist while the wind players catch their breath.
    b.line('piano', 48 * b.beats, 'D4 F4 Bb4 D5 C5 Bb4 G4 F4', .199, -.23, swing=.62)
    b.line('piano', 49 * b.beats, 'B3 D4 F4 Ab4 A4 F4 D4 B3', .212, -.23, swing=.62)

    # Walk into the next root by a semitone, especially at the modulation.
    pickups = {
        18: 'A1', 19: 'D2', 23: 'B1', 26: 'A1', 27: 'D2',
        36: 'E2', 37: 'A1', 38: 'D2', 39: 'F#2', 40: 'Db2', 41: 'B1',
        42: 'E2', 54: 'F#2', 57: 'E2', 59: 'D2',
    }
    bar = 0
    for part, dynamics in [
        (intro, .86), (first, .94), (second, .98), (trio, .84),
        (breaks, .9), (shout, 1.03), (tag, .94),
    ]:
        for i, (symbol, brass, reed) in enumerate(part):
            t = bar * b.beats
            walk, chord = changes[symbol]
            bass = walk.split()
            gain = dynamics * (1, .95, 1.02, .91)[i % 4]
            stop = part is breaks or bar in (0, 3, 62, 63)
            walking = part in (second, shout) or (part is trio and i >= 8)
            # Trumpet leads the beat slightly, with a rounder clarinet reply.
            if brass != rest:
                b.line('trumpet', t, brass, (.118 if part is trio else .154) * gain,
                       -.15, swing=.606, gate=.81)
            if reed != rest:
                b.line('clarinet', t + .017, reed, (.163 if part is trio else .135) * gain,
                       .19, swing=.625, gate=.9)
            if bar in (15, 27, 43, 59):
                # The bells answer the last offbeat, leaving space for the
                # following downbeat. Keep the accents short.
                b.drum('sleigh', t + 3.61, .024 * gain, .36)
            if bar in (0, 4, 16, 28, 36, 44, 52, 60, 63):
                b.note('bells', t + .036, 'Eb6' if symbol == 'Eb' else 'Bb5',
                       .72, .053 * gain, .27)
            if stop:
                if bar == 51:
                    # A tiny four-stroke roll, then the horns' pickup.
                    for j in range(4):
                        b.drum('tom' if j == 0 else 'brush', t + j * .25, .049 - .006 * j, .13)
                else:
                    for beat in ((0, 1, 2) if bar == 50 else (0, 1) if bar in (3, 62) else (0,)):
                        length = 1.32 if bar == 63 else .43
                        b.note('bass', t + beat, bass[0], length, .32 * gain)
                        b.chord('guitar', t + beat + .01, chord, length, .068 * gain, .34)
                        b.drum('kick', t + beat, .077 * gain)
                    if bar == 63:
                        b.chord('piano', t, 'Bb2 F3 G3 C4 D4 Bb4', 1.38, .069, -.28, .023)
                        b.drum('crash', t, .019, -.17)
                    elif i < 4:
                        b.drum('rim', t + .018, .031 * gain, -.21)
            else:
                for beat in ((0, 1, 2, 3) if walking else (0, 2)):
                    pitch = bass[beat]
                    if beat == 3:
                        pitch = pickups.get(bar, pitch)
                    strength = (.316 if beat % 2 == 0 else .254) * gain
                    b.note('bass', t + beat, pitch, .82 if walking else 1.12, strength)
                    if beat % 2 == 0:
                        b.drum('kick', t + beat, .068 * gain)
                for beat in (1, 3):
                    at = t + beat + .012
                    b.chord('guitar', at, chord.split()[1:], .34, .058 * gain, .34, .012)
                    b.drum('brush', at, .036 * gain, -.21)
                    if part is not trio or i >= 8:
                        b.drum('hat', at + .012, .015 * gain, .22)
                    if (i % 4 == 0 or part is shout) and part is not trio:
                        b.drum('sleigh', at + .031, .019 * gain, .31)
                if i % 4 == 3:
                    b.drum('tom', t + 2.61, .04 * gain, -.12)
                    b.drum('rim', t + 3.63, .029 * gain, -.19)
                if part is trio:
                    # A gentler left-hand response under the clarinet.
                    b.chord('piano', t + .02, chord, 1.33, .057 * gain, -.23, .024)
                    if i % 2:
                        b.note('piano', t + 2.61, chord.split()[-1], .61, .127, -.21)
                else:
                    for beat in ((0, 2.61), (.61,), (0, 1.61), (1.61, 3.02))[i % 4]:
                        b.chord('piano', t + beat, chord, .55, .058 * gain, -.26, .013)
                if bar in (4, 28, 52):
                    b.drum('crash', t, .016 * gain, .14)
            bar += 1
