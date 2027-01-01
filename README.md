# Skydeck

**简体中文** | [English](README.en.md)

让 Claude、Codex 或 Antigravity 看一眼你的 Steam Deck 游戏画面，把下一步该做什么直接画在游戏上。

Skydeck 是一个 [Decky Loader](https://decky.xyz) 插件。它不针对某个游戏，看得见的画面就能分析：回合制战斗、解谜、找路、看不懂的菜单都可以。

![概念图：杀戮尖塔 2 的战斗画面，Claude 用 1、2 圈出出牌顺序，Claude、Codex、Grok 各发一条弹幕](docs/concept.jpg)

> **这是概念图，不是实际截图。** 圈注、编号、小螃蟹，以及 Claude 和 Codex 一起发弹幕，是现有功能的样子。Grok 只是设想，尚未实现，图中文字均为示例。

## 能做什么

- **选主教练**：自动检测这台 Deck 上装好并登录的 Claude Code、Codex 和 Antigravity CLI，在设置里切换，默认 Claude。
- **看画面给建议**：长按 R5，主教练分析当前画面。建议像弹幕一样滑过一次，圈注和 1、2、3 的顺序编号留在画面上，短按 R5 关闭，最多保留两分钟；没有编号的圈注在画面换掉后会自动消失。
- **圈注和弹幕可以分别开关**：默认都打开，至少保留一个。关掉圈注后，弹幕会自己把话说清楚；关掉弹幕后只画圈注，没有东西可圈或你打字提问时仍用文字回答。
- **固定弹幕**：打开后弹幕停在画面上方不滑动，直到你短按 R5、下一次提问，或满两分钟。默认关闭。
- **多个 AI 一起发弹幕**：在设置里打开后，每次手动提问会同时问所有可用的 AI。圈注只由主教练画，其他 AI 在下面各占一行发弹幕，带自己的图标。默认关闭，因为每家的用量都会消耗。
- **跟随游戏语言**：弹幕、标签和笔记自动使用游戏画面里的语言，不用设置。画面上没有文字时沿用这个游戏之前的语言，还没有就用 Steam 的语言。打字提问时，用你提问的语言回答。
- **打字提问**：想问具体的问题，在快捷菜单里输入，主教练会结合画面回答。
- **自动指导**：画面变化并停稳后自动分析，适合回合制游戏。默认关闭。
- **游戏笔记**：主教练记下牌组、装备、任务等要点，下次分析时参考。可以随时查看和清空。
- **额度提醒**：主教练的额度剩 25% 或更少时，图标旁用小字显示还剩多少；充足时不显示。
- **小螃蟹**：半透明地待在屏幕顶部。走路是在思考，变红是出错了。主教练是 Codex 或 Antigravity 时，换成它的图标，思考时忽明忽暗。
- **颜色自动适应**：文字和圈注的颜色按背后的游戏画面自动选，不用手动调。

插件只看画面，不读写游戏进程，也不替你操作。

## 需要什么

- Steam Deck，游戏模式
- [Decky Loader](https://github.com/SteamDeckHomebrew/decky-loader) 4.x
- 至少装好并登录一个：[Claude Code](https://code.claude.com/docs)，或 [Codex CLI](https://learn.chatgpt.com/docs/codex/cli)（在 0.180.0 上开发，太旧的版本会提示更新），或 [Antigravity CLI](https://antigravity.google/docs/cli/headless)（在 1.6.7 上开发；请在 Deck 本机的终端登录，通过 SSH 登录的话插件可能读不到）。每次分析都消耗所选账号的用量

AI 的提示跟随游戏语言；插件菜单和出错提示目前只有简体中文。

## 安装

1. 在 Decky 设置的 General（通用）页面打开 Developer mode（开发者模式）。
2. 在 Developer（开发者）页面找到从 URL 安装插件的选项，填入：

   ```
   https://github.com/tunogya/skydeck/releases/latest/download/skydeck.zip
   ```

这个地址总是指向最新版。也可以在 [Releases](https://github.com/tunogya/skydeck/releases) 下载 `skydeck.zip`，放到 Deck 上，再选择 **Install plugin from ZIP file**。更新时重复同样的步骤；Skydeck 菜单最下面可以一键复制这个地址，也能看到当前版本。

## 怎么用

| 操作 | 作用 |
| --- | --- |
| 长按 R5 | 分析当前画面 |
| 短按 R5 | 关闭提示和圈注 |
| 快捷菜单里的 Skydeck | 打字提问、写下这个游戏的目标、开关自动指导、重看上一条提示、查看笔记 |

游戏也会收到 R5 的按键，有冲突就在设置里换成 L4、L5 或 R4。

设置里还可以换主教练、模型、思考强度、自动指导间隔和 Agent 的位置。要算数或规划时，把思考强度调到“仔细”，会更准，也更慢。

## 隐私和用量

- 每次分析会把**一张屏幕截图**、你的问题、这个游戏的目标和笔记发给当前的主教练：Claude（Anthropic）、Codex（OpenAI）或 Antigravity（Google）。打开“多个 AI 一起发弹幕”后，手动提问时会发给所有可用的 AI。Antigravity 是否用这些内容改进产品，取决于你在 Antigravity 里的遥测设置。截图里如果有聊天或昵称，也会一起发出去。
- 主教练只能看图回答，不能执行命令或读写文件。
- 本地截图用完即删。Antigravity CLI 会自己留一份截图，Skydeck 让它存在单独的临时文件夹里，下次提问或它退出时删除，不会进入你的 Antigravity 对话记录。笔记和设置保存在 Deck 上，只有分析时才把这个游戏的笔记和目标发出去。
- 自动指导先在本机比对画面，有变化才提问，但仍会持续消耗用量。

## 已知限制

- AI 会看错或算错，重要的选择请自己再看一眼。
- 分析要等几秒，不适合需要快速反应的动作场面。
- 多个 AI 一起发弹幕时，几个程序会同时运行，对帧数的影响还没有测过。
- Agent 图标常驻时图层一直开着，可能略微影响帧数和耗电，可以在设置里关掉常驻。
- 请不要在联机竞技游戏里使用。

## 开发

```bash
npm ci --legacy-peer-deps
npm test          # 单元测试；LIVE=1 会真正调用 Claude，LIVE=codex 或 LIVE=antigravity 调用另外两家
./package.sh      # 构建并打包到 out/
```

- `main.py`：截图、按键、检测和调用 Claude、Codex 与 Antigravity
- `src/guide.ts`：提问流程和状态
- `src/Overlay.tsx`：画在游戏上的内容
- `src/font.ts`：弹幕字体
- `src/index.tsx`：快捷菜单

欢迎提 issue 和 PR。改进请保持通用，不做针对单个游戏的专用模式。

### 版本号和发布

版本号写在 `package.json`，格式是 `主.次.修订`，对应的标签是 `v0.2.0` 这种形式：

- **修订号**（0.2.0 → 0.2.1）：只修问题或微调，用法不变。
- **次版本号**（0.2.1 → 0.3.0）：有新功能，或者用法、外观有明显变化。
- **主版本号**：日常使用稳定后升到 1.0.0；之后只在旧设置或旧用法不再兼容时增加。

要发布时，在 PR 里运行 `npm version minor --no-git-tag-version`（或 `patch`、`major`）。合并到 `main` 后，GitHub Actions 会测试、打包、打标签并发布 Release。版本号没变的合并不会发布。已发布的版本不替换，有问题就发下一个修订号。

## 许可和致谢

代码使用 [BSD-3-Clause](LICENSE) 许可。

Skydeck 是个人项目，与 Anthropic、OpenAI、Google、Valve 及各游戏厂商无关。Claude 和小螃蟹形象归 Anthropic 所有，Codex 及其图标归 OpenAI 所有，Antigravity 及其图标归 Google 所有。图标的矢量文件来自 [Lobe Icons](https://github.com/lobehub/lobe-icons)（MIT）。弹幕字体是 atelierAnchor 的[得意黑](https://github.com/atelier-anchor/smiley-sans)，使用 SIL OFL 1.1 许可。概念图的底图是《杀戮尖塔 2》的游戏画面，归 Mega Crit 所有。
