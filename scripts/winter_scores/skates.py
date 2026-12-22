"""Two winter club charts. Each melody row is one bar of eighth notes."""


def skate_race(b):
    # 4-bar count-in on the keys, six laps of a quick-change Bb blues and a tag.
    swing = .61
    # Rootless piano shells and the four-beat walking line into the next change.
    book = {
        'I': ('D3 G3 C4 F4', 'Bb1 D2 F2 D2'),
        'IV': ('G3 Bb3 Db4 F4', 'Eb2 G2 Db2 B1'),
        'home': ('G3 C4 D4 F4', 'Bb1 D2 F2 E2'),
        'iiV': ('Ab3 C4 Eb4 G4', 'F2 C2 Bb1 D2'),
        'sub': ('G3 Db4 F4', 'Eb2 Bb1 Db2 Eb2'),
        'dim': ('G3 Bb3 Db4 E4', 'E2 G2 Bb2 Eb2'),
        'third': ('G3 Bb3 D4 F4', 'D2 F2 Bb1 Ab1'),
        'VI': ('B3 F4 Ab4', 'G1 B1 D2 Db2'),
        'ii': ('Eb3 G3 Bb3 D4', 'C2 Eb2 G2 Gb2'),
        'V': ('Eb3 G3 A3 D4', 'F2 A2 C3 Db3'),
        'turn': ('F3 A3 C4 E4', 'D2 A1 G1 B1'),
        'back': ('G3 Bb3 D4 Eb4', 'C2 Eb2 F2 A1'),
        'minor': ('Gb3 Bb3 Db4 F4', 'Eb2 Gb2 Ab2 A2'),
    }
    split = {'iiV': 'Ab3 C4 D4 F4', 'turn': 'F3 Ab3 B3 D4', 'back': 'G3 A3 D4 Eb4'}
    route = 'I IV home iiV sub dim third VI ii V turn back'.split()

    def keys(at, notes, gain=.19):
        b.line('piano', at, notes, gain, -.22, swing=swing, gate=.78)

    def reed(at, notes, gain=.16):
        b.line('clarinet', at, notes, gain, .16, swing=swing, gate=.88)

    def skid(at, gain):
        for i, dt in enumerate((0, .34, .67)):
            b.drum('brush', at + dt, gain * (.62 + .18*i), -.11)

    # A bent blue third, repeated sixth and a half-beat gap before the answer.
    head = [
        '. F4 Db5 D5 F5 - G5 .', 'G5 - F5 Eb5 . Bb4 G4 .',
        '. F4 Db5 D5 F5 - D5 .', 'C5 - Ab4 . Bb4 C5 D5 .',
        '. Bb4 Gb5 G5 Bb5 - G5 .', 'E5 - Db5 Bb4 . G4 Bb4 .',
        'D5 - . Bb4 C5 D5 F5 .', 'Ab5 - G5 F5 D5 B4 . .',
        '. G4 Eb5 - D5 C5 . G4', 'A4 C5 Eb5 G5 . F5 D5 C5',
        'F5 . D5 - . B4 D5 F5', 'Eb5 - C5 . A4 . . .',
    ]
    reply = [
        'Bb4 D5 F5 . . F5 G5 Bb5', '. G5 . F5 Db5 C5 Bb4 G4',
        'F4 . Bb4 D5 . F5 G5 F5', 'Eb5 C5 Ab4 F4 . D4 F4 Ab4',
        'G4 Bb4 Db5 F5 . G5 F5 Eb5', 'E5 G5 Bb5 . G5 E5 Db5 Bb4',
        '. D5 F5 - G5 F5 D5 C5', 'B4 D5 F5 Ab5 G5 . . D5',
        'Eb5 G5 Bb5 G5 Eb5 D5 C5 .', '. C5 F5 A5 G5 Eb5 C5 A4',
        'D5 F5 A5 F5 . Ab5 G5 D5', 'C5 . Eb5 G5 A5 G5 F5 Eb5',
    ]
    chase = [
        'D5 . F5 G5 . . Bb5 .', 'Db6 - Bb5 . G5 F5 Eb5 .',
        'D5 . . F5 D5 . Bb4 .', 'Ab4 C5 Eb5 F5 . D5 F5 Ab5',
        'G5 - . . F5 Db5 Bb4 .', 'Gb4 Bb4 Db5 . F5 - Eb5 .',
        '. F4 Bb4 D5 F5 D5 C5 Bb4', 'B4 . D5 . F5 Ab5 G5 .',
        'G5 . . Eb5 . C5 . G4', '. A4 C5 Eb5 G5 A5 C6 .',
        'A5 F5 D5 . B4 D5 F5 .', 'G5 - Eb5 C5 . A4 C5 A4',
    ]
    shout = [
        'Bb4 . D5 . F5 - - .', 'G5 . F5 . Eb5 - - .',
        'D5 . Bb4 . G4 - - .', 'F4 . Ab4 . Bb4 C5 D5 F5',
        'G5 - - Gb5 F5 . Db5 .', 'Bb4 - - . Db5 E5 G5 .',
        'Bb5 - A5 G5 F5 . D5 .', 'B4 - . . D5 F5 Ab5 .',
        'G5 - . D5 Eb5 G5 . .', 'C6 - A5 G5 . F5 Eb5 C5',
        'D5 . F5 . G5 . B5 .', 'Bb5 G5 Eb5 C5 A4 . . .',
    ]
    # The left hand alternates fifths and sixths in the exposed boogie breaks.
    boogie = [
        'Bb2 F3 Bb2 G3 Bb2 Ab3 G3 F3', 'Eb3 Bb3 Eb3 C4 Eb3 Db4 C4 Bb3',
        'Bb2 F3 Bb2 G3 Bb2 Ab3 G3 F3', 'F3 C4 F3 Ab3 Bb2 F3 Bb2 Ab3',
        'Eb3 Bb3 Eb3 C4 Eb3 Db4 C4 Bb3', 'E3 G3 Bb3 G3 Db4 Bb3 G3 E3',
        'D3 F3 Bb3 F3 D3 G3 F3 D3', 'G2 D3 G2 E3 G2 F3 E3 D3',
        'C3 G3 C3 A3 C3 Bb3 A3 G3', 'F2 C3 F2 D3 F2 Eb3 D3 C3',
        'D3 A3 F3 D3 G2 D3 G2 F3', 'C3 G3 Bb3 G3 F2 C3 Eb3 A2',
    ]
    for n in range(4):
        t = 4*n
        keys(t, boogie[n if n < 3 else 11], .128)
        if n < 3:
            keys(t, reply[n], .178)
        else:
            reed(t, '. . . . F4 G4 A4 C5')
            skid(t+2, .039)
        b.drum('sleigh', t+1, .018, .34)
        b.drum('sleigh', t+3, .021, .34)

    for lap, dynamic in enumerate((.96, .88, .91, .86, 1.04, .98)):
        for n, change in enumerate(route):
            t = 16 + 48*lap + 4*n
            if n == 5 and lap in (1, 3):
                change = 'minor'
            shell, walk = book[change]
            stop = lap == 4 and n < 4
            if lap == 0:
                reed(t, head[n])
            elif lap == 1:
                keys(t, reply[n])
                if n in (1, 5, 9):
                    reed(t, ('Bb4 - - . G4 - - .' if n != 9 else 'A4 - - . C5 - - .'), .106)
            elif lap == 2:
                # Two-bar trades; on the second turn the piano echoes the reed.
                if n % 4 < 2:
                    reed(t, shout[n], .151)
                else:
                    keys(t, chase[n], .202)
            elif lap == 3:
                reed(t, chase[n], .148)
            elif lap == 4:
                reed(t, shout[n], .168)
                if stop:
                    keys(t+2, ('. . D5 F5', '. . Bb4 G4', '. . G4 D4', '. . . .')[n])
            else:
                reed(t, head[n] if n < 6 else chase[n], .165)
                if n in (1, 3, 5):
                    keys(t+2, ('. G5 Bb5 G5' if n != 3 else '. Ab5 F5 D5'), .161)

            if stop:
                b.chord('piano', t, shell, .44, .093, -.21)
                b.note('bass', t, walk.split()[0], .56, .34)
                b.drum('kick', t, .088)
                b.drum('rim', t+1, .036, -.14)
                b.drum('sleigh', t+1+swing, .022, .31)
                continue

            if (lap == 1 and n != 5) or (lap == 5 and n < 4):
                keys(t, boogie[n], .103)
            else:
                punches = ((0, 2+swing), (swing, 3), (1, 2+swing), (swing, 2))[(n+lap) % 4]
                for beat in punches:
                    notes = split.get(change, shell) if beat >= 2 else shell
                    b.chord('piano', t+beat, notes, .38 if beat%1 else .52,
                            .063*dynamic, -.22, strum=.009)

            for i, note in enumerate(walk.split()):
                if lap == 1 and i % 2:
                    continue
                length = 1.58 if lap == 1 else (.69 if i == 3 else .86)
                b.note('bass', t+i, note, length, dynamic*(.326 if i % 2 == 0 else .282))
            for beat in (0, 2):
                b.drum('kick', t+beat, (.081 if not beat else .06)*dynamic)
                if not (n == 11 and beat == 2):
                    b.drum('brush', t+beat+1, .039*dynamic, -.15)
                b.drum('hat', t+beat+1, .019, -.32)
                if lap != 2 or n%4 < 2:
                    b.drum('ride', t+beat, .019, .27)
                    b.drum('ride', t+beat+1, .023, .27)
                    b.drum('ride', t+beat+1+swing, .012, .27)
                if lap in (0, 4, 5) or n in (3, 7, 11):
                    b.drum('sleigh', t+beat+swing, .017, .38)
                    b.drum('sleigh', t+beat+1, .022, .38)
            if n == 11:
                skid(t+3, .041)
            elif n in (3, 7) and lap != 1:
                b.drum('rim', t+3+swing, .027, -.12)

    # Three false finishes, then land on a bright sixth-ninth.
    for i, (notes, low, shell) in enumerate((
        ('Bb4 . Db5 D5 F5 - G5 .', 'Bb1', 'D3 G3 C4 F4'),
        ('Bb5 . G5 F5 Db5 - Bb4 .', 'Eb2', 'G3 Db4 F4'),
        ('A4 C5 Eb5 G5 F5 . . .', 'F2', 'Eb3 A3 D4 G4'),
    )):
        t = 304 + i*4
        reed(t, notes)
        b.note('bass', t, low, 1.43, .32)
        b.chord('piano', t, shell, 1.08, .078, -.22)
        b.drum('kick', t, .08)
        b.drum('sleigh', t+1, .023, .31)
        if i < 2:
            keys(t+2, '. D5 F5 G5' if not i else '. Db5 Bb4 G4', .164)
        else:
            skid(t+2, .039)
    b.chord('piano', 316, 'Bb2 F3 G3 C4 D4 F4', 1.18, .076, -.19)
    b.note('clarinet', 316, 'Bb4', 1.06, .16, .16)
    b.note('bass', 316, 'Bb1', 1.42, .34)
    b.drum('crash', 316, .021, .18)


def after_midnight(b):
    # Db major. A four-note chime (Ab–C–F–Eb) floats over the changes.
    # Each entry: piano voicing, two bass notes, divided string section.
    changes = {
        'Db': ('F3 Ab3 C4 Eb4', 'Db2 Ab1', 'Ab3 Eb4 F4'),
        'Six': ('F3 Bb3 Db4 Eb4', 'Db2 C2', 'Ab3 Db4 F4'),
        'Fm': ('Ab3 C4 Eb4 G4', 'F2 C2', 'C4 Eb4 G4'),
        'Bb': ('Ab3 B3 D4 G4', 'Bb1 D2', 'Ab3 D4 G4'),
        'Bbm': ('Ab3 C4 Db4 F4', 'Bb1 F2', 'Ab3 Db4 F4'),
        'Ebm': ('Gb3 Bb3 Db4 F4', 'Eb2 Bb1', 'Bb3 Db4 F4'),
        'Ab': ('Gb3 Bb3 C4 F4', 'Ab1 C2', 'Gb3 C4 F4'),
        'Alt': ('Gb3 A3 C4 E4', 'Ab1 C2', 'Gb3 C4 E4'),
        'DbF': ('Ab3 C4 Db4 Eb4', 'F2 Ab1', 'Ab3 Db4 Eb4'),
        'Gb': ('F3 Bb3 Db4 Ab4', 'Gb2 Db2', 'Bb3 Db4 F4'),
        'Gbm': ('Gb3 A3 Db4 Eb4', 'Gb2 A1', 'A3 Db4 Eb4'),
        'Db7': ('F3 B3 Eb4 Ab4', 'Db2 F2', 'Ab3 B3 Eb4'),
        'Cm': ('Gb3 Bb3 C4 Eb4', 'C2 Gb2', 'Bb3 Eb4 Gb4'),
        'F7': ('A3 Db4 Eb4 Gb4', 'F2 A1', 'A3 Eb4 Gb4'),
        'Eb': ('G3 Bb3 Db4 F4', 'Eb2 G2', 'Bb3 Db4 F4'),
        'End': ('F3 Bb3 Db4 Ab4', 'Db2 Ab1', 'Ab3 Db4 F4'),
    }
    # The trumpet rests during the prologue and the first half of the bridge.
    # Lowercase p marks the piano taking the melody rather than a brass pickup.
    score = [
        ('Db', 'p. Ab4 C5 - F5 - Eb5 -'),
        ('Gbm', 'pDb5 - - . A4 Bb4 Db5 -'),
        ('DbF', 'pC5 - Ab4 Eb4 F4 - - .'),
        ('Ab', '. . . . . . Ab3 C4'),

        ('Db', 'F4 - - - Eb4 - . Ab3'),
        ('Bbm', 'C4 - Db4 F4 Ab4 - - .'),
        ('Ebm', 'Gb4 - - F4 Eb4 - Bb3 .'),
        ('Ab', 'C4 - - - . . Ab3 C4'),
        ('Fm', 'G4 - - - F4 Eb4 C4 .'),
        ('Bb', 'D4 - F4 - G4 - Ab4 .'),
        ('Ebm', 'Bb4 - - Ab4 F4 - Gb4 -'),
        ('Alt', 'E4 - - C4 . . Ab3 C4'),

        ('Six', 'F4 - - Ab4 Eb4 - Db4 .'),
        ('Db7', 'B3 - Eb4 F4 Ab4 - - .'),
        ('Gb', 'Bb4 - - Ab4 Gb4 - F4 -'),
        ('Gbm', 'Eb4 - - . . . A3 Db4'),
        ('DbF', 'C4 - - Eb4 F4 - Ab4 .'),
        ('Bb', 'G4 - . F4 D4 - B3 .'),
        ('Ebm', 'Bb3 - Eb4 Gb4 F4 - Db4 -'),
        ('Ab', 'C4 - - - - . . .'),

        ('Cm', 'pEb5 - Gb5 - Bb5 - Gb5 Eb5'),
        ('F7', 'pDb5 - - C5 A4 . C5 Eb5'),
        ('Bbm', 'pF5 - - Ab5 C6 - Bb5 Ab5'),
        ('Eb', 'pG5 - F5 Db5 Bb4 - . .'),
        ('Ebm', '. . Bb3 Db4 F4 - Bb4 -'),
        ('Gbm', 'A4 - - Gb4 Eb4 - Db4 .'),
        ('Fm', 'C4 - Eb4 G4 Ab4 - C5 -'),
        ('Alt', 'B4 - Ab4 Gb4 E4 - Ab3 C4'),

        ('Db', 'F4 - - - Eb4 - Ab4 .'),
        ('Bbm', 'C5 - - Bb4 Ab4 - F4 .'),
        ('Ebm', 'Gb4 - F4 Eb4 Db4 - Bb3 .'),
        ('Ab', 'C4 - - - . . Ab3 C4'),
        ('Fm', 'G4 - - Ab4 F4 - Eb4 .'),
        ('Bb', 'D4 - F4 G4 Ab4 - F4 -'),
        ('Ebm', 'Eb4 - - Db4 Bb3 - Gb3 .'),
        ('Ab', 'Ab3 - - - . . Ab3 C4'),

        ('Six', 'F4 - - - Eb4 - Db4 .'),
        ('Gbm', 'A3 - - Db4 Eb4 - - .'),
        ('DbF', 'F4 - Eb4 - . . . .'),
        ('End', 'Db4 - - . . . . .'),
    ]
    answers = {
        3: 'F5 Eb5 C5 Ab4', 5: '. C5 Db5 Ab5', 7: 'F5 Eb5 C5 .',
        9: '. Ab4 B4 D5', 11: 'C5 A4 . .', 13: '. F5 Eb5 B4',
        15: 'A4 Db5 Eb5 .', 17: '. F5 D5 B4', 19: '. C5 F5 Ab5',
        25: '. Eb5 Db5 A4', 28: '. Ab4 C5 F5', 31: 'C5 Bb4 . .',
        34: '. F5 Db5 Bb4', 36: '. Ab4 Db5 F5', 38: 'Ab4 C5 Eb5 .',
    }
    # Swells are paced over pairs of bars. Keep space around the trumpet attack.
    for n, (symbol, phrase) in enumerate(score):
        t = 4*n
        voicing, low, pad = changes[symbol]
        level = (.76, .83, .9, .92, .95, .91, 1, .96, .87, .73)[n//4]
        lead = phrase.startswith('p')
        if lead:
            b.line('piano', t, phrase[1:], .199*level, -.17, swing=.545, gate=.94)
        else:
            b.line('trumpet', t+.024, phrase, .164*level, .105, swing=.546, gate=.972)
        if n == 39:
            b.note('bass', t, 'Db2', 1.53, .235)
            b.chord('piano', t, 'Db3 Ab3 F4 Bb4 Eb5 Ab5', 1.38, .057, -.18, strum=.046)
            b.chord('strings', t, pad, 1.32, .017, .24, strum=.041)
            b.note('bells', t+.23, 'Db6', .66, .037, -.35)
            break

        if n in answers:
            b.line('piano', t+2, answers[n], .143*level, -.17, swing=.545, gate=.86)
        # When the right hand takes a solo the left hand pares down to two notes.
        if lead:
            b.chord('piano', t, voicing.split()[:2], 2.71, .073*level, -.24, strum=.036)
        else:
            onset = (0, .54, .02, .98)[n%4] if n < 36 else .05
            b.chord('piano', t+onset, voicing, 1.76 if n in answers else 2.24,
                    .066*level, -.22, strum=.034)
            if n not in answers and n%3 == 0 and onset < .1 and n < 36:
                b.chord('piano', t+2.55, voicing.split()[1:], .84, .043, -.22, strum=.023)
        if n in (1, 2, 3) or 10 <= n <= 18 or 22 <= n <= 27 or n >= 32:
            b.chord('strings', t+.17, pad, 3.65, (.022 if n < 36 else .018)*level, .24, strum=.052)
        if n in (0, 7, 15, 23, 31, 37):
            high = {0:'Ab6', 7:'C6', 15:'Eb6', 23:'G6', 31:'F6', 37:'Db6'}[n]
            b.note('bells', t+(.54 if n == 0 else 2.56), high, .76, .043*level, -.38)
        if n < 2:
            continue
        root, reply_note = low.split()
        moving = 20 <= n <= 27
        single = n in (2, 7, 15, 19, 31, 36, 37, 38)
        b.note('bass', t, root, 3.42 if single else 1.69, .299*level)
        if not single:
            b.note('bass', t+2.012, reply_note, .78 if moving else 1.48, .248*level)
        if moving:
            approach = ('E2', 'B1', 'D2', 'E2', 'F2', 'Gb2', 'G1', 'C2')[n-20]
            b.note('bass', t+3.018, approach, .77, .237*level)
        if n >= 36:
            continue
        for beat in (0, 2):
            b.drum('swish', t+beat, .018*level, -.26 if not beat else .21)
            b.drum('brush', t+beat+1.018, (.024 if not beat else .032)*level, -.12)
            if n >= 4:
                b.drum('kick', t+beat, (.049 if not beat else .035)*level)
                b.drum('hat', t+beat+1, .012*level, .28)
            if moving:
                b.drum('ride', t+beat+.54, .011, .32)
        if n in (3, 11, 19, 27, 35):
            b.drum('brush', t+3.55, .018, -.21)
