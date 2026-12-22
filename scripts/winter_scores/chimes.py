"""Before the Chimes, A minor to C major. Five beats grouped as three plus two."""


def silver_chimes(b):
    # A clock on the left answers the celesta on the right, one beat late.
    book = {
        "Am": ("A1", "E2", "G3 B3 C4 E4"),
        "Ag": ("G2", "E2", "A3 B3 C4 E4"),
        "F":  ("F2", "C2", "A3 C4 E4 G4"),
        "Bm": ("B1", "F2", "A3 D4 F4"),
        "E":  ("E2", "B1", "G#3 D4 F4 B4"),
        "Em": ("E2", "B1", "G3 B3 D4 F#4"),
        "A":  ("A1", "E2", "G3 Bb3 C#4 E4"),
        "Dm": ("D2", "A1", "F3 A3 C4 E4"),
        "G":  ("G2", "D2", "F3 A3 B3 E4"),
        "C":  ("C2", "G2", "E3 A3 D4 G4"),
        "C7": ("C2", "E2", "E3 Bb3 D4 G4"),
        "Fm": ("F2", "C2", "Ab3 C4 D4 G4"),
    }
    verse = "Am Ag F E Dm Am Bm E"
    bridge = "Dm G C C7 F Fm Em A"
    theme = [
        "E5 - B4 C5 - . A4 - G4 A4", "E5 - - D5 C5 - B4 -",
        "A4 - E5 G5 - E5 C5 - A4 -", ". B4 D5 F5 E5 - - . B4 D5",
        "F5 - E5 D5 - . A4 - C5 D5", "E5 - - - C5 B4 A4 - G4 -",
        "F4 A4 B4 D5 - . F5 - E5 D5", "B4 - G#4 - . B4 E5 - - .",
    ]
    reply = [
        ". E4 A4 B4 C5 - E5 - C5 B4", "A4 - - G4 B4 D5 E5 - . D5",
        "C5 A4 G4 A4 - E4 F4 - A4 C5", "D5 - B4 G#4 B4 - E4 - . .",
        ". F4 A4 C5 E5 - F5 - D5 C5", "E5 C5 - B4 A4 - . E4 G4 A4",
        "D5 - F5 E5 D5 - B4 - . A4", "G#4 B4 D5 E5 F5 - E5 - . E4",
    ]
    middle = [
        "F4 - - A4 E5 - D5 - - C5", "B4 - - - A4 B4 G4 - D4 -",
        "E4 G4 B4 - D5 - A4 - . .", "G4 - - Bb4 D5 - C5 - G4 -",
        "A4 C5 E5 - - A5 G5 E5 - C5", "Ab4 - C5 D5 - F5 G5 - F5 D5",
        "E5 - - . B4 G4 D4 - E4 G4", "Bb4 - - G4 E4 - C#4 - . E4",
    ]
    solo = [
        ". . A4 E5 F5 G5 E5 - C5 D5", "F5 D5 B4 G4 E4 - . A4 B4 D5",
        "E5 G5 - E5 C5 A4 B4 D5 E5 -", ". C5 D5 Bb4 G4 - E4 D4 G4 Bb4",
        "A4 - C5 E5 G5 A5 . G5 E5 C5", "D5 Ab4 C5 - G4 D4 F4 G4 Ab4 C5",
        "B4 - G4 F#4 E4 D4 . E4 G4 B4", "C#5 E5 - G5 E5 C#5 Bb4 G4 E4 -",
    ]
    # The last five tolls count down to the major-sixth chord.
    tag = ["F5 - D5 E5 - . C5 - A4 F4", "G4 - D5 B4 - G4 F4 - . D4",
           "E4 - G4 - A4 - D5 - B4 -", "C5 - - - ."]
    sections = [
        ("celesta", "Am Ag F E", ["E5 - C5 - A4 - . . G4 A4", "B4 - - . E5 - D5 -",
                                "C5 - E5 - G5 - . . A5 G5", "F5 - D5 B4 - . G#4 - B4 -"]),
        ("vibes", verse, theme),
        ("piano", verse, reply),
        ("clarinet", bridge, middle),
        ("piano", bridge, solo),
        ("celesta", "Dm G C C7 F Fm Bm E", middle[:6] + theme[-2:]),
        ("vibes", "Am Ag F E Dm G C C", theme[:4] + tag),
    ]
    gains = {"celesta": .138, "piano": .204, "clarinet": .17, "vibes": .161}
    bar = 0
    for part, (voice, chords, tune) in enumerate(sections):
        for i, (symbol, phrase) in enumerate(zip(chords.split(), tune, strict=True)):
            root, fifth, keys = book[symbol]
            t = bar * 5
            final = bar == b.bars - 1
            soft = part == 0 or (part == 5 and i < 4)
            level = .78 if soft else 1
            b.line(voice, t, phrase, gains[voice], .14, swing=.535, gate=.94)
            b.note("bass", t, root, 2.45 if final else 1.33, .30 * level)
            b.chord("rhodes", t + (0 if soft or final else .52), keys,
                    2.34 if soft or final else .95, .061 * level, -.29, .039)
            if final:
                b.note("chime", t, "C4", 2, .131, -.21)
                b.chord("celesta", t + .32, "E5 G5 A5 D6", 1.6, .057, .32, .114)
                b.drum("crash", t, .018)
                break
            b.note("bass", t + 3, fifth, 1.11, .26 * level)
            if not soft:
                b.chord("rhodes", t + (3.53 if i % 2 else 3), keys.split()[1:],
                        .68, .071, -.29)
                b.drum("kick", t, .077)
                b.drum("brush", t + 3, .035, .21)
                b.drum("swish", t + .67, .012, .15)
                for pos in (0, 1, 1.55, 2.55, 3, 4) if part == 4 else (0, 1.55, 2, 3, 4.55):
                    b.drum("ride", t + pos, .026 if pos in (0, 3) else .017, -.29)
                if i in (3, 7):
                    b.drum("tom", t + 4, .041)
                    b.drum("brush", t + 4.55, .033, .25)
            if part == 0 or (part == 5 and i < 4):
                b.note("chime", t + 1, keys.split()[-2], 2.25, .085, -.24)
            if part in (1, 2, 6) and i % 2 == 0:
                b.drum("sleigh", t + 3, .022, .34)
                b.drum("sleigh", t + 4.55, .014, .31)
            if part in (2, 3) and i % 2 == 1:
                b.note("celesta", t + 3.55, keys.split()[-1], 1.22, .095, .41)
            if part == 6 and i == 6:
                b.line("chime", t, "G4 E4 D4 A3 G3", .112, -.23, step=1)
                for beat in range(5):
                    b.drum("rim", t + beat, .024, -.46 if beat % 2 else .46)
            bar += 1
    assert bar + 1 == b.bars
