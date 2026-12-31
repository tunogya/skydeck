# Skydeck

[简体中文](README.md) | **English**

Let Claude look at your Steam Deck game and draw what to do next right on top of it.

Skydeck is a [Decky Loader](https://decky.xyz) plugin. It is not built for one particular game. If it is on the screen, Claude can look at it: turn-based fights, puzzles, finding the way, or a menu that makes no sense.

![Concept picture: a fight in Slay the Spire 2. Claude numbers two cards in playing order, and Claude, Codex and Grok each send a comment](docs/concept.jpg)

> **This is a concept picture, not a real capture.** The plugin supports only Claude today; the boxes, numbers and crab look like the existing feature. Comments from Codex and Grok are just an idea and do not exist yet. All text in the picture is made up. Claude's line says: play the power first, then defend, to block the 4 damage.

## What it does

- **Advice from the screen**: hold R5 and Claude looks at the current picture. The advice slides across once, like a livestream comment. Circles, boxes and step numbers stay on the screen.
- **Ask by voice**: hold L4, talk, let go. Your question is sent together with the picture. Speech is recognised on the Deck itself.
- **Automatic guidance**: looks again when the picture has changed and settled, which suits turn-based games. Off by default.
- **Game notes**: Claude writes down things like your deck, gear and quest for next time. You can read and clear them.
- **The crab**: sits translucent at the top of the screen. Walking means thinking, blinking means listening, red means something went wrong.

The plugin only looks at the picture. It does not touch the game's process or play for you.

## Requirements

- A Steam Deck in Gaming Mode
- [Decky Loader](https://github.com/SteamDeckHomebrew/decky-loader) 4.x
- [Claude Code](https://code.claude.com/docs), installed at `~/.local/bin/claude` and signed in. Every look uses that account's allowance

The interface and the advice are in Simplified Chinese only for now.

## Install

There is no ready-made package yet, so build one (needs Node.js and Python 3):

```bash
git clone https://github.com/tunogya/skydeck
cd skydeck
npm ci --legacy-peer-deps
./package.sh
```

Copy `out/skydeck.zip` to the Deck. In Decky's settings, open the Developer page and choose **Install plugin from ZIP file**.

For voice, open Skydeck in the quick access menu and press “下载语音识别” (download speech recognition, about 290 MB) once.

## Controls

| Input | What happens |
| --- | --- |
| Hold R5 | Look at the current picture |
| Tap R5 | Clear the advice and marks |
| Hold L4 | Ask by voice, up to 20 seconds |
| Skydeck in the quick access menu | Type a question, set a goal for this game, switch automatic guidance, read the notes |

The game receives these buttons too. If they clash, pick another back button in the settings.

You can also change the model, thinking effort, automatic interval and the crab's place. For sums or planning, raise the effort to “仔细” (careful): more accurate, but slower.

## Privacy and usage

- Each look sends **one screenshot**, your question, and this game's goal and notes to Claude. Any chat or names on the screen go with it.
- Local screenshots are deleted after use. Notes and settings stay on the Deck.
- Recordings are neither uploaded nor kept. Only the recognised text goes to Claude.
- Automatic guidance compares pictures on the Deck and asks only after a change, but it still keeps using your allowance.

## Known limits

- Claude can misread or miscalculate. Check important choices yourself.
- An answer takes several seconds, too slow for fast action.
- Voice works better for Chinese. English game terms are often misheard.
- While the crab is always shown, the overlay stays on, which may cost a little battery or frame rate. You can turn that off.
- Please don't use it in competitive online games.

## Development

```bash
npm test          # unit tests; LIVE=1 npm test really calls Claude
./package.sh      # build and pack into out/
```

- `main.py`: screenshots, buttons, calling Claude, speech recognition
- `src/guide.ts`: the asking flow and state
- `src/Overlay.tsx`: what is drawn on the game
- `src/index.tsx`: the quick access menu

Issues and pull requests are welcome. Please keep improvements general: no modes for a single game.

## License and credits

The code is under the [BSD-3-Clause](LICENSE) license.

Speech recognition uses [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) (Apache-2.0) and the [SenseVoice](https://github.com/FunAudioLLM/SenseVoice) model ([model license](https://github.com/modelscope/FunASR/blob/main/MODEL_LICENSE)). Users download them; they are not part of this repository or the package.

Skydeck is a personal project, not affiliated with Anthropic, Valve or any game company. Claude and the crab belong to Anthropic. The concept picture is based on a scene from Slay the Spire 2, which belongs to Mega Crit.
