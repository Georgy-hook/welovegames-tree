"""Lantern Waltz (D, 3/4) and Last Tram (G minor, 4/4)."""

# Each lead sheet row is eight bars. Phrases may leave the end of a bar empty.
def _phrase(b, bar, voice, row, gain, pan, swing, gate):
    for i, part in enumerate(row.split('|')):
        part = part.strip()
        if part and part != '.':
            b.line(voice, (bar + i) * b.beats, part, gain, pan, swing=swing, gate=gate)


def lantern_waltz(b):
    # The upper voices move by step from the major sixth into the minor iv.
    # After the colon are the three bass notes, including a walk-up or pickup.
    book = {
        'D':   'F#3 B3 E4:D2 A2 C#3',
        'Dc':  'F#3 A3 D4:C#2 E2 C#2',
        'Df':  'A3 B3 E4:F#2 A2 F#2',
        'D7':  'F#3 C4 E4:D2 A2 F#2',
        'Bm':  'A3 C#4 D4:B1 F#2 D2',
        'B7':  'A3 C4 D#4:B1 F#2 D#2',
        'Em':  'G3 B3 D4 F#4:E2 B2 G2',
        'A':   'G3 B3 C#4 F#4:A1 E2 C#2',
        'A7b9': 'G3 Bb3 C#4:A1 E2 C#2',
        'F#m':  'A3 C#4 E4:F#2 C#3 A2',
        'F#7':  'A#3 C#4 E4:F#2 C#3 A#2',
        'G':   'F#3 A3 B3 D4:G2 D2 F#2',
        'Gm':  'G3 Bb3 E4:G2 D2 E2',
        'Go':  'G#3 B3 D4 F4:G#2 B2 D2',
        'C':   'G3 Bb3 D4 E4:C2 G2 E2',
        'Am':  'G3 B3 C4 E4:A1 E2 C#2',
        'E7':  'G#3 B3 D4 F#4:E2 B2 G#2',
    }
    # Section, harmony, melody. The falling third and upward sixth of the
    # anacrusis return, displaced by a beat, in the piano's last chorus.
    verse = 'D Dc Bm B7 Em A D D7'
    answer = 'G Gm F#m B7 Em A D A'
    bridge = 'Am D7 G C F#m F#7 Bm E7'
    score = [
        ('celesta', 'D Gm D Gm Df Go Em A',
         '. . A5 F#5 | E5 - . Bb5 A5 G5 | F#5 - - . | . . Bb5 A5 E5 - | '
         'F#5 A5 B5 - E6 | D6 - B5 - F5 | E5 - - - | . . . A4 F#4 B4'),
        ('piano', verse,
         'A4 - F#4 B4 - A4 | E5 - - . D5 E5 | F#5 - D5 - A4 | . B4 C5 B4 A4 F#4 | '
         'G4 - B4 E5 - D5 | C#5 - B4 - A4 | F#4 - - A4 D5 | C5 - - . A4 B4'),
        ('piano', answer,
         'D5 - B4 E5 - D5 | Bb4 - . G4 A4 Bb4 | C#5 E5 F#5 - C#5 | D#5 - - B4 C5 B4 | '
         'G4 B4 D5 F#5 - E5 | . C#5 B4 A4 G4 E4 | F#4 - - - . | . . E4 G4 A4 C#5'),
        ('celesta', verse,
         'A5 - F#5 B5 - A5 | E6 - - D6 C#6 A5 | B5 - D6 F#6 - D6 | C6 B5 - . A5 | '
         'G5 B5 E6 - D6 B5 | C#6 - . B5 A5 G5 | F#5 - A5 B5 D6 | C6 - - . G5 E5'),
        ('piano', bridge,
         'G4 A4 C5 E5 - D5 | . F#4 A4 C5 E5 C5 | B4 - - - A4 G4 | Bb4 D5 E5 - G5 E5 | '
         'C#5 - - . A4 B4 | A#4 C#5 E5 - F#5 A#5 | B5 - F#5 D5 C#5 B4 | G#4 - - . F#4 G#4'),
        ('piano', 'Em A F#m B7 Em A D D7',
         'B4 D5 F#5 - E5 G5 | F#5 E5 C#5 B4 . A4 | C#5 E5 A5 - G#5 E5 | D#5 F#5 A5 C6 B5 A5 | '
         'G5 - . D5 E5 B4 | C#5 E5 G5 F#5 D5 C#5 | B4 A4 F#4 A4 D4 F#4 | A4 - C5 E5 - D5'),
        ('celesta', 'G Go Df B7 Em E7 A A7b9',
         'B5 A5 G5 - D6 B5 | F6 D6 B5 G#5 F5 D5 | E5 F#5 A5 B5 D6 E6 | D#6 - F#6 C6 B5 A5 | '
         'G5 - B5 D6 F#6 E6 | D6 B5 G#5 F#5 E5 D5 | C#5 E5 A5 - B5 | Bb5 - . A5 G5 E5'),
        ('piano', answer,
         '. B4 D5 E5 - G5 | F5 E5 Bb4 - . G4 | A4 - C#5 F#5 - E5 | D#5 - F#5 A5 - F#5 | '
         'G5 - . E5 D5 B4 | A4 B4 C#5 E5 - G4 | F#4 - A4 D5 - | . . . A4 F#4 B4'),
        ('piano', 'D Dc Bm B7 Em A Df G',
         'A4 - - A4 F#4 B4 | E5 - . C#5 D5 E5 | F#5 - A5 F#5 D5 B4 | C5 - B4 A4 - F#4 | '
         'G4 B4 E5 - G5 E5 | F#5 - E5 C#5 - B4 | A4 - - F#4 A4 D5 | B4 - - - A4 G4'),
        ('celesta', 'Gm Df Em A Bm Gm A D',
         'Bb5 - A5 G5 - E5 | F#5 - - A5 B5 D6 | G5 B5 D6 - E6 | C#6 - A5 - . | '
         'F#5 - D5 B4 - | . . G5 E5 Bb4 | A4 - C#5 E5 A5 C#6 | D6'),
    ]
    levels = (.75, .94, .94, .90, .97, 1, .95, .88, 1, .83)
    for section, (solo, changes, tune) in enumerate(score):
        level = levels[section]
        _phrase(b, section * 8, solo, tune, (.208 if solo == 'piano' else .142) * level,
                -.11 if solo == 'piano' else .23, .565, .93)
        for i, symbol in enumerate(changes.split()):
            bar = section * 8 + i
            t = bar * 3
            notes, bass = [part.split() for part in book[symbol].split(':')]
            if bar == 79:
                b.note('bass', t, 'D2', .96, .26)
                b.chord('piano', t, 'D3 A3 F#4 B4 E5', .78, .074, -.16, .046)
                break
            if bar < 4:
                b.chord('piano', t, ['D3'] + notes, 2.37, .063, -.18, .088)
                continue
            walking = section in (4, 5, 6) or i in (3, 7)
            soft = bar >= 76 or bar < 8
            b.note('bass', t, bass[0], .85 if walking else 1.64, .322 * level)
            if walking and not soft:
                b.note('bass', t + 1, bass[1], .75, .252 * level)
            if not soft and (walking or i % 2 == 0):
                b.note('bass', t + 2, bass[2 if walking else 1], .72, .267 * level)
            # Vary the second pulse: an anticipated chord, a pair of taps,
            # or a long spread voicing underneath a turn in the melody.
            if soft or i == 6:
                b.chord('piano', t + .055, notes, 2.11, .073 * level, -.22, .052)
            elif (i + section) % 3 == 0:
                b.chord('piano', t + .57, notes, 1.04, .068 * level, -.22)
                b.chord('piano', t + 2.04, notes[1:], .38, .057 * level, -.22)
            else:
                b.chord('piano', t + 1.02, notes, .52, .074 * level, -.22)
                if i != 7:
                    b.chord('piano', t + 2, notes[:-1], .47, .061 * level, -.22)
            if soft:
                continue
            b.drum('kick', t, .068 * level)
            b.drum('swish', t + .02, .014, -.25)
            b.drum('brush', t + 1.018, .029 * level, .16)
            if i != 7:
                b.drum('hat', t + 2, .015, .27)
            if section in (3, 6, 8) and i % 2 == 0:
                b.drum('sleigh', t + 2.56, .018, -.34)
            if i in (3, 7):
                b.drum('brush', t + 2.56, .019, -.14)

    # Answers in the other hand, with room for the previous line to ring.
    for bar, part in [
        (1, '. . D4 F4 G4 Bb4 | A4 - F#4'),
        (26, '. . . F#4 A4 C#5 | B4 - . F#4 A4'),
        (30, 'D4 F#4 A4 - B4 | A4 - - G4'),
        (50, '. . F#4 A4 B4 C#5 | B4 - - A4 F#4'),
        (54, 'E4 - G4 A4 C#5 | E5 - C#5 - A4'),
        (73, 'A4 - F#4 - | E4 G4 B4 D5 - | E5 - C#5 -'),
        (77, 'Bb4 - G4 D4 | . A4 G4 B4 E4 | D4'),
    ]:
        _phrase(b, bar, 'piano', part, .129, -.1, .565, .9)
    for bar, part in [
        (9, '. . A5 F#5 E5 | D5 -'),
        (14, '. B5 A5 - F#5 | E5 - D5 C5'),
        (22, '. . D6 B5 A5 F#5 | E5 - .'),
        (34, '. D6 B5 A5 G5 | . . D6'),
        (39, '. B5 G#5 E5'),
        (59, '. . A5 F#5 D#5'),
        (62, '. F#5 B5 D6 - | C#6 - A5 G5'),
        (68, '. . B5 D6 G6 | E6 - C#6 B5 | A5 - -'),
    ]:
        _phrase(b, bar, 'celesta', part, .102, .3, .565, .84)


def last_tram(b):
    # La pompe: a bass-side rake on 1 and 3, clipped upper strings on 2 and 4.
    # Voicings stay in a compact register so the accordion can sing above them.
    book = {
        'Gm':   'Bb3 D4 E4:G2 D2 E2 F#2',
        'Gm7':  'Bb3 D4 F4:G2 F2 D2 Bb1',
        'GmF':  'G3 Bb3 D4:F2 A2 Bb2 B2',
        'GmE':  'G3 Bb3 D4:E2 G2 Bb2 E2',
        'GmF#': 'Bb3 D4 G4:F#2 A2 D2 F#2',
        'D':    'F#3 C4 Eb4:D2 A2 C3 F#2',
        'Ds':   'A3 C4 F#4:D2 F#2 A2 C3',
        'Am5':  'G3 C4 Eb4:A1 C2 Eb2 E2',
        'A':    'G3 C#4 E4:A1 E2 G2 C#2',
        'Cm':   'G3 Bb3 Eb4:C2 Eb2 G2 A2',
        'Cm6':  'A3 C4 Eb4:C2 G2 A2 B2',
        'F':    'A3 C4 Eb4:F2 C2 Eb2 A1',
        'Bb':   'G3 C4 D4:Bb1 D2 F2 G2',
        'Eb':   'G3 Bb3 D4:Eb2 G2 Bb2 D2',
        'Eb7':  'G3 Bb3 Db4:Eb2 Bb1 G2 Eb2',
        'Eo':   'G3 Bb3 Db4:E2 G2 Bb2 G#2',
        'Bo':   'Ab3 B3 D4:B1 D2 F2 B1',
        'G7':   'B3 D4 F4:G2 F2 D2 B1',
        'G7b':  'Ab3 B3 F4:G2 B1 D2 B1',
        'Fm':   'Ab3 C4 Eb4:F2 Ab2 C3 E2',
        'Bb7':  'Ab3 C4 D4:Bb1 F2 Ab2 D2',
    }
    minor = 'Gm GmF# GmF GmE Cm Am5 D Ds'
    market = 'Gm G7b Cm F Bb Eb Am5 D'
    turn = 'Cm F Bb Eb Am5 D Gm D'
    climb = 'Fm Bb7 Eb Eo Gm A Am5 D'
    # The pickup D-Eb-D is the tram's double chime. In the stop-time
    # exchange its rhythm passes between the two soloists.
    score = [
        ('guitar', 'Gm D Gm D Gm Eb7 Am5 D',
         'D5 Eb5 D5 - . . Bb4 A4 | F#4 - . A4 C5 - . | G4 - D4 G4 Bb4 - . | . . A4 C5 Eb5 D5 C5 A4 | '
         'Bb4 D5 G5 - D5 - . | Db5 - Bb4 G4 Eb4 - . | A3 Eb4 G4 A4 C5 - . | . . F#4 A4 C5 D5 Eb5 D5'),
        ('accordion', minor,
         'G4 - . Bb4 D5 Eb5 D5 - | . A4 C5 D5 F#5 - D5 | F5 - . D5 Bb4 G4 Bb4 D5 | E5 - - . . D5 C5 Bb4 | '
         'G4 - Eb4 G4 Bb4 - C5 Eb5 | D5 C5 - . A4 C5 Eb5 G5 | F#5 - D5 C5 A4 - F#4 | . A4 C5 Eb5 D5 - .'),
        ('accordion', turn,
         'Eb5 - . C5 Bb4 G4 Eb4 G4 | A4 C5 F5 - . G5 F5 Eb5 | D5 - Bb4 F4 G4 - . | . G4 Bb4 D5 G5 - F5 D5 | '
         'Eb5 C5 A4 - . G4 Eb4 C4 | D4 F#4 A4 C5 Eb5 - D5 C5 | Bb4 - A4 G4 - - . | . . . F#4 A4 C5 D5 Eb5'),
        ('guitar', market,
         'D5 - G4 Bb4 D5 Eb5 D5 Bb4 | B4 - D5 F5 Ab5 F5 D5 B4 | C5 Eb5 G5 - . Bb5 G5 Eb5 | C5 A4 F4 - A4 C5 Eb5 F5 | '
         'D5 - . Bb4 G4 F4 Bb4 C5 | D5 Eb5 G5 Bb5 - G5 Eb5 D5 | C5 A4 G4 Eb4 A3 - D4 G4 | F#4 A4 C5 Eb5 D5 - .'),
        ('accordion', climb,
         'Ab4 C5 - Eb5 F5 - . | . D5 F5 Ab5 G5 F5 D5 C5 | Bb4 - G4 Bb4 D5 - Eb5 G5 | E5 Db5 Bb4 G4 E4 - . | '
         'G4 A4 Bb4 D5 E5 - D5 | C#5 - . A4 E5 G5 E5 C#5 | C5 - Eb5 - G5 - A5 | . F#5 Eb5 D5 C5 A4 F#4 D4'),
        ('guitar', 'Gm G7 Cm Cm6 Gm Eb7 Am5 D',
         'G3 Bb3 C4 E4 G4 A4 Bb4 D5 | F5 D5 B4 G4 F4 G4 B4 D5 | C5 Eb5 G5 Bb5 G5 Eb5 C5 Bb4 | A4 G4 F4 Eb4 . Eb4 G4 A4 | '
         'Bb4 D5 E5 G5 Bb5 A5 G5 E5 | Eb5 Db5 Bb4 G4 . G4 Bb4 Db5 | C5 Eb5 A5 G5 Eb5 C5 A4 G4 | F#4 - A4 D5 Eb5 C5 A4 F#4'),
        ('accordion', 'Gm7 Cm F Bb Eb Eo Am5 D',
         '. Bb4 D5 F5 G5 - F5 D5 | Eb5 G5 Bb5 G5 F5 Eb5 C5 Bb4 | A4 - C5 Eb5 G5 F5 Eb5 C5 | . D5 Bb4 G4 F4 D4 F4 G4 | '
         'Bb4 D5 Eb5 G5 - F5 Eb5 D5 | Db5 Bb4 G4 E4 G4 Bb4 Db5 E5 | Eb5 C5 A4 G4 Eb4 G4 A4 C5 | D5 - F#5 Eb5 D5 - .'),
        ('guitar', 'Gm D Gm G7 Cm A Am5 D',
         'G4 - . . D5 Eb5 D5 | . | . . Bb4 A4 G4 D4 G4 Bb4 | . | '
         'C5 - . . G5 Ab5 G5 | . | A4 C5 Eb5 G5 . . . | . . . F#4 A4 C5 D5 Eb5'),
        ('accordion', market,
         'G4 - D5 Eb5 D5 - Bb4 A4 | Ab4 B4 D5 F5 - D5 B4 | C5 - Eb5 G5 Bb5 - G5 Eb5 | . C5 A4 F4 Eb4 - F4 A4 | '
         'Bb4 - F5 D5 C5 Bb4 G4 | G4 Bb4 D5 Eb5 G5 - . | Eb5 C5 - A4 C5 - G4 Eb4 | D4 F#4 A4 C5 Eb5 D5 C5 A4'),
        ('guitar', minor,
         'G4 - . Bb4 D5 Eb5 D5 - | F#5 D5 A4 F#4 . A4 C5 D5 | F5 D5 Bb4 G4 D4 G4 Bb4 D5 | E5 - G5 E5 . D5 Bb4 G4 | '
         'Eb4 G4 Bb4 C5 Eb5 G5 Bb5 G5 | A5 G5 Eb5 C5 A4 G4 D4 Eb4 | D4 - F#4 A4 C5 Eb5 D5 C5 | A4 - D4 F#4 . A4 C5 D5'),
        ('accordion', 'Cm F Bb Eb Am5 D Gm Gm',
         'Eb5 - G5 Eb5 C5 - . | A4 C5 Eb5 F5 A5 - G5 F5 | D5 - . Bb4 G4 F4 D4 F4 | G4 Bb4 D5 Eb5 - - . | '
         'C5 Eb5 - . A4 C5 Eb5 G5 | F#5 - Eb5 D5 C5 A4 F#4 D4 | G4 - . . D5 Eb5 D5 Bb4 | G4 -'),
    ]
    levels = (.79, .95, .96, .93, .95, 1, .98, .87, .96, 1, .9)
    for section, (lead, changes, tune) in enumerate(score):
        power = levels[section]
        _phrase(b, section * 8, lead, tune, (.211 if lead == 'guitar' else .161) * power,
                -.08 if lead == 'guitar' else .13, .585, .84 if lead == 'guitar' else .94)
        for i, symbol in enumerate(changes.split()):
            bar = section * 8 + i
            t = bar * 4
            chord, bass = [part.split() for part in book[symbol].split(':')]
            if bar == 87:
                b.note('bass', t, 'G2', 1.24, .317)
                b.chord('guitar', t, 'G3 Bb3 E4 A4 D5', 1.13, .088, -.32, .024)
                b.note('accordion', t, 'D4', .87, .062, .16)
                b.drum('kick', t, .088)
                b.drum('sleigh', t, .024, .28)
                break
            stop = section == 7 or bar in (0, 2, 86)
            walk = section in (3, 5, 6, 9) or i in (3, 7)
            if stop:
                b.note('bass', t, bass[0], .56, .318 * power)
                b.chord('guitar', t, chord, .33, .092 * power, -.36)
                b.drum('kick', t, .086)
                if i % 2:
                    b.drum('rim', t + 2.58, .032, .21)
                continue
            if walk:
                for j, note in enumerate(bass):
                    b.note('bass', t + j, note, .77, (.314 if j % 2 == 0 else .267) * power)
            else:
                b.note('bass', t, bass[0], 1.32, .312 * power)
                b.note('bass', t + 2, bass[1], 1.11, .288 * power)
            for beat in range(4):
                if beat == 3 and i == 7:
                    continue
                off = beat % 2
                at = t + beat + (.018 if off else 0)
                b.chord('guitar', at, chord if off else chord[:2],
                        .18 if off else .39, (.076 if off else .063) * power,
                        -.36, .012 if off else .023)
                if off:
                    b.drum('brush', at, .029 * power, .23)
                elif bar >= 4:
                    b.drum('kick', at, .062 * power)
                if section in (3, 5, 6, 9):
                    b.drum('hat', at, .013, .34)
            if i == 7:
                b.drum('rim', t + 3, .027, .28)
                b.drum('brush', t + 3.58, .022, -.18)
            elif section in (1, 4, 8, 10) and i % 2 == 0:
                b.drum('sleigh', t + 1.58, .019, -.23)
                b.drum('sleigh', t + 3, .013, .2)

    # Short calls, never a continuous pad. The middle break trades a bar
    # at a time; the final response comes back in contrary motion.
    for bar, part in [
        (0, '. . . . D4 Eb4 D4 | C4 - - A3'),
        (3, 'F#4 - - -'),
        (5, '. . . . Bb4 Db5 Bb4 G4'),
        (24, '. . . . Bb3 - D4 | F4 - - D4 B3 -'),
        (28, 'F4 - - G4 - | Bb4 - G4 -'),
        (43, '. . . . G4 A4 C5 Eb5'),
        (45, '. . . . Db5 - Bb4 G4'),
        (57, '. F#4 A4 C5 Eb5 D5 C5 A4'),
        (59, 'B4 D5 F5 Ab5 - F5 D5 B4'),
        (61, '. A4 C#5 E5 G5 E5 C#5 A4'),
        (62, '. . . . C5 Eb5 C5 A4 | F#4 -'),
        (73, '. . . . D4 F#4 A4 D5'),
        (75, '. . . . G4 Bb4 D5 E5'),
        (79, '. . . . F#5 Eb5 D5 C5'),
    ]:
        _phrase(b, bar, 'accordion', part, .118, .18, .585, .91)
    for bar, part in [
        (9, 'A3 F#4 A4 -'), (11, '. . Bb4 G4 E4'),
        (15, '. . . . . A4 C5 D5'), (18, '. . . . . F5 D5 Bb4'),
        (22, '. . . . . G4 Bb4 D5 | F#5 Eb5 D5'),
        (32, '. . . . . F5 Eb5 C5'), (35, '. . . . . G4 Bb4 Db5'),
        (38, '. . . . A3 Eb4 G4 A4'),
        (48, 'G3 Bb3 C4 D4'), (51, '. . . . . Bb4 D5 F5'),
        (55, '. . . . . D5 C5 A4'),
        (66, '. . . . . C5 Eb5 G5'), (69, '. . . . . G4 Bb4 D5'),
        (80, '. . . . . G4 Bb4 C5'), (83, '. . . . . G5 Eb5 D5'),
        (86, 'G5 - . . Bb4 A4 G4 D4'),
    ]:
        _phrase(b, bar, 'guitar', part, .156, -.04, .585, .8)
