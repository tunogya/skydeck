# Skydeck

[简体中文](README.md) | **English**

Let Claude, Codex or Antigravity look at your Steam Deck game and draw what to do next right on top of it.

Skydeck is a [Decky Loader](https://decky.xyz) plugin. It is not built for one particular game. If it is on the screen, the coach can look at it: turn-based fights, puzzles, finding the way, or a menu that makes no sense.

![Concept picture: a fight in Slay the Spire 2. Claude numbers two cards in playing order, and Claude, Codex and Grok each send a comment](docs/concept.jpg)

> **This is a concept picture, not a real capture.** The boxes, numbers and crab, and Claude and Codex commenting together, look like the existing features. Grok is just an idea and does not exist yet. All text in the picture is made up. Claude's line says: play the power first, then defend, to block the 4 damage.

## What it does

- **Choose your coach**: finds the Claude Code, Codex and Antigravity CLI that are installed and signed in on this Deck. Switch in the settings; Claude is the default.
- **Advice from the screen**: hold R5 and the coach looks at the current picture. The advice slides across once, like a livestream comment. Circles, boxes and step numbers stay until you tap R5, for two minutes at most. Marks without a number go away when the picture changes.
- **Marks and comments switch separately**: both are on to begin with, and one of them always stays on. Without marks the comment says everything in words. Without comments you only get marks, except when there is nothing to mark or you typed a question.
- **Pinned comments**: instead of sliding by, comments stand still near the top until you tap R5, ask again, or two minutes have passed. Off by default.
- **Several AIs commenting together**: once switched on in the settings, every question you ask by hand goes to every AI that is ready. Only the coach draws marks; the others each send a comment on a line of their own below, with their own icon. Off by default, because it uses the allowance of each.
- **The language of the game**: comments, labels and notes are in the language on the game's screen, with nothing to set. A picture without text keeps the language used so far in this game, or else that of Steam. A typed question is answered in the language you ask in.
- **Typed questions**: ask something specific from the quick access menu, and the coach answers with the picture in view.
- **Automatic guidance**: looks again when the picture has changed and settled, which suits turn-based games. Off by default.
- **Game notes**: the coach writes down things like your deck, gear and quest for next time. You can read and clear them.
- **Running low**: when 25% or less of the coach's allowance is left, small text beside its sign says how much. Otherwise nothing is shown.
- **The crab**: sits translucent at the top of the screen. Walking means thinking, red means something went wrong. With Codex or Antigravity as the coach, its logo takes that place, and brightens and fades while thinking.
- **Fitting colours**: words and marks pick colours that stand out from the picture behind them. Nothing to adjust.

The plugin only looks at the picture. It does not touch the game's process or play for you.

## Requirements

- A Steam Deck in Gaming Mode
- [Decky Loader](https://github.com/SteamDeckHomebrew/decky-loader) 4.x
- At least one of these, installed and signed in: [Claude Code](https://code.claude.com/docs), the [Codex CLI](https://learn.chatgpt.com/docs/codex/cli) (developed against 0.180.0; a version that is too old asks you to update), or the [Antigravity CLI](https://antigravity.google/docs/cli/headless) (developed against 1.6.7; sign in from a terminal on the Deck itself, as a sign-in made over SSH may not be found). Every look uses the allowance of the account you chose

The advice follows the language of the game. The menu and error messages are in Simplified Chinese only for now.

## Install

1. In Decky's settings, turn on Developer mode on the General page.
2. On the Developer page, find the option to install a plugin from a URL and enter:

   ```
   https://github.com/tunogya/skydeck/releases/latest/download/skydeck.zip
   ```

That address always points to the newest version. You can also download `skydeck.zip` from [Releases](https://github.com/tunogya/skydeck/releases), copy it to the Deck and choose **Install plugin from ZIP file**. Repeat the same steps to update; the bottom of the Skydeck menu shows the current version and has a button that copies the address.

## Controls

| Input | What happens |
| --- | --- |
| Hold R5 | Look at the current picture |
| Tap R5 | Clear the advice and marks |
| Skydeck in the quick access menu | Type a question, set a goal for this game, switch automatic guidance, reread the last advice, read the notes |

The game receives R5 too. If that clashes, switch to L4, L5 or R4 in the settings.

You can also change the coach, model, thinking effort, automatic interval and the agent's place. For sums or planning, raise the effort to “仔细” (careful): more accurate, but slower.

## Privacy and usage

- Each look sends **one screenshot**, your question, and this game's goal and notes to the current coach: Claude (Anthropic), Codex (OpenAI) or Antigravity (Google). With several AIs commenting together, questions you ask by hand go to all that are ready. Whether Google uses what Antigravity is sent to improve its products depends on the telemetry setting in Antigravity. The Antigravity CLI keeps a copy of each screenshot; Skydeck puts it in a temporary folder of its own and deletes it at the next question or when the program ends. Any chat or names on the screen go with it.
- The coach can only look and answer. It cannot run commands or read or write files.
- Local screenshots are deleted after use. Notes and settings are kept on the Deck. Only this game's notes and goal are sent, and only with a look.
- Automatic guidance compares pictures on the Deck and asks only after a change, but it still keeps using your allowance.

## Known limits

- The AI can misread or miscalculate. Check important choices yourself.
- An answer takes several seconds, too slow for fast action.
- With several AIs commenting together, several programs run at the same time. The effect on the frame rate has not been measured yet.
- While the agent's icon is always shown, the overlay stays on, which may cost a little battery or frame rate. You can turn that off.
- Please don't use it in competitive online games.

## Development

```bash
npm ci --legacy-peer-deps
npm test          # unit tests; LIVE=1 really calls Claude, LIVE=codex or LIVE=antigravity the others
./package.sh      # build and pack into out/
```

- `main.py`: screenshots, buttons, finding and calling Claude, Codex and Antigravity
- `src/guide.ts`: the asking flow and state
- `src/Overlay.tsx`: what is drawn on the game
- `src/font.ts`: the font of the hints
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

Skydeck is a personal project, not affiliated with Anthropic, OpenAI, Google, Valve or any game company. Claude and the crab belong to Anthropic; Codex and its logo belong to OpenAI; Antigravity and its logo belong to Google. The logo's vector file comes from [Lobe Icons](https://github.com/lobehub/lobe-icons) (MIT). Hints are set in [Smiley Sans](https://github.com/atelier-anchor/smiley-sans) by atelierAnchor, under the SIL Open Font License 1.1. The concept picture is based on a scene from Slay the Spire 2, which belongs to Mega Crit.
