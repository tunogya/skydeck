# Skydeck

[简体中文](README.md) | **English**

Let Claude or Codex look at your Steam Deck game and draw what to do next right on top of it.

Skydeck is a [Decky Loader](https://decky.xyz) plugin. It is not built for one particular game. If it is on the screen, the coach can look at it: turn-based fights, puzzles, finding the way, or a menu that makes no sense.

> **Before you use it**: every look sends a screenshot of your game to the AI company you chose (Anthropic or OpenAI) and uses up the allowance of your own account. See [Privacy and usage](#privacy-and-usage).

![Concept picture: a fight in Slay the Spire 2. Claude numbers two cards in playing order, and Claude and Codex each send a comment](docs/concept.jpg)

> **This is a concept picture, not a real capture.** The annotations, icons and comments look as they do in the plugin; the words and the advice are made-up samples. “Several AIs commenting together” is switched on here, but is off by default. Claude says: play the power first, then defend, to block the 4 damage. Codex: agreed, that uses exactly 3 energy.

## What it does

- **A short press looks**: press R5 and the coach looks at the picture of that moment. The advice slides across once, like a livestream comment. Circles, boxes and step numbers disappear together when Skydeck detects a significant change in a marked area, such as a target moving away, or when the scene changes. They stay for up to 10 seconds. No press takes the sliding words away.
- **Two AIs to choose from**: finds Claude Code and Codex if they are installed and signed in on this Deck. Pick one as your coach.
- **Several AIs commenting together**: once switched on, every question you ask by hand goes to every AI that is ready. Only the coach adds annotations; the others each send a comment on a line of their own, with their icon in front.
- **Typed questions**: where speaking is not possible (no Codex, or the button is off), the quick access menu has a box to type in.
- **A long press talks**: hold R5, say your question and let go to send it, 20 seconds at most. The answer is about what you asked; the picture is only there to help. When recording starts, a row of dots replaces the icon. The dots stretch into thin waves as you speak and shrink back when you pause. To ask on, just say “why?” or “is there another way?”: the coach remembers its last hint. Codex does the listening, so it has to be installed and signed in; no speech model runs on the Deck.
- **No spoilers**: if you want to work things out yourself, set the hint depth to a light nudge or to pointing only. To hear more, hold the button and say “a bit more” or “just tell me the answer”.
- **One after another**: press or speak again while waiting for an answer. Skydeck handles up to 3 questions at a time, including the one you're recording. The +1 or +2 beside the icon shows how many are waiting. Each question keeps the coach, model and hint depth selected when Skydeck took its screenshot. Changes apply to new questions.
- **Automatic guidance**: looks again when the picture has changed and settled, which suits turn-based games. When idle, local checks slow from every 2 seconds to every 5, 10 and 15 seconds after about 10, 30 and 120 seconds of stillness. A detected change or manual question restores faster checks. Off by default. Skydeck turns it off when you switch games or quit.
- **The language of the game**: comments, labels and notes are in the language on the game's screen. A picture without text keeps the language used so far in this game, or else that of Steam. A typed question is answered in the language you ask in. You can also fix one language in the settings.
- **Replies kept in Steam notes**: comments slide by and are gone. To look back, open the game's Steam notes: everything from one run or chapter is in one note, and the coach gives it a title, such as the character and build; a new run or chapter starts a new note. What is asked and said in the same fight or place reads on in one section; a new scene starts a new one. The newest scene is on top, and up to 20 are kept in each note. You can rename the notes. Your own notes are left alone.
- **Game memory**: the coach writes down things like your deck, gear and quest for next time. Clear it in the settings when you start a new run or it got something wrong.
- **Fitting colours**: words and annotations pick colours that stand out from the picture behind them.
- **Status icon**: the coach's icon sits translucent at the edge of the screen, at the top centre by default. Claude is a crab: walking means thinking, red means something went wrong. Codex has its own logo, which brightens and fades while thinking. If something goes wrong, the reason is written by the icon.
- **Running low**: when 25% or less of the coach's allowance is left, small text beside the icon says how much.

The plugin only looks at the picture. It does not touch the game's process or play for you.

## Requirements

- A Steam Deck in Gaming Mode
- [Decky Loader](https://github.com/SteamDeckHomebrew/decky-loader) 4.x
- At least one of these AIs, installed and signed in. Every look uses the allowance of the account you chose:

| AI | Sign in with | Notes |
| --- | --- | --- |
| [Claude Code](https://code.claude.com/docs) | `claude auth login` | The default coach |
| [Codex CLI](https://learn.chatgpt.com/docs/codex/cli) | `codex login` | Developed against 0.180.0; a version that is too old asks you to update |

Run the sign-in command in a terminal in the Deck's Desktop Mode. Skydeck's settings show whether each AI is ready, not installed or signed out.

The advice follows the language of the game. The menu and error messages are in Simplified Chinese only for now.

## Install

1. In Decky's settings, turn on Developer mode on the General page.
2. On the Developer page, find the option to install a plugin from a URL and enter:

   ```
   https://github.com/tunogya/skydeck/releases/latest/download/skydeck.zip
   ```

That address always points to the newest version. You can also download `skydeck.zip` from [Releases](https://github.com/tunogya/skydeck/releases), copy it to the Deck and choose **Install plugin from ZIP file**.

**Updating**: the bottom of the Skydeck menu shows the current version. Press “复制更新地址” (copy update address), then paste it into the install from URL option on the Developer page.

## Controls

| Input | What happens |
| --- | --- |
| Press R5 briefly | Send the current picture to the coach: what should I do now? |
| Hold R5 | Record what you say, and send it on release together with the picture from when you pressed. Less than 0.8 seconds counts as a slip and is not sent |
| Press R5 several times | Each press is a new question, answered in turn; with 3 in hand you are told to wait |
| Skydeck in the quick access menu | Ask a question, switch automatic guidance, reread the last advice, change settings |

The game receives R5 too. If that clashes, choose another button in the settings.

### Settings

The menu is in Chinese, so each setting is listed with its name there.

| Setting | Default | Notes |
| --- | --- | --- |
| Own settings for this game (这个游戏单独设置) | Off | Shown while a game is running. When on, the coach, models, thinking effort, hint depth, annotations, comments, pinned comments and several AIs are kept for this game alone; off returns to the common ones |
| Coach (主教练) | Claude | Or Codex; only those that are ready are listed |
| Hint depth (提示深度) | Full answer (直接给答案) | A light nudge (轻微提示) says what to think about, pointing only (只标注关键位置) shows where to look; neither says what to do. The other AIs keep to it too |
| Annotations (标注) | On | Annotations stay visible for up to 10 seconds. When off, the coach explains what to do in words |
| Comments (弹幕) | On | With comments off, you only see annotations unless there is nothing to annotate or you typed a question. Keep at least one of these options on |
| Pinned comments (固定弹幕) | Off | Comments stand still near the top until you ask again, or two minutes have passed. In automatic guidance they also close when the picture changes |
| Replies in Steam notes (回复写进 Steam 笔记) | On | One note for each run or chapter, titled by the coach, synced by Steam Cloud. Switching it off keeps the note that is there |
| Answer language (回答语言) | That of the game (跟随游戏) | Once chosen, comments, labels and notes always use it; names on the screen stay as written |
| Several AIs commenting together (多个 AI 一起发弹幕) | Off | Uses the allowance of each. Shown only when at least two AIs are ready and comments are on |
| Model (模型) | Opus 5.6 for Claude | Codex starts with its own default model |
| My goal in this game (我在这个游戏里的目标) | Empty | Kept for each game; shown while a game is running |
| Button (快捷键) | R5 | A short press looks, a long one talks. Or L4, L5, R4, or off (关闭). With Codex as the coach it hears the recording itself and alone answers; with Claude as the coach, Codex first writes the question down, which takes a few seconds more. With the button off or without Codex, the menu offers a box to type in |
| Agent's place (Agent 的位置) | Top centre | Where the icon sits: also the middle left and the four corners |
| Always show the agent (一直显示 Agent) | On | When off, the icon appears only while working |
| Thinking effort (思考强度) | Fast (快速) | For sums or planning choose careful (仔细) or deep (深入): more accurate, but slower and uses more |
| Automatic interval (自动指导间隔) | 30 s | The least time between two automatic looks, 10 to 120 s |
| Automatic questions per hour (每小时自动提问上限) | No limit (不限) | Or 10, 20, 30 or 60, all games together. At the limit automatic guidance pauses; you can still ask by hand |

## Privacy and usage

- Each look sends **one screenshot** to the current coach: Claude (Anthropic) or Codex (OpenAI). Any chat or names on the screen go with it.
- The text sent along is the name of the game, your question, this game's goal and the AI's memory of it, the previous hint, the title of the Steam note in use, and the languages of Steam and of this game.
- The **recording** of a spoken question goes to OpenAI, where Codex listens to it, and uses your Codex allowance. It is kept in memory only, never in a file. So that the first word is not lost, recording starts as soon as the button goes down; after a short press it is thrown away at once and not sent. Sound from the game and people nearby may be on it. What was heard is written to the Steam notes.
- With several AIs commenting together, questions you ask by hand go to all that are ready, and each uses its own allowance. Automatic guidance asks the coach alone.
- What these companies do with what they receive depends on their terms and the settings of your account.
- The AIs can only look and answer. They cannot run commands or read or write files.
- Local screenshots are deleted after use. The AI's game memory and the settings are kept on the Deck. They are sent only with a look, and only those of the current game.
- The AIs' replies and the questions you type are written to the game's Steam notes, which Steam syncs to your Steam Cloud. You can switch this off in the settings.
- Automatic guidance compares pictures on the Deck and asks only after a change. It skips empty screens and pictures answered in the last three minutes, but it still keeps using your allowance. With 10% or less of the coach's plan left it pauses, to keep the rest for your own questions.

## Known limits

- The AI can misread or miscalculate. Check important choices yourself.
- An answer takes several seconds, too slow for fast action.
- Spoken questions need a Codex model that can hear. At the moment that is GPT-6.3 Astra, the default of 0.180.0. The Deck's own microphone is preferred; game sound from the speakers makes you harder to understand.
- With several AIs commenting together, several programs run at the same time. The effect on the frame rate has not been measured yet. Both together take about 0.35 GB of memory. The second coach closes after 90 idle seconds, the main coach after five minutes. Restarting a coach for the next question may take an extra second or two.
- While the agent's icon is always shown, the overlay stays on, which may cost a little battery or frame rate. You can turn that off.
- Please don't use it in competitive online games.

## Development

```bash
npm ci --legacy-peer-deps
npm run check     # TypeScript type check
npm test          # unit tests; LIVE=1 really calls Claude, LIVE=codex calls Codex
./package.sh      # build and pack into out/
```

- `main.py`: screenshots, buttons, finding and calling Claude and Codex
- `src/guide.ts`: the asking flow and state
- `src/Overlay.tsx`: what is drawn on the game
- `src/font.ts`: the font of the hints
- `src/index.tsx`: the quick access menu
- `src/clipboard.ts`: copying the update address

Issues and pull requests are welcome. Please keep improvements general: no modes for a single game.

### Versions and releases

The version lives in `package.json` as `major.minor.patch`; its tag looks like `v0.2.0`.

- **Patch** (0.2.0 → 0.2.1): fixes and small adjustments, used the same way.
- **Minor** (0.2.1 → 0.3.0): new features, or a clear change in use or looks.
- **Major**: 1.0.0 once it is stable for everyday use; after that, only when old settings or ways of using it stop working.

To release, run `npm version minor --no-git-tag-version` (or `patch`, `major`) in a pull request. Once it is merged into `main`, GitHub Actions tests, packs, tags and publishes the release. Merges that leave the version alone publish nothing. Published versions are never replaced; a problem is fixed in the next patch.

## License and credits

The code is under the [BSD-3-Clause](LICENSE) license.

Skydeck is a personal project, not affiliated with Anthropic, OpenAI, Valve or any game company. Claude and the crab belong to Anthropic; Codex and its logo belong to OpenAI. The logo's vector file comes from [Lobe Icons](https://github.com/lobehub/lobe-icons) (MIT). Hints are set in [Smiley Sans](https://github.com/atelier-anchor/smiley-sans) by atelierAnchor, under the SIL Open Font License 1.1. The concept picture is based on a scene from Slay the Spire 2, which belongs to Mega Crit.
