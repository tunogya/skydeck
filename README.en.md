# Skydeck

[简体中文](README.md) | **English**

Let Claude look at your Steam Deck game and draw what to do next right on top of it.

Skydeck is a [Decky Loader](https://decky.xyz) plugin. It is not built for one particular game. If it is on the screen, Claude can look at it: turn-based fights, puzzles, finding the way, or a menu that makes no sense.

![Concept picture: a fight in Slay the Spire 2. Claude numbers two cards in playing order, and Claude, Codex and Grok each send a comment](docs/concept.jpg)

> **This is a concept picture, not a real capture.** The plugin supports only Claude today; the boxes, numbers and crab look like the existing feature. Comments from Codex and Grok are just an idea and do not exist yet. All text in the picture is made up. Claude's line says: play the power first, then defend, to block the 4 damage.

## What it does

- **Advice from the screen**: hold R5 and Claude looks at the current picture. The advice slides across once, like a livestream comment. Circles, boxes and step numbers stay until you tap R5, for two minutes at most. Marks without a number go away when the picture changes.
- **Typed questions**: ask something specific from the quick access menu, and Claude answers with the picture in view.
- **Automatic guidance**: looks again when the picture has changed and settled, which suits turn-based games. Off by default.
- **Game notes**: Claude writes down things like your deck, gear and quest for next time. You can read and clear them.
- **The crab**: sits translucent at the top of the screen. Walking means thinking, red means something went wrong.
- **Fitting colours**: words and marks pick colours that stand out from the picture behind them. Nothing to adjust.

The plugin only looks at the picture. It does not touch the game's process or play for you.

## Requirements

- A Steam Deck in Gaming Mode
- [Decky Loader](https://github.com/SteamDeckHomebrew/decky-loader) 4.x
- [Claude Code](https://code.claude.com/docs), installed at `~/.local/bin/claude` and signed in. Every look uses that account's allowance

The interface and the advice are in Simplified Chinese only for now.

## Install

1. In Decky's settings, turn on Developer mode on the General page.
2. On the Developer page, find the option to install a plugin from a URL and enter:

   ```
   https://github.com/tunogya/skydeck/releases/latest/download/skydeck.zip
   ```

That address always points to the newest version. You can also download `skydeck.zip` from [Releases](https://github.com/tunogya/skydeck/releases), copy it to the Deck and choose **Install plugin from ZIP file**. Repeat the same steps to update.

## Controls

| Input | What happens |
| --- | --- |
| Hold R5 | Look at the current picture |
| Tap R5 | Clear the advice and marks |
| Skydeck in the quick access menu | Type a question, set a goal for this game, switch automatic guidance, reread the last advice, read the notes |

The game receives R5 too. If that clashes, switch to L4, L5 or R4 in the settings.

You can also change the model, thinking effort, automatic interval and the crab's place. For sums or planning, raise the effort to “仔细” (careful): more accurate, but slower.

## Privacy and usage

- Each look sends **one screenshot**, your question, and this game's goal and notes to Claude. Any chat or names on the screen go with it.
- Local screenshots are deleted after use. Notes and settings are kept on the Deck. Only this game's notes and goal are sent, and only with a look.
- Automatic guidance compares pictures on the Deck and asks only after a change, but it still keeps using your allowance.

## Known limits

- Claude can misread or miscalculate. Check important choices yourself.
- An answer takes several seconds, too slow for fast action.
- While the crab is always shown, the overlay stays on, which may cost a little battery or frame rate. You can turn that off.
- Please don't use it in competitive online games.

## Development

```bash
npm ci --legacy-peer-deps
npm test          # unit tests; LIVE=1 npm test really calls Claude
./package.sh      # build and pack into out/
```

- `main.py`: screenshots, buttons, calling Claude
- `src/guide.ts`: the asking flow and state
- `src/Overlay.tsx`: what is drawn on the game
- `src/index.tsx`: the quick access menu

Issues and pull requests are welcome. Please keep improvements general: no modes for a single game.

### Versions and releases

The version lives in `package.json` as `major.minor.patch`; its tag looks like `v0.2.0`.

- **Patch** (0.2.0 → 0.2.1): fixes and small adjustments, used the same way.
- **Minor** (0.2.1 → 0.3.0): new features, or a clear change in use or looks.
- **Major**: 1.0.0 once it is stable for everyday use; after that, only when old settings or ways of using it stop working.

To release, run `npm version minor --no-git-tag-version` (or `patch`, `major`) in a pull request. Once it is merged into `main`, GitHub Actions tests, packs, tags and publishes the release. Merges that leave the version alone publish nothing. Published versions are never replaced; a problem is fixed in the next patch.

## License and credits

The code is under the [BSD-3-Clause](LICENSE) license.

Skydeck is a personal project, not affiliated with Anthropic, Valve or any game company. Claude and the crab belong to Anthropic. The concept picture is based on a scene from Slay the Spire 2, which belongs to Mega Crit.
