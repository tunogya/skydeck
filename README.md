# Skydeck

**简体中文** | [English](README.en.md)

让 Claude 看一眼你的 Steam Deck 游戏画面，把下一步该做什么直接画在游戏上。

Skydeck 是一个 [Decky Loader](https://decky.xyz) 插件。它不针对某个游戏，看得见的画面就能分析：回合制战斗、解谜、找路、看不懂的菜单都可以。

![概念图：杀戮尖塔 2 的战斗画面，Claude 用 1、2 圈出出牌顺序，Claude、Codex、Grok 各发一条弹幕](docs/concept.jpg)

> **这是概念图，不是实际截图。** 目前插件只支持 Claude，圈注、编号和小螃蟹是现有功能的样子。Codex 和 Grok 的弹幕只是设想，尚未实现，图中文字均为示例。

## 能做什么

- **看画面给建议**：长按 R5，Claude 分析当前画面。建议像弹幕一样滑过一次，圈注和 1、2、3 的顺序编号留在画面上。
- **语音提问**：按住 L4 说话，松开后连同画面一起提问。语音在 Deck 本机识别。
- **自动指导**：画面变化并停稳后自动分析，适合回合制游戏。默认关闭。
- **游戏笔记**：Claude 记下牌组、装备、任务等要点，下次分析时参考。可以随时查看和清空。
- **小螃蟹**：半透明地待在屏幕顶部。走路是在思考，眨眼是在听你说话，变红是出错了。

插件只看画面，不读写游戏进程，也不替你操作。

## 需要什么

- Steam Deck，游戏模式
- [Decky Loader](https://github.com/SteamDeckHomebrew/decky-loader) 4.x
- 装好并登录的 [Claude Code](https://code.claude.com/docs)，位于 `~/.local/bin/claude`。每次分析都消耗这个账号的用量

界面和提示目前只有简体中文。

## 安装

目前没有现成的安装包，需要自己打包（Node.js 和 Python 3）：

```bash
git clone https://github.com/tunogya/skydeck
cd skydeck
npm ci --legacy-peer-deps
./package.sh
```

把生成的 `out/skydeck.zip` 放到 Deck 上，然后在 Decky 设置的 Developer（开发者）页面选择 **Install plugin from ZIP file**。

想用语音，再到快捷菜单的 Skydeck 里点一次“下载语音识别”（约 290 MB）。

## 怎么用

| 操作 | 作用 |
| --- | --- |
| 长按 R5 | 分析当前画面 |
| 短按 R5 | 关闭提示和圈注 |
| 按住 L4 | 说话提问，最长 20 秒 |
| 快捷菜单里的 Skydeck | 打字提问、写下这个游戏的目标、开关自动指导、查看笔记 |

游戏也会收到这些按键，有冲突就在设置里换成其他背键。

设置里还可以换模型、思考强度、自动指导间隔和小螃蟹的位置。要算数或规划时，把思考强度调到“仔细”，会更准，也更慢。

## 隐私和用量

- 每次分析会把**一张屏幕截图**、你的问题、这个游戏的目标和笔记发给 Claude。截图里如果有聊天或昵称，也会一起发出去。
- 本地截图用完即删。笔记和设置只保存在 Deck 上。
- 录音不上传、不保存，只有识别出的文字会发给 Claude。
- 自动指导先在本机比对画面，有变化才提问，但仍会持续消耗用量。

## 已知限制

- Claude 会看错或算错，重要的选择请自己再看一眼。
- 分析要等几秒，不适合需要快速反应的动作场面。
- 语音对中文较准，游戏里的英文名词容易听错。
- 小螃蟹常驻时图层一直开着，可能略微影响帧数和耗电，可以在设置里关掉常驻。
- 请不要在联机竞技游戏里使用。

## 开发

```bash
npm test          # 单元测试；LIVE=1 npm test 会真正调用 Claude
./package.sh      # 构建并打包到 out/
```

- `main.py`：截图、按键、调用 Claude、语音识别
- `src/guide.ts`：提问流程和状态
- `src/Overlay.tsx`：画在游戏上的内容
- `src/index.tsx`：快捷菜单

欢迎提 issue 和 PR。改进请保持通用，不做针对单个游戏的专用模式。

## 许可和致谢

代码使用 [BSD-3-Clause](LICENSE) 许可。

语音识别使用 [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx)（Apache-2.0）和 [SenseVoice](https://github.com/FunAudioLLM/SenseVoice) 模型（[模型许可](https://github.com/modelscope/FunASR/blob/main/MODEL_LICENSE)）。它们由用户自行下载，不包含在本仓库和安装包里。

Skydeck 是个人项目，与 Anthropic、Valve 及各游戏厂商无关。Claude 和小螃蟹形象归 Anthropic 所有。概念图的底图是《杀戮尖塔 2》的游戏画面，归 Mega Crit 所有。
