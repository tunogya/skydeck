# Skydeck

[简体中文](README.md) | **English**

Stuck in a game on your Steam Deck? Hold one button and ask an AI. Claude or Codex looks at your game while it answers, and draws where to click and what to do first right on top of it.

Skydeck is a [Decky Loader](https://decky.xyz) plugin with a single button, R5 on the back by default:

- **Hold to talk**: say your question and let go to send it. “What does this card do?” “How do I beat this boss?”
- **Press briefly to look**: without a word, the AI looks at the current picture and tells you what to do next.

It is not built for one particular game: ask about turn-based fights, puzzles, finding the way, or a menu that makes no sense. It only looks at the picture. It does not touch the game's process or play for you.

![Concept picture: a fight in Slay the Spire 2. A sound wave at the top shows that it is recording. Claude numbers two cards in playing order, and Claude and Codex each send a comment](docs/concept.jpg)

> **This is a concept picture, not a real capture.** The sound wave, annotations, icons and comments look as they do in the plugin; the words and the advice are made-up samples. The wave at the top means it is listening to you. “Several AIs commenting together” is switched on here, but is off by default. Claude says: play the power first, then defend, to block the 4 damage. Codex: agreed, that uses exactly 3 energy.

> **Before you use it**: every question sends a screenshot of your game to the AI company you chose (Anthropic or OpenAI), recordings of your voice go to OpenAI, and both use up the allowance of your own account. See [Privacy and usage](#privacy-and-usage).

## Getting started

### 1. What you need

- A Steam Deck with [Decky Loader](https://github.com/SteamDeckHomebrew/decky-loader) 4.x. Skydeck is used in Gaming Mode.
- At least one of these AIs, installed and signed in from a terminal in Desktop Mode:

| AI | Sign in with | What it does |
| --- | --- | --- |
| [Codex CLI](https://learn.chatgpt.com/docs/codex/cli) | `codex login` | Looks and answers, and also listens to you. **Talking needs it** |
| [Claude Code](https://code.claude.com/docs) | `claude auth login` | Looks and answers; the default coach. It can't hear recordings, so Codex first writes down what you say |

Codex alone is enough for all the basics; remember to choose it as the coach in the settings. With both you can switch at any time, or have them answer together. Skydeck is developed against Codex 0.180.0; a version that is too old asks you to update.

### 2. Install the plugin

1. In Decky's settings, turn on Developer mode on the General page.
2. On the Developer page, find the option to install a plugin from a URL and enter:

   ```
   https://github.com/tunogya/skydeck/releases/latest/download/skydeck.zip
   ```

That address always points to the newest version. You can also download `skydeck.zip` from [Releases](https://github.com/tunogya/skydeck/releases), copy it to the Deck and choose **Install plugin from ZIP file**.

### 3. Your first question

1. Open Skydeck in the quick access menu and check that “可以使用” (ready) stands below the coach (主教练).
2. In a game, press R5 briefly. When the icon at the top moves, the coach is thinking.
3. After a few seconds the advice slides by like a livestream comment, and annotations point out what matters.
4. Hold R5, ask “why?”, let go and wait for the answer.

**Updating**: the bottom of the Skydeck menu shows the current version. Press “复制更新地址” (copy update address), then paste it into the install from URL option on Decky's Developer page.

## Asking

| Input | What happens |
| --- | --- |
| Hold R5 and talk | Records your question and sends it when you let go, 20 seconds at most. Less than 0.8 seconds counts as a slip |
| Press R5 briefly | Asks “what should I do now?” |
| Press or talk again | Each is a new question, answered in turn; nothing before it is cancelled. Up to 3 are in hand at a time, and +1 or +2 by the icon is how many still wait. The one you are recording counts too |

- Either way, the AI sees the picture from **the moment you pressed**, so you can press first and take your time to speak.
- When you talk, the answer is about your question, and the picture is only there to help. You can also ask things that are not on the screen.
- The AI remembers its last hint, so just ask on: “why?”, “is there another way?”, “a bit more”.
- While you hold the button, a row of dots takes the place of the icon. They stretch into a sound wave as you speak and shrink back when you pause.
- A waiting question keeps the coach, model and hint depth from when you pressed; changing the settings only affects new questions.
- Without Codex, or with the button switched off, the quick access menu has a box to type in.

The game receives R5 too. If that clashes, choose L4, L5 or R4 in the settings.

## How answers look

- **Comments** slide by once and leave the screen by themselves; no press interrupts them. If they are too quick for you, pin them.
- **Annotations** appear only when words alone would leave you searching. They look drawn with a marker, stroke by stroke: a loop around one thing or several, a line under words or a button, a small cross on what not to pick, step numbers, a line from a thing to where to use it, and the route to take. The strokes have a mood: two quick loops for a lucky find, three hurried lines for danger, a big cross for a mistake made again and again. When what you need is out of sight on a map or list, an arrow shows which side to scroll to: up means there is more to see above. They fade about 5 seconds after they are drawn, and go away together sooner if something they point at moves or changes, or the scene does. If the picture has already changed when the answer is ready, you only get words.
- **The icon** sits translucent at the edge of the screen. Claude is a crab, which walks while thinking; Codex has its own logo, which brightens and fades. If something goes wrong, the reason is written by it. When 25% or less of the coach's allowance is left, it says how much.
- **Steam notes**: to look back at comments that have gone by, open the game's Steam notes. Everything from one run or chapter is in one note, with a title by the coach that you can change. The newest scene is on top, and up to 20 scenes are kept in each note. Your own notes are left alone.

Words and annotations pick colours that stand out from the picture behind them.

## What else it does

- **No spoilers**: set the hint depth to a light nudge or to pointing only, and work it out yourself first. To hear more, hold the button and say “just tell me the answer”.
- **The language of the game**: comments, labels and notes are in the language on the game's screen. A picture without text keeps the language used so far in this game, or else that of Steam. A question of yours is answered in the language you ask in. You can also fix one language in the settings. The menu and error messages are in Simplified Chinese only for now.
- **Several AIs commenting together**: asks Claude and Codex at once. Each has a line of its own, and only the coach adds annotations. With Codex as the coach, it alone answers what you say aloud, because Claude can't hear recordings.
- **Standing requests (帮我盯着)**: hold the button and say "when I pick a card, help me choose" or "remind me to save money in shops". It keeps watching without a word and speaks up only when that moment comes. Say "stop watching", quit or switch games to end it. Without Codex, type the request in the quick access menu. It looks only when the picture has changed a lot and settled, so it can't watch for small or fast things such as your health or an enemy's attack
- **Game memory**: the coach writes down things like your deck, gear and quest for later answers. Clear it when you start a new run or it got something wrong.
- **Own settings for each game**: another coach, hint depth or display for different games.

## Settings

All of them are in Skydeck's quick access menu. The menu is in Chinese, so each setting is listed with its name there.

### Guidance (指导方式)

| Setting | Default | Notes |
| --- | --- | --- |
| Own settings for this game (这个游戏单独设置) | Off | When on, this group of settings is kept for the current game alone; off returns to the common ones. Shown while a game is running |
| Coach (主教练) | Claude | Or Codex; only those that are ready are listed |
| Model (模型) | Opus 5.6 for Claude | Codex starts with its own default model |
| Thinking effort (思考强度) | Fast (快速) | For sums or planning choose careful (仔细) or deep (深入): more accurate, but slower and uses more |
| Hint depth (提示深度) | Full answer (直接给答案) | A light nudge (轻微提示) says what to think about and adds no annotations; pointing only (只标注关键位置) shows where to look. Neither says what to do |
| Annotations (标注) | On | Point out what matters, for 10 seconds at most. Without them, the comment says everything in words |
| Comments (弹幕) | On | Without comments you only get annotations, except when there is nothing to annotate, or you asked by talking or typing. Annotations or comments: one always stays on |
| Pinned comments (固定弹幕) | Off | Comments stand still near the top until you ask again, or two minutes have passed. While it watches for you they also close when the picture changes |
| Several AIs commenting together (多个 AI 一起发弹幕) | Off | Uses the allowance of each. Shown only when both AIs are ready and comments are on |

### This game (这个游戏)

Shown while a game is running.

| Setting | Default | Notes |
| --- | --- | --- |
| My goal in this game (我在这个游戏里的目标) | Empty | Such as “I want the true ending”; answers take it into account |
| Clear the AI's memory of this game (清空 AI 对这个游戏的记忆) | | Shown when there is any. Replies after that go to a new Steam note |

### General (通用设置)

| Setting | Default | Notes |
| --- | --- | --- |
| Replies in Steam notes (回复写进 Steam 笔记) | On | Synced by Steam Cloud. Switching it off keeps the notes that are there |
| Answer language (回答语言) | That of the game (跟随游戏) | Once chosen, answers always use it; names on the screen stay as written |
| Button (快捷键) | R5 | Or L4, L5, R4, or off (关闭) |
| Agent's place (Agent 的位置) | Top centre | Where the icon sits: also the middle left and the four corners |
| Always show the agent (一直显示 Agent) | On | When off, the icon appears only while working |
| Watching interval (盯画面的间隔) | 10 s | The least time between two looks while it watches for you, 10 to 120 s. Shorter is more timely and uses more of the plan |
| Looks per hour (每小时看画面上限) | No limit (不限) | Or 10, 20, 30 or 60, all games together. You can still ask by hand |

## Privacy and usage

**What is sent**

- **Screenshots**: one with each question, to the current coach: Claude (Anthropic) or Codex (OpenAI). Any chat or names on the screen go with it.
- **Recordings**: to OpenAI, where Codex listens to them, also when Claude is the coach. Sound from the game and people nearby may be on them.
- **Text**: the name of the game, your question, this game's goal and the AI's memory of it, the previous hint, the current scene, the title of the Steam note in use, and the language settings.
- With several AIs commenting together, the screenshot and text go to both companies, and each uses its own allowance.

What these companies do with what they receive depends on their terms and the settings of your account.

**What stays on the Deck**

- Recordings are kept in memory only, never in a file. So that the first word is not lost, recording starts as soon as the button goes down; after a short press it is thrown away at once and not sent.
- Screenshots are deleted after use. The AI's game memory and the settings are kept on the Deck; a question sends only those of the current game.
- The AIs' replies and your questions, spoken ones included, are written to the game's Steam notes, which Steam syncs to your Steam Cloud. You can switch this off in the settings.

**Your allowance**

- Every question uses the allowance of the account you chose. Talking also uses that of Codex.
- Watching for you keeps using it, also each time it finds that the moment has not come. It compares pictures on the Deck first and does not ask about one that is unchanged, empty or answered in the last three minutes. With 10% or less of the coach's plan left it pauses, to keep the rest for your own questions.

The AIs can only look, listen and answer. They cannot run commands or read or write files.

## Known limits

- The AI can misread, mishear or miscalculate. Check important choices yourself.
- An answer takes several seconds, too slow for fast action. With Claude as the coach, spoken questions take a few seconds more, because Codex writes them down first.
- Talking needs a Codex model that can hear. At the moment that is GPT-6.3 Astra, the default of Codex 0.180.0.
- The Deck's own microphone is preferred. Game sound from the speakers makes you harder to understand; speak closer to it where it is loud.
- The single button and the queue of v0.12 have not been fully tested on a real Steam Deck yet. If something goes wrong, please [open an issue](https://github.com/tunogya/skydeck/issues).
- Both AIs together take about 0.35 GB of memory. Without questions the second AI closes after 90 seconds and the coach after five minutes; starting again for the next question may take a second or two. The effect on frame rate and battery has not been measured; an icon that is always shown may cost a little battery, and you can turn that off.
- Please don't use it in competitive online games.

## Roadmap

For what is done, see [Releases](https://github.com/tunogya/skydeck/releases). The order and scope of what comes next depend on tests on the Deck and on feedback.

**Next**

- [ ] Check the single button, the queue, switching games and several AIs answering at once in Gaming Mode on a Steam Deck.
- [ ] Compare one and several AIs on the Deck: time to the first words, frame rate, power, memory and requests per hour.

**Ideas for later**

- **AIs sharing the work**: the coach makes a plan, and the others check the key numbers or point out risks.
- **Models on your own network**: a computer at home runs the model, and the Deck takes the screenshots and shows the hints.
- **Looking back**: a summary of important choices and goals for next time from the session's record, text only by default.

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
- `src/wave.ts`: the sound wave while recording
- `src/font.ts`: the font of the hints
- `src/index.tsx`: the quick access menu
- `src/steamNotes.ts`: writing replies to the Steam notes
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
