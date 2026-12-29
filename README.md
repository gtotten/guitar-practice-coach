# Guitar practice coach

A guitar practice app that runs in your browser. It builds a daily routine, listens to you play, scores your timing and pitch, and adjusts the tempos and drills to how you are doing. It also has a tuner, a metronome and backing tracks, and it can turn a recording into chords and a first draft of tab. Every exercise has a plain-language explanation, and you can add your own Guitar Pro, PDF or text tabs and practise them a few bars at a time.

![Today's practice screen, with the daily routine and a fretboard diagram](docs/screenshot.png)

## Run it

Pick one. The first two save your progress to disk on your computer. In every case, open <http://localhost:8000> in a current desktop browser and allow the microphone when it asks.

### With Docker or Podman

Nothing to download by hand and nothing to build. With Podman, type `podman` in place of `docker`.

```
docker run -d --name guitar-coach -p 127.0.0.1:8000:8000 -v guitar-practice-progress:/data ghcr.io/gtotten/guitar-practice-coach:latest
```

Stop it with `docker stop guitar-coach` and start it again with `docker start guitar-coach`. To update, run `docker pull ghcr.io/gtotten/guitar-practice-coach:latest`, then `docker rm -f guitar-coach`, then the first command again. Your progress stays.

Or, from a copy of this repository, use Compose:

```
docker compose up -d            # download the prebuilt image and start
docker compose up -d --build    # build the image from these files instead
docker compose down             # stop; your progress stays
```

If port 8000 is taken, change the first `8000` in `-p 127.0.0.1:8000:8000`, or set `PORT` for Compose, and open that port instead.

The image is Fedora with Node.js, for Intel/AMD and ARM computers.

### With Node.js

You need [Node.js](https://nodejs.org/) 22 or later. There are no packages to install. Choose **Code > Download ZIP** on GitHub and unzip it, or clone this repository. Then, in that folder:

```
node server.js
```

Press `Ctrl+C` to stop.

### As plain web files

Any static web server works, for example `python3 -m http.server 8000 --bind 127.0.0.1` in the folder (`py` instead of `python3` on Windows). Progress is then kept only in the browser, up to the newest 1,000 takes. Double-clicking `index.html` does not work fully, because browsers block a page opened from disk from loading the tab-writing model.

## Where your progress is saved

| How you run it | Where it is |
| --- | --- |
| Docker or Podman | The `guitar-practice-progress` volume |
| `node server.js` | The `data` folder beside `server.js` (set `DATA_DIR` to change it) |
| Plain web files | This browser only |

The folder holds `state.json` (tempos, routine and custom drills), `attempts.json` (every scored take), `songs.json`, `gone.json` (ids of takes and songs you removed, so another browser does not bring them back), and an `audio` folder with the song recordings you add. Input device, buffer and calibration settings stay in each browser, because they depend on the device.

If you used the app in the same browser and at the same address before, the server picks up that history the next time you open it, and adds it to what it already has. If the server is down while you play, the browser keeps your changes and sends them when the server is back or the next time you open the app. Changes made on two devices are merged; if both changed the same drill, the most recent take wins.

**Backups.** **Tools > Your progress** downloads a backup file and restores one. It holds everything except the song recordings. To copy the whole folder out of the container, run `docker cp guitar-coach:/data ./my-backup` (with Compose, `docker compose cp coach:/data ./my-backup`). `docker compose down -v` and `docker volume rm` delete your progress.

## Using it from a phone, tablet or another computer

By default only the computer running the app can open it. Two things to know before you change that:

- **There is no login.** Anyone who can open the page can read, change and delete your progress. Keep it on a private network.
- **Browsers only allow the microphone on `localhost` or HTTPS.** Opening `http://your-computer:8000` from an iPad will not work for listening. Put an HTTPS proxy in front, and set `ALLOWED_HOSTS` to the name you open, for example `-e ALLOWED_HOSTS=guitar.example.com`.

## First-time setup

1. Open **Tools > Input setup** and press **Turn on input**. You do not need an audio interface: a microphone works, including the one built into a laptop. Wear headphones so it does not hear the click. An interface, such as a Scarlett, gives the cleanest scores, especially with an electric guitar.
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
| Technique guides, and practising tabs you add | Yes | Yes |
| Coach reviews, chat, new drills and song suggestions written by Claude | No | Yes |
| Practice history | Saved on your computer, or in the browser with plain web files | Saved to your Claude account |

## Privacy and internet use

Your playing is processed in the browser. Scores, and the song recordings you add, go only to the server you run yourself. Recordings of your takes are not saved. The page downloads its fonts from Google Fonts, and it downloads TensorFlow.js from jsDelivr the first time you write tab, so tab needs an internet connection. It also downloads a reader from jsDelivr the first time you add a Guitar Pro file or a PDF. The tab itself is read in your browser and saved only with your progress.

## Files

| File | What it does |
| --- | --- |
| `index.html` | Page and styles |
| `app.js` | Screens, saved state and routine builder |
| `engine.js` | Note detection and scoring |
| `audio.js`, `capture.worklet.js` | Sound in and out |
| `data.js` | Drills, backing tracks and song picks. Edit this to change them. |
| `server.js` | Serves the app and saves progress to files |
| `local.js` | Connects the app to `server.js` |
| `Dockerfile`, `compose.yaml` | Container setup |
| `transcribe.js`, `pitch-model.json` | Turning recordings into notes |

## Credits

Tab writing uses Spotify's Basic Pitch model under the Apache License 2.0. See [THIRD_PARTY.md](THIRD_PARTY.md).
