"""Two original charts for the winter village."""


def tangerine_bossa(b):
    # The two low notes alternate under the syncopated upper guitar strings.
    harmony = {
        "D": ("D2", "A2", "F#3 B3 E4 A4"),
        "D7": ("D2", "A2", "F#3 C4 E4 B4"),
        "C#": ("C#2", "G2", "E3 B3 D4 G4"),
        "F#": ("F#2", "C#3", "E3 A#3 D4 G4"),
        "Bm": ("B1", "F#2", "D3 A3 C#4 F#4"),
        "B": ("B1", "F#2", "D#3 A3 C4 F#4"),
        "Em": ("E2", "B2", "G3 D4 F#4 B4"),
        "A": ("A2", "E2", "G3 C#4 E4 F#4"),
        "Ab": ("Ab2", "Eb2", "Gb3 C4 D4 F4"),
        "G": ("G2", "D2", "F#3 B3 D4 A4"),
        "Gm": ("G2", "D2", "E3 Bb3 D4 A4"),
        "F#m": ("F#2", "C#3", "E3 A3 C#4 G#4"),
        "Am": ("A2", "E2", "G3 C4 E4 B4"),
        "E": ("E2", "B2", "G#3 D4 F#4 C#5"),
        "Bb": ("Bb1", "F2", "D3 A3 C4 F4"),
    }
    # Four-bar pickup, theme, answer, subdominant bridge, vibes chorus,
    # a quieter duet, return and tag.
    chart = (
        "D Gm D A "
        "D C# F# Bm Em A D B "
        "Em Ab D F# Bm E Am D7 "
        "G Gm F#m B Em E Em A "
        "D C# F# Bm Em Ab D D7 "
        "G Gm D B Bb A Em A "
        "D C# F# Bm Em A D B "
        "Em A D D"
    ).split()
    assert len(chart) == b.bars
    for i, symbol in enumerate(chart):
        t = 4 * i
        root, fifth, voicing = harmony[symbol]
        if i == 55:
            b.note("bass", t, root, 1.27, .25)
            b.chord("guitar", t, voicing, 1.35, .074, -.31, .038)
            break
        quiet = i < 4 or 36 <= i < 40 or i >= 52
        lift = .72 if quiet else 1.07 if 28 <= i < 36 else .93
        b.note("bass", t, root, 1.46, .30 * lift)
        b.note("bass", t + 2.015, fifth, 1.22 if i % 4 == 3 else 1.59, .25 * lift)
        if i in (3, 11, 19, 27, 35, 43, 51, 53):
            nxt = harmony[chart[i + 1]][0]
            below = {"D2": "C#2", "G2": "F#2", "E2": "D#2"}
            b.note("bass", t + 3.53, below[nxt], .38, .20)

        # A two-bar partido alto response, with the last pluck anticipated.
        strokes = ((0, 1.1), (1.5, .82), (3, .92)) if i % 2 == 0 else (
            (.5, .89), (2, 1.04), (3.5, .72)
        )
        if quiet:
            strokes = ((0, 1.0), (2.5, .68))
        for at, level in strokes:
            length = min(3.92 - at, 1.28 if quiet else .69 if at % 1 else .94)
            b.chord("guitar", t + at, voicing, length, .073 * level, -.31, .013)
        if i >= 2:
            for j in range(8):
                b.drum("shaker", t + .5 * j + b.rng.uniform(.001, .018),
                       (.011 if j % 2 == 0 else .019) * lift, .36)
        if i >= 4 and i not in (36, 37, 54):
            for at in (0, 1.5, 2, 3.5):
                b.drum("kick", t + at, (.066 if at % 1 == 0 else .039) * lift)
            for at, level in strokes:
                b.drum("rim", t + at + .016, .026 * level * lift, -.16)
            for at in (1, 3):
                b.drum("brush", t + at + .02, .021 * lift, .10)
        if i in (3, 11, 19, 27, 35, 43, 51, 53):
            for at, level in ((2, .022), (2.5, .013), (3.5, .018)):
                b.drum("sleigh", t + at, level, .4)

    def phrase(start, voice, gain, pan, bars):
        for j, pattern in enumerate(bars):
            assert len(pattern.split()) == 8
            b.line(voice, (start + j) * 4 + .018, pattern,
                   gain * (1, .95, 1.03, .89)[j % 4], pan, gate=.91)

    phrase(0, "celesta", .13, .25, [
        ". . A4 D5 - . F#5 E5",
        "D5 - . Bb4 A4 - . .",
        ". F#4 A4 B4 - E5 . .",
        "C#5 - . . . . E4 A4",
    ])
    theme = [
        ". A4 D5 - F#5 E5 - .",
        "D5 - B4 G4 . E4 G4 B4",
        ". A#4 C#5 E5 - D5 C#5 .",
        "B4 - - . . A4 F#4 D4",
        ". E4 G4 B4 - . F#5 E5",
        "C#5 - . B4 A4 F#4 E4 .",
        ". F#4 A4 D5 - E5 B4 -",
        "A4 - . F#4 D#4 - . .",
    ]
    phrase(4, "flute", .147, .07, theme)
    phrase(12, "flute", .142, .07, [
        ". B4 E5 - G5 F#5 - .",
        "F5 - D5 C5 . Ab4 Gb4 .",
        ". F#4 A4 B4 - D5 E5 A4",
        "A#4 - . C#5 E5 - G5 F#5",
        "D5 - - . B4 . A4 F#4",
        "G#4 B4 . C#5 - B4 G#4 .",
        ". C5 B4 A4 . E5 - D5",
        "C5 - A4 F#4 - . . .",
    ])
    phrase(20, "flute", .15, .07, [
        "B4 - - A4 . G4 D5 -",
        "Bb4 - - A4 . G4 E5 -",
        "C#5 . A4 C#5 . E5 F#5 A5",
        "F#5 - D#5 - . C5 B4 .",
        "B4 - . G4 B4 . D5 E5",
        "G#5 - F#5 E5 . B4 C#5 -",
        "G4 A4 B4 . D5 - F#5 .",
        "E5 - - . . . . .",
    ])
    phrase(28, "vibes", .164, .22, [
        "F#4 A4 . E5 D5 B4 A4 F#4",
        ". G4 B4 D5 . E5 G5 B5",
        "A#5 - G5 . E5 D5 C#5 A#4",
        "B4 . F#4 A4 . B4 C#5 D5",
        "E5 G5 F#5 E5 . D5 B4 G4",
        "Ab4 C5 . D5 F5 - Eb5 C5",
        ". B4 F#4 B4 D5 E5 F#5 A5",
        "C6 - A5 F#5 E5 C5 . .",
    ])
    phrase(36, "flute", .124, .07, [
        ". D5 B4 - . . . .", ". D5 Bb4 - . . . .",
        ". A4 F#4 - . A4 B4 D5", "D#5 - - . . . . .",
        ". F5 D5 - . . . .", ". E5 C#5 - . . . .",
        ". B4 G4 - . F#4 G4 B4", "A4 - . . . . E4 A4",
    ])
    for i, response in ((36, "G4 B4 D5 A5"), (37, "G4 Bb4 D5 E5"),
                        (39, "C5 A4 F#4 D#4"), (40, "F4 A4 C5 D5"), (41, "E4 A4 B4 C#5")):
        b.line("vibes", i * 4 + 2, response, .13, .24)
    phrase(44, "flute", .15, .07, theme[:4] + [
        ". E4 G4 B4 D5 . E5 G5",
        "F#5 - . E5 C#5 B4 A4 E5",
        "F#5 - A5 F#5 E5 . D5 B4",
        "A4 - F#4 . D#4 F#4 A4 C5",
    ])
    phrase(52, "flute", .132, .07, [
        "B4 - . G4 E4 G4 B4 D5",
        "C#5 - . B4 A4 - . .",
        ". A4 D5 - F#5 E5 - .",
        "D5 - - . . . . .",
    ])
    for i, notes in ((3, "E6 A5"), (7, "D6 F#6"), (11, "F#6 B5"),
                     (19, "A5 C6"), (27, "E6 C#6"), (43, "C#6 E6"), (47, "D6 F#6")):
        b.line("bells", 4 * i + 2.25, notes, .048, -.17, step=.75)
    b.line("celesta", 216.5, "A5 D6 - . E6 - . D6 -", .085, .27)


def gingerbread(b):
    # Minor blues with a Dorian quick change, a chromatic turnaround and
    # a brighter eight-bar detour through the relative major.
    # Root, fifth, octave, minor seventh, electric piano shell, guitar dyad.
    shapes = {
        "Gm": ("G1", "D2", "G2", "F2", "Bb3 D4 F4 A4", "F4 Bb4"),
        "C": ("C2", "G2", "C3", "Bb2", "Bb3 D4 E4 A4", "E4 Bb4"),
        "Cm": ("C2", "G2", "C3", "Bb2", "Bb3 D4 Eb4 G4", "Eb4 Bb4"),
        "Db": ("Db2", "Ab2", "Db3", "B2", "B3 Eb4 F4 Ab4", "F4 B4"),
        "Eb": ("Eb2", "Bb2", "Eb3", "Db3", "G3 Bb3 Db4 F4", "Db4 G4"),
        "D": ("D2", "A2", "D3", "C3", "F#3 Bb3 C4 Eb4", "C4 F#4"),
        "F": ("F2", "C3", "F3", "Eb3", "A3 D4 Eb4 G4", "Eb4 A4"),
        "Bb": ("Bb1", "F2", "Bb2", "A2", "A3 C4 D4 F4", "D4 A4"),
        "A": ("A1", "Eb2", "A2", "G2", "G3 C4 Eb4 A4", "C4 G4"),
    }
    blues = "Gm C Gm Gm Cm Db Gm Gm Eb D Gm D "
    chart = ("Gm Gm C D " + blues + "Cm F Bb Bb Cm F A D " + blues + blues +
             "Cm D Gm Gm").split()
    assert len(chart) == b.bars
    for i, symbol in enumerate(chart):
        root, fifth, octave, seventh, shell, strings = shapes[symbol]
        t = i * 4
        if i == 51:
            b.note("bass", t, root, 1.16, .33)
            b.chord("rhodes", t, "Bb3 D4 E4 A4", 1.29, .082, -.24)
            b.chord("guitar", t, "G4 D5", .67, .075, .38)
            b.drum("kick", t, .082)
            b.drum("sleigh", t, .032, .31)
            break

        bridge = 16 <= i < 24
        solo = 24 <= i < 36
        stop = i in (3, 15, 23, 35, 47, 50)
        # Sparse downbeats make room for the pickup after each break.
        weight = .78 if i < 2 or bridge else .89 if solo else 1
        groove = (
            ((0, root, .67), (.77, fifth, .17), (1.52, octave, .33),
             (2.27, seventh, .44), (3.02, fifth, .41), (3.77, octave, .15)),
            ((0, root, 1.12), (1.52, fifth, .29), (1.78, seventh, .16),
             (2.03, octave, .73), (3.52, fifth, .34)),
        )[i % 2]
        if bridge:
            groove = ((0, root, 1.28), (1.52, fifth, .38), (2, octave, .9), (3.27, seventh, .54))
        if stop:
            groove = ((0, root, .38), (.77, octave, .36), (1.52, fifth, .37))
        for at, pitch, length in groove:
            b.note("bass", t + at, pitch, length, (.327 if at == 0 else .268) * weight)
        for at in ((0, .77, 1.52) if stop else (0, 1.52, 2 if i % 2 else 2.27)):
            b.drum("kick", t + at, .085 * weight)
        for at in ((1,) if stop else (1, 3)):
            b.drum("snap", t + at + .028, .033 * weight, -.07)
            b.drum("brush", t + at + .013, .041 * weight, .06)
        if i % 2 == 0 and not bridge:
            b.drum("rim", t + 2.76, .018, -.21)
        for j in range(4 if stop else 8):
            b.drum("hat", t + j * .5 + b.rng.uniform(.002, .018),
                   (.013 if j % 2 == 0 else .021) * weight, .26)
        if i % 4 == 2 or (bridge and not stop):
            for at in (.52, 1.78, 2.52, 3.52):
                b.drum("sleigh", t + at, .018 if at != 1.78 else .012, -.34)
        if stop and i != 50:
            for at, gain in ((3, .04), (3.26, .029), (3.75, .045)):
                b.drum("tom", t + at, gain, -.16)
            b.drum("sleigh", t + 3.51, .024, .3)

        chops = (.52, 1.27, 2.52, 3.77) if i % 2 == 0 else (.27, 1.52, 2.77, 3.52)
        if i >= 2:
            for at in ((.77, 1.52) if stop else chops):
                b.chord("guitar", t + at, strings, .135, .068 * weight, .39, .012)
        if solo:
            # Switch accompaniment when the keyboard players trade places.
            b.chord("organ", t + .05, shell, 1.61 if stop else 2.43, .026, .04)
        elif i not in (7, 11, 19, 37, 39, 41, 43, 45):
            stabs = (0, 1.52) if stop else ((0, 2.26) if i % 2 == 0 else (.77, 2.52))
            for at in stabs:
                b.chord("rhodes", t + at, shell, 1.18 if bridge else .41,
                        .071 * weight, -.24, .009)
        if i in (4, 16, 24, 36):
            b.drum("crash", t, .021, .13)

    # Sixteenth-note groups, laid slightly behind the bass. The short
    # four-note answer is picked up by a different voice on the last chorus.
    def riff(i, pattern, voice="organ", gain=.151):
        assert len(pattern.split()) == 16
        b.line(voice, i * 4 + .027, pattern, gain,
               -.22 if voice == "rhodes" else .05, swing=.54, gate=.84, step=.25)

    riff(0, "G4 - . Bb4 C5 . Db5 D5 - . . . . . . .", gain=.128)
    riff(1, ". . . . . . . . F5 . D5 . Bb4 - G4 .", "rhodes", .18)
    riff(2, ". G4 Bb4 . C5 - . E5 - . G5 F5 E5 . C5 .")
    riff(3, "D5 . . F#4 . . A4 . . . . . C5 . D5 F5")
    head = [
        "G5 - . D5 F5 . D5 . . . Bb4 C5 Db5 D5 - .",
        ". . . . . G4 Bb4 . C5 - . E5 . . C5 .",
        "G4 . Bb4 C5 . Db5 D5 - . . F5 . D5 . Bb4 .",
        "G4 - - . . . . . . . . . . . . .",
        "C5 - . G4 Bb4 . G4 . . . Eb4 G4 Bb4 C5 - .",
        ". . . Ab4 B4 . Db5 . . Eb5 F5 . Ab5 - F5 .",
        "G5 . . D5 F5 . D5 - . . . . Bb4 D5 F5 .",
        "G5 - . . . . . . . . . . . . . .",
        "G5 - . F5 Eb5 . Db5 . Bb4 - . G4 . . . .",
        ". . . F#4 A4 . C5 . Eb5 - D5 . C5 . A4 .",
        "Bb4 . G4 - . . D5 . . Bb4 G4 . F4 - G4 .",
        "A4 - . C5 . . F#4 . . . . . A4 C5 D5 .",
    ]
    for j, melody in enumerate(head):
        riff(4 + j, melody)
    for i, notes in ((7, "D5 . F5 G5 - ."), (11, "Bb4 . C5 Db5 D5 ."),
                     (39, "Bb4 . G4 F4 D4 ."), (43, "G4 . Bb4 C5 D5 F5")):
        b.line("rhodes", i * 4 + 1.5, notes, .19, -.22, step=.375, gate=.76)

    for j, notes in enumerate([
        "G4 - Bb4 C5 . Eb5 - D5", "C5 A4 . F4 - . G4 A4",
        "Bb4 - D5 F5 . C5 - D5", "A4 - . . . . . .",
        "C5 - Eb5 G5 . F5 - Eb5", "A5 G5 . F5 - . D5 C5",
        "Eb5 - C5 . A4 G4 . C5", "F#4 - . A4 - . C5 D5",
    ]):
        b.line("organ", 64 + 4 * j, notes, .134, .05, swing=.55, gate=.94)
    b.line("rhodes", 77.5, "D5 F5 A5 C6 A5 F5", .183, -.22, step=1/3)
    for j, notes in enumerate([
        ". . D4 . G4 Bb4 C5 . Db5 D5 F5 . G5 - . .",
        ". E5 C5 . Bb4 G4 . E4 G4 - . . D5 C5 Bb4 .",
        "A4 Bb4 . D5 . F5 . A5 G5 . F5 D5 . C5 Bb4 .",
        "G4 - . . . . . . . . D4 F4 G4 Bb4 C5 .",
        "Eb5 - . G5 Bb5 . G5 . Eb5 . D5 C5 . . Bb4 G4",
        "Ab4 B4 Db5 . Eb5 F5 . Ab5 - . F5 . Eb5 Db5 B4 .",
        "Bb4 . D5 . F5 G5 Bb5 . A5 . G5 F5 . D5 C5 .",
        "Bb4 G4 . . . . . . . D4 G4 Bb4 C5 . Db5 D5",
        "Eb5 - . G5 . Bb5 . G5 F5 . Eb5 Db5 . Bb4 G4 .",
        "F#4 A4 C5 . Eb5 D5 C5 . Bb4 - A4 . F#4 A4 C5 .",
        "D5 F5 . G5 . . D5 Bb4 . G4 D4 . F4 G4 Bb4 .",
        "A4 - . F#4 . . D4 . . . . . . . . .",
    ]):
        riff(24 + j, notes, "rhodes", .204)
    b.line("organ", 142, "A4 C5 D5 F5", .134, .05)
    for j, melody in enumerate(head):
        if j in (1, 5, 9):
            riff(36 + j, melody, "rhodes", .198)
        elif j == 11:
            riff(47, "A4 - . C5 . . D5 . . . . . F#5 G5 A5 .")
        else:
            riff(36 + j, melody)
            if j in (0, 4, 8):
                b.note("organ", 144 + j * 4 + .027, ("Bb4", "Eb4", "Bb4")[j // 4], .39, .062, .12)
    riff(48, "Bb5 . G5 . Eb5 - . C5 . Bb4 G4 . C5 . Eb5 .")
    riff(49, "F#5 . D5 . C5 - . A4 . F#4 A4 . C5 D5 F5 .")
    riff(50, "G5 - . D5 . . Bb4 - . . . . G4 Bb4 Db5 D5")
    b.note("organ", 204.02, "G5", 1.21, .149, .05)
