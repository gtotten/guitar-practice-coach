/* Content: drills, backing tracks, song picks. String 0 = low E, 5 = high E. tab = [string, fret]. */
window.DATA = (() => {
  const OPEN = [40, 45, 50, 55, 59, 64], R = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  const even = (n, step) => R(n, i => Math.round(i * step * 1000) / 1000);
  const notes = tab => tab.map(([s, f]) => OPEN[s] + f);
  const spider = order => { const up = R(6, s => order.map(f => [s, f])).flat(); return [...up, ...[...up].reverse()]; };
  const three = [[3, 5, 7], [3, 5, 7], [4, 5, 7], [4, 5, 7], [5, 7, 8], [5, 7, 8]].flatMap((f, s) => f.map(x => [s, x]));
  const box = a => a.flatMap(([x, y], s) => [[s, x], [s, y]]);
  const seq = (tab, step, more = {}) => ({ cycle: tab.length * step, hits: even(tab.length, step), tab, notes: notes(tab), ...more });
  const tri = list => list.flatMap(f => [[3, f[0]], [4, f[1]], [5, f[2]]]);

  const SKILLS = {
    timing: ['Timing', 'How closely your notes land on the beat'],
    picking: ['Picking', 'Alternate picking, evenly and cleanly'],
    bending: ['Bends', 'Landing bends on pitch and holding them'],
    vibrato: ['Vibrato', 'An even, controlled width and speed'],
    hybrid: ['Hybrid picking', 'Pick and fingers together, country style'],
    rhythm: ['Rhythm', 'Shuffles, sixteenths and muting'],
    fretboard: ['Fretboard', 'Knowing notes and triads up the neck'],
    lead: ['Lead vocabulary', 'Pentatonics, slides and position shifts'],
    phrasing: ['Playing changes', 'Landing on chord tones as chords move']
  };

  /* kind: grid (timing, plus notes when given), bend, vibrato, find, changes, self */
  const DRILLS = [
    { id: 'spider', part: 'warm', skill: 'timing', name: 'Spider 5-6-7-8', kind: 'grid', bpm: 60, goal: 110, how: 'One finger per fret, strict alternate picking, two notes per click. Keep fingers close to the strings.', ...seq(spider([5, 6, 7, 8]), .5) },
    { id: 'perm1', part: 'warm', skill: 'timing', name: 'Finger order 5-7-6-8', kind: 'grid', bpm: 60, goal: 100, how: 'Same frets, new order. Lift each finger only when the next one needs the space.', ...seq(spider([5, 7, 6, 8]), .5) },
    { id: 'perm2', part: 'warm', skill: 'timing', name: 'Finger order 5-8-6-7', kind: 'grid', bpm: 56, goal: 95, how: 'The little finger lands second. Stay relaxed and keep the volume level.', ...seq(spider([5, 8, 6, 7]), .5) },

    { id: 'gapclick', part: 'rhythm', skill: 'timing', name: 'Vanishing click', kind: 'grid', bpm: 70, goal: 120, secs: 32, quiet: true, mute: true, how: 'Mute the strings and strum eighth notes. The click plays for two bars, then goes silent for two. Keep going and see if you are still with it when it returns.', cycle: 16, hits: even(32, .5) },
    { id: 'offbeat', part: 'rhythm', skill: 'rhythm', name: 'Offbeats only', kind: 'grid', bpm: 70, goal: 130, mute: true, how: 'Mute the strings and strum only on the "and", halfway between clicks. Tap your foot with the click and strum as it comes up.', cycle: 4, hits: [.5, 1.5, 2.5, 3.5] },
    { id: 'backbeat', part: 'rhythm', skill: 'timing', name: 'Click on two and four', kind: 'grid', bpm: 70, goal: 130, clickOn: [1, 3], mute: true, how: 'After the count-in, the click plays only on beats two and four, like a snare. Strum all four beats and supply one and three yourself.', cycle: 4, hits: [0, 1, 2, 3] },
    { id: 'ladder', part: 'rhythm', skill: 'rhythm', name: 'Subdivision ladder', kind: 'grid', bpm: 56, goal: 90, secs: 32, mute: true, how: 'Muted strums, one bar each: one per beat, then two, three and four. The hard part is each change of gear.', cycle: 16, hits: [...even(4, 1), ...even(8, .5).map(v => v + 4), ...R(12, i => 8 + i / 3), ...even(16, .25).map(v => v + 12)] },
    { id: 'copy', part: 'rhythm', skill: 'rhythm', name: 'Surprise rhythm', kind: 'grid', bpm: 60, goal: 110, random: true, mute: true, how: 'The app makes up a one-bar rhythm. Read it, count it aloud, then loop it on muted strings. Press New rhythm for another.', cycle: 4, hits: [0, 1, 1.5, 2.5, 3] },

    { id: 'bendG', part: 'tech', skill: 'bending', name: 'Whole-step bend, G string', kind: 'bend', from: 62, target: 64, day: 1, how: 'Play fret 9 for two beats to hear the target. Pick fret 7, bend it up to that pitch, and hold it there for four beats.', tab: [[3, 7], [3, 9]] },
    { id: 'bendB', part: 'tech', skill: 'bending', name: 'Whole-step bend, B string', kind: 'bend', from: 67, target: 69, day: 1, how: 'Play fret 10 for two beats to hear the target. Pick fret 8, bend it up to match with two fingers behind the bend, and hold for four beats.', tab: [[4, 8], [4, 10]] },
    { id: 'bendhalf', part: 'tech', skill: 'bending', name: 'Half-step bend, B string', kind: 'bend', from: 67, target: 68, how: 'Smaller bends are easy to overshoot. Play fret 9 for two beats, then pick fret 8, bend it up to match, and hold for four beats.', tab: [[4, 8], [4, 9]] },
    { id: 'vib', part: 'tech', skill: 'vibrato', name: 'Slow, even vibrato', kind: 'vibrato', day: 1, how: 'Hold G string fret 9 for two beats, then add vibrato for four, and rest for two. Aim for a steady pulse.', tab: [[3, 9]] },

    { id: 'hybrid', ring: true, part: 'tech', skill: 'hybrid', name: 'Hybrid roll on open G', kind: 'grid', bpm: 60, goal: 130, day: 2, how: 'Hold an open G chord. Pick the D string, pluck G with middle, B with ring, then G with middle again.', ...seq([[2, 0], [3, 0], [4, 0], [3, 0]], .5) },
    { id: 'thirds', part: 'tech', skill: 'hybrid', name: 'Plucked thirds in G', kind: 'grid', bpm: 60, goal: 110, day: 2, how: 'Snap the G and B strings together, pick plus finger. Frets, G then B: 0/0, 2/1, 4/3, 5/5, 7/7, 9/8, then back down.', cycle: 10, hits: even(10, 1), pairs: [[0, 0], [2, 1], [4, 3], [5, 5], [7, 7], [9, 8], [7, 7], [5, 5], [4, 3], [2, 1]] },

    { id: 'shuffle', part: 'tech', skill: 'rhythm', name: 'Shuffle in A', kind: 'grid', bpm: 80, goal: 130, day: 3, how: 'Open A string with D string frets 2-2-4-4. Long-short, long-short: the second note of each beat falls on the last third.', cycle: 4, hits: [0, 2 / 3, 1, 5 / 3, 2, 8 / 3, 3, 11 / 3], pairs2: [[2, 2], [2, 2], [2, 4], [2, 4], [2, 2], [2, 2], [2, 4], [2, 4]] },
    { id: 'muted16', part: 'tech', skill: 'rhythm', name: 'Muted sixteenths', kind: 'grid', bpm: 60, goal: 100, day: 3, how: 'Rest the fretting hand across the strings and strum steady sixteenths, down-up. Move the accent through 1, e, and, a.', cycle: 1, hits: even(4, .25), mute: true },

    { id: 'pent', part: 'tech', skill: 'lead', name: 'Minor into major pentatonic', kind: 'grid', bpm: 70, goal: 130, day: 4, how: 'A minor pentatonic at fret 5, then the same shape at fret 2 for A major. Shift without a gap.', ...seq([...box([[5, 8], [5, 7], [5, 7], [5, 7], [5, 8], [5, 8]]), ...box([[2, 5], [2, 4], [2, 4], [2, 4], [2, 5], [2, 5]])], .5) },
    { id: 'onestring', part: 'tech', skill: 'lead', name: 'One-string scale, with slide or fingers', kind: 'grid', bpm: 60, goal: 90, day: 4, slow: true, how: 'C major up and down the B string, one note per click. With a slide, stop right over the fret wire. This drill also scores your tuning.', ...seq([1, 3, 5, 6, 8, 10, 12, 13, 12, 10, 8, 6, 5, 3].map(f => [4, f]), 1) },

    { id: 'threes', part: 'tech', skill: 'picking', name: 'Three notes per string, G major', kind: 'grid', bpm: 60, goal: 120, day: 5, how: 'Triplets, strict alternate picking. The pick direction flips on every string, so watch the string changes.', ...seq([...three, ...[...three].reverse()], 1 / 3) },
    { id: 'burst', part: 'tech', skill: 'picking', name: 'Four-note bursts', kind: 'grid', bpm: 70, goal: 130, day: 5, how: 'G string 5-7-8-7 as sixteenths, land on fret 5 and rest. Short sprints build speed without tension.', ...{ cycle: 2, hits: [0, .25, .5, .75, 1], tab: [[3, 5], [3, 7], [3, 8], [3, 7], [3, 5]], notes: [60, 62, 63, 62, 60] } },

    { id: 'find', part: 'fret', skill: 'fretboard', name: 'Find the note', kind: 'find', how: 'The app names a note and a string. Play it below fret 12 as fast as you can find it. Twelve rounds.' },
    { id: 'triLow', ring: true, part: 'fret', skill: 'fretboard', name: 'I-IV-V triads, low position', kind: 'grid', bpm: 56, goal: 100, chords: ['G', 'C', 'D', 'G'], how: 'Pluck each shape one string at a time, G-B-high E. See the shape before you move to it.', ...seq(tri([[4, 3, 3], [5, 5, 3], [7, 7, 5], [4, 3, 3]]), 1 / 3) },
    { id: 'triHigh', ring: true, part: 'fret', skill: 'fretboard', name: 'I-IV-V triads, higher position', kind: 'grid', bpm: 56, goal: 100, chords: ['G', 'C', 'D', 'G'], how: 'The same three chords, one inversion up. Keep a finger down where two shapes share a fret.', ...seq(tri([[7, 8, 7], [9, 8, 8], [11, 10, 10], [7, 8, 7]]), 1 / 3) },
    { id: 'triMinor', ring: true, part: 'fret', skill: 'fretboard', name: 'Triads with a minor: G-Em-C-D', kind: 'grid', bpm: 56, goal: 100, chords: ['G', 'Em', 'C', 'D'], how: 'Most of these songs use the six minor chord too. Only one note changes between G and Em.', ...seq(tri([[4, 3, 3], [4, 5, 3], [5, 5, 3], [7, 7, 5]]), 1 / 3) },

    { id: 'song', part: 'song', skill: 'timing', name: 'Song work', kind: 'song', how: 'Loop the hardest two to four bars at 60 to 70% speed. Go up 5% after three clean passes, back down after two misses.' },

    { id: 'chBlues', part: 'improv', skill: 'phrasing', name: 'Slow blues in A: land on the change', kind: 'changes', track: 'blues', how: 'On the G string, aim for fret 6 on A7, fret 5 on D7 and fret 7 on E7 as each chord arrives. Play two bars, leave two bars.', tab: [[3, 6], [3, 5], [3, 7]] },
    { id: 'chRoots', part: 'improv', skill: 'phrasing', name: 'G-D-Em-C: outline the chords', kind: 'changes', track: 'roots', how: 'Start each bar on a note of the chord. Use the triad shapes from the fretboard drills.', tab: [[3, 4], [4, 3], [5, 3]] },
    { id: 'chDorian', part: 'improv', skill: 'phrasing', name: 'D Dorian to Eb Dorian', kind: 'changes', track: 'dorian', how: 'Four bars of D minor, four bars a half step up. Try to carry one phrase through the shift.', tab: [[3, 7], [4, 6], [5, 5]] }
  ];
  DRILLS.forEach(d => { if (d.pairs) { d.tab = d.pairs.flatMap(([g, b]) => [[3, g], [4, b]]); d.stack = 2; } if (d.pairs2) { d.tab = d.pairs2.flatMap(p => [[1, 0], p]); d.stack = 2; } });

  const PARTS = [['warm', 'Warm-up', 3], ['tech', 'Technique', 7], ['fret', 'Fretboard', 5], ['song', 'Song work', 10], ['improv', 'Improvise', 5]];
  const TRACKS = {
    blues: { name: 'Slow blues in A', bpm: 66, swing: true, bars: ['A7', 'A7', 'A7', 'A7', 'D7', 'D7', 'A7', 'A7', 'E7', 'D7', 'A7', 'E7'] },
    roots: { name: 'Roots rock: G-D-Em-C', bpm: 92, swing: false, bars: ['G', 'D', 'Em', 'C', 'G', 'D', 'C', 'C'] },
    dorian: { name: 'Dorian, up a half step', bpm: 112, swing: true, bars: ['Dm7', 'Dm7', 'Dm7', 'Dm7', 'Ebm7', 'Ebm7', 'Ebm7', 'Ebm7'] },
    vamp: { name: 'A7 vamp', bpm: 88, swing: true, bars: ['A7', 'A7', 'D7', 'A7'] },
    minor: { name: 'Minor ballad: Am-F-C-G', bpm: 72, swing: false, bars: ['Am', 'F', 'C', 'G'] }
  };
  const IV = { '': [0, 4, 7], m: [0, 3, 7], 7: [0, 4, 7, 10], m7: [0, 3, 7, 10] };
  const chord = c => { const m = c.match(/^([A-G][b#]?)(.*)$/), r = Ear.NAMES.indexOf({ Db: 'C#', 'D#': 'Eb', Gb: 'F#', 'G#': 'Ab', 'A#': 'Bb' }[m[1]] || m[1]); return { root: r, tones: (IV[m[2]] || IV['']).map(i => (r + i) % 12), third: (r + (IV[m[2]] || IV[''])[1]) % 12 }; };

  /* skills each song leans on; first = main */
  const SONGS = [
    ['Never Gonna Change', 'Drive-By Truckers', ['rhythm', 'lead'], 'A heavy riff with lead breaks between the vocal lines. Lock in the riff first.'],
    ['24 Frames', 'Jason Isbell and the 400 Unit', ['rhythm', 'timing'], 'Mid-tempo strumming where a steady right hand matters more than speed.'],
    ['Decoration Day', 'Drive-By Truckers', ['phrasing', 'lead'], 'Long guitar passages over a slow, repeating progression, with room to shape a solo.'],
    ['Cover Me Up', 'Jason Isbell', ['hybrid', 'timing'], 'Fingerpicked accompaniment. Practice keeping the thumb even.'],
    ['Fresh Out', 'Christone "Kingfish" Ingram', ['bending', 'vibrato'], 'A slow blues, with space to copy one bend at a time.'],
    ['Outside of This Town', 'Christone "Kingfish" Ingram', ['lead', 'rhythm'], 'A driving blues-rock riff with pentatonic answers.'],
    ["Damn Right, I've Got the Blues", 'Buddy Guy', ['bending', 'phrasing'], 'Wide bends and hard stops. Listen to how much he leaves out.'],
    ['The Thrill Is Gone', 'B.B. King', ['vibrato', 'phrasing'], 'A minor blues built on single notes and vibrato.'],
    ['Little Wing', 'Jimi Hendrix', ['fretboard', 'hybrid'], 'Chord shapes broken into fills. The best use for your triad work.'],
    ['The Wind Cries Mary', 'Jimi Hendrix', ['fretboard', 'rhythm'], 'Small chord shapes and double stops at a slow tempo.'],
    ['The Weight', 'The Band', ['fretboard', 'hybrid'], 'Short hammer-on fills around open chords.'],
    ['Life of Sin', 'Sturgill Simpson', ['hybrid', 'picking'], 'Fast country lead playing. Take four bars at half speed.'],
    ['Guitar Town', 'Steve Earle', ['picking', 'timing'], 'A twangy low-string hook that suits a Telecaster bridge pickup.'],
    ['Pancho and Lefty', 'Townes Van Zandt', ['hybrid', 'timing'], 'Alternating-thumb fingerpicking behind a vocal.'],
    ['Driver 8', 'R.E.M.', ['picking', 'timing'], 'Picked arpeggios that show up any uneven notes.'],
    ['September Gurls', 'Big Star', ['picking', 'rhythm'], 'Chiming arpeggios and full chords together.'],
    ['Statesboro Blues', 'The Allman Brothers Band', ['lead', 'bending'], 'The classic slide workout, played in open E.'],
    ['Hard to Handle', 'The Black Crowes', ['rhythm', 'lead'], 'Tight, funky rhythm playing with deliberate gaps.'],
    ['Come as You Are', 'Nirvana', ['timing', 'picking'], 'One chromatic riff, tuned down a whole step. Good for playing dead on the beat.'],
    ['So What', 'Miles Davis', ['phrasing', 'fretboard'], 'Two Dorian scales a half step apart. Pairs with the Dorian backing track.'],
    ["I'll Take You There", 'The Staple Singers', ['rhythm', 'timing'], 'One relaxed groove throughout. Play small parts and stay out of the way.']
  ].map(([title, artist, skills, why]) => ({ title, artist, skills, why }));
  const MAP = Object.fromEntries(DRILLS.map(d => [d.id, d]));
  return { OPEN, SKILLS, DRILLS, MAP, PARTS, TRACKS, SONGS, chord, notes, even };
})();
