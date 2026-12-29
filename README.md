# Guitar practice coach

A guitar practice app that runs in your browser. It builds a daily routine, listens to you play, scores your timing and pitch, and adjusts the tempos and drills to how you are doing. It also has a tuner, a metronome and backing tracks, and it can turn a recording into chords and a first draft of tab.

![Today's practice screen, with the daily routine and a fretboard diagram](docs/screenshot.png)

## Run it

You need a current desktop browser and [Python 3](https://www.python.org/downloads/) or [Node.js](https://nodejs.org/). There is nothing to build and no packages to install.

1. Download the code: choose **Code > Download ZIP** on GitHub and unzip it, or clone this repository.

2. Open a terminal in the folder that contains `index.html`, and start a local web server with one of these:

   ```
   python3 -m http.server 8000 --bind 127.0.0.1     # Mac or Linux
   py -m http.server 8000 --bind 127.0.0.1          # Windows
   npx http-server -p 8000 -a 127.0.0.1 -c-1        # any system with Node.js
   ```

3. Go to <http://localhost:8000> and allow the microphone when the browser asks.

Press `Ctrl+C` in the terminal to stop the server.

**Don't open `index.html` by double-clicking it.** The page appears, but writing tab fails, because browsers block a page opened from disk from loading the model file.

**To use it on a phone or tablet,** put the files on any static web host that has HTTPS. Browsers only allow the microphone on `localhost` or an HTTPS address, so opening your computer's network address from an iPad will not work.

## First-time setup

1. Open **Tools > Input setup** and press **Turn on input**. An audio interface gives the cleanest scores. A microphone works too, with headphones so it does not hear the click.
2. Pick your device if more than one is listed, and set the gain so hard strums stay out of the red.
3. Press **Test my sound**. If the playback crackles, choose a larger recording buffer.
4. Press **Calibrate**. Until you do, the app can judge how steady you are, but not whether you play ahead of or behind the beat.

Then go to **Today** and press **Start session**.

## What is different outside Claude

The app was first made as a Claude artifact. It checks for Claude's features and works without them.

| | On your own computer | As a Claude artifact |
| --- | --- | --- |
| Routine, scoring, tempo changes, tuner, metronome, backing tracks | Yes | Yes |
| Chords and tab from a recording | Yes | Yes |
| Written coach reviews and extra song suggestions from Claude | No | Yes |
| Practice history | Stays in this browser | Saved to your Claude account |

Clearing the browser's site data erases your history. The app will say "Sign in on claude.ai to share it between devices", but that applies only to the artifact version.

## Privacy and internet use

Your playing and recordings are processed in the browser and are not uploaded. The page downloads its fonts from Google Fonts, and it downloads TensorFlow.js from jsDelivr the first time you write tab, so tab needs an internet connection.

## Files

| File | What it does |
| --- | --- |
| `index.html` | Page and styles |
| `app.js` | Screens, saved state and routine builder |
| `engine.js` | Note detection and scoring |
| `audio.js`, `capture.worklet.js` | Sound in and out |
| `data.js` | Drills, backing tracks and song picks. Edit this to change them. |
| `transcribe.js`, `pitch-model.json` | Turning recordings into notes |

## Credits

Tab writing uses Spotify's Basic Pitch model under the Apache License 2.0. See [THIRD_PARTY.md](THIRD_PARTY.md).
