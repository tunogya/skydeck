# Skydeck

[简体中文](README.md) | **English**

Let Claude or Codex look at your Steam Deck game and draw what to do next right on top of it.

Skydeck is a [Decky Loader](https://decky.xyz) plugin. It is not built for one particular game. If it is on the screen, the coach can look at it: turn-based fights, puzzles, finding the way, or a menu that makes no sense.

> **Before you use it**: every look sends a screenshot of your game to the AI company you chose (Anthropic or OpenAI) and uses up the allowance of your own account. See [Privacy and usage](#privacy-and-usage).

![Concept picture: a fight in Slay the Spire 2. Claude numbers two cards in playing order, and Claude and Codex each send a comment](docs/concept.jpg)

> **This is a concept picture, not a real capture.** The marks, icons and comments look as they do in the plugin; the words and the advice are made-up samples. “Several AIs commenting together” is switched on here, but is off by default. Claude says: play the power first, then defend, to block the 4 damage. Codex: agreed, that uses exactly 3 energy.

## What it does

- **Advice from the screen**: press R5 and the coach looks at the current picture. The advice slides across once, like a livestream comment. Circles, boxes and step numbers stay until you press R5 again, for two minutes at most. Marks without a number go away when the picture changes.
- **Two AIs to choose from**: finds Claude Code and Codex if they are installed and signed in on this Deck. Pick one as your coach.
- **Several AIs commenting together**: once switched on, every question you ask by hand goes to every AI that is ready. Only the coach draws marks; the others each send a comment on a line of their own, with their icon in front.
- **Typed questions**: ask something specific from the quick access menu, and the coach answers with the picture in view.
- **No spoilers**: if you want to work things out yourself, set the hint depth to a light nudge or to pointing only. Press R5 twice quickly to hear a bit more, up to the full answer.
- **One-press follow-ups**: after a hint, press R5 twice quickly to ask “why?”. The quick access menu also has “Is there another way?” (还有别的办法吗？). Only the coach answers.
- **Automatic guidance**: looks again when the picture has changed and settled, which suits turn-based games. Off by default. Skydeck turns it off when it detects that you switched games or quit.
- **The language of the game**: comments, labels and notes are in the language on the game's screen. A picture without text keeps the language used so far in this game, or else that of Steam. A typed question is answered in the language you ask in. You can also fix one language in the settings.
- **Replies kept in Steam notes**: comments slide by and are gone. To look back, open the game's Steam notes: everything from one run or chapter is in one note, and the coach gives it a title, such as the character and build; a new run or chapter starts a new note. What is asked and said in the same fight or place reads on in one section; a new scene starts a new one. The newest scene is on top, and up to 20 are kept in each note. You can rename the notes. Your own notes are left alone.
- **Game memory**: the coach writes down things like your deck, gear and quest for next time. Clear it in the settings when you start a new run or it got something wrong.
- **Fitting colours**: words and marks pick colours that stand out from the picture behind them.
- **Status icon**: the coach's icon sits translucent at the edge of the screen, at the top centre by default. Claude is a crab: walking means thinking, red means something went wrong. Codex has its own logo, which brightens and fades while thinking. If something goes wrong, the reason is written by the icon.
- **Running low**: when 25% or less of the coach's allowance is left, small text beside the icon says how much.

- **Playing a step for you (experimental, off by default)**: choose an act button in the settings. When marks are numbered 1, 2, 3, one press of it makes Skydeck do the next step with a virtual mouse: a click or a drag. One press, one step. Only for single-player games that can be played with a mouse.

The plugin only looks at the picture and never touches the game's process. Unless you choose an act button, it does not operate the game.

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
| Press R5 | Look at the current picture |
| Press R5 again | Cancel the current analysis, or clear the advice and marks. The next press asks anew |
| Press R5 twice quickly | Ask “why?” about the last hint, or first hear a bit more of it if something was held back, if it is less than 10 minutes old |
| Skydeck in the quick access menu | Ask a question, switch automatic guidance, reread the last advice, change settings |

The game receives R5 too. If that clashes, choose another button in the settings.

### Settings

The menu is in Chinese, so each setting is listed with its name there.

| Setting | Default | Notes |
| --- | --- | --- |
| Own settings for this game (这个游戏单独设置) | Off | Shown while a game is running. When on, the coach, models, thinking effort, hint depth, marks, comments, pinned comments and several AIs are kept for this game alone; off returns to the common ones |
| Coach (主教练) | Claude | Or Codex; only those that are ready are listed |
| Hint depth (提示深度) | Full answer (直接给答案) | A light nudge (轻微提示) says what to think about, pointing only (只圈出关键) shows where to look; neither says what to do. The other AIs keep to it too |
| Marks (圈注) | On | Without marks, the comment says everything in words |
| Comments (弹幕) | On | Without comments you only get marks, except when there is nothing to mark or you typed a question. Marks or comments: one always stays on |
| Pinned comments (固定弹幕) | Off | Comments stand still near the top until you press R5, ask again, or two minutes have passed. In automatic guidance they also close when the picture changes |
| Replies in Steam notes (回复写进 Steam 笔记) | On | One note for each run or chapter, titled by the coach, synced by Steam Cloud. Switching it off keeps the note that is there |
| Answer language (回答语言) | That of the game (跟随游戏) | Once chosen, comments, labels and notes always use it; names on the screen stay as written |
| Several AIs commenting together (多个 AI 一起发弹幕) | Off | Uses the allowance of each. Shown only when at least two AIs are ready and comments are on |
| Model (模型) | Opus 5.6 for Claude | Codex starts with its own default model |
| My goal in this game (我在这个游戏里的目标) | Empty | Kept for each game; shown while a game is running |
| Button (快捷键) | R5 | Or L4, L5, R4, or off (关闭) |
| Act button, experimental (执行键（试验）) | Off | Does the step with the lowest number for you. L4, L5, R4 or R5, but not the same as the button above |
| Agent's place (Agent 的位置) | Top centre | Where the icon sits: also the middle left and the four corners |
| Always show the agent (一直显示 Agent) | On | When off, the icon appears only while working |
| Thinking effort (思考强度) | Fast (快速) | For sums or planning choose careful (仔细) or deep (深入): more accurate, but slower and uses more |
| Automatic interval (自动指导间隔) | 30 s | The least time between two automatic looks, 10 to 120 s |
| Automatic questions per hour (每小时自动提问上限) | No limit (不限) | Or 10, 20, 30 or 60, all games together. At the limit automatic guidance pauses; you can still ask by hand |

## Privacy and usage

- Each look sends **one screenshot** to the current coach: Claude (Anthropic) or Codex (OpenAI). Any chat or names on the screen go with it.
- The text sent along is the name of the game, your question, this game's goal and the AI's memory of it, the previous hint, the title of the Steam note in use, and the languages of Steam and of this game.
- With several AIs commenting together, questions you ask by hand go to all that are ready, and each uses its own allowance. Automatic guidance asks the coach alone.
- What these companies do with what they receive depends on their terms and the settings of your account.
- The AIs can only look and answer. They cannot run commands or read or write files.
- Local screenshots are deleted after use. The AI's game memory and the settings are kept on the Deck. They are sent only with a look, and only those of the current game.
- The AIs' replies and the questions you type are written to the game's Steam notes, which Steam syncs to your Steam Cloud. You can switch this off in the settings.
- Automatic guidance compares pictures on the Deck and asks only after a change. It skips empty screens and pictures answered in the last three minutes, but it still keeps using your allowance. With 10% or less of the coach's plan left it pauses, to keep the rest for your own questions.

## Playing a step for you (experimental)

- One press of the act button does one step. The AI cannot go on by itself, not in automatic guidance either.
- Skydeck looks at the screen again first. If the target has changed, it asks anew instead of clicking. It does not click while a Steam menu is in front.
- Press any button, push a stick or slide on a pad while it acts, and it lets go at once. Touching the screen does not stop it.
- The AI can only choose between a click and a drag. It is told to leave alone anything that spends money, deletes or overwrites a save, quits, changes settings or sends something to others. It can misread the screen, so look at what it marked before you press.
- It never acts in games that Steam lists with online PvP or anti-cheat, nor in those Steam says nothing about, such as non-Steam games you added.
- It uses the virtual mouse built into the Deck's Gaming Mode. That needs no administrator rights and adds no second controller.

## Known limits

- The AI can misread or miscalculate. Check important choices yourself.
- An answer takes several seconds, too slow for fast action.
- With several AIs commenting together, several programs run at the same time. The effect on the frame rate has not been measured yet. Both together take about 0.35 GB of memory. They close after five minutes without a question and start again with the next one.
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
