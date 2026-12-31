# Skydeck（Decky 插件）

让 Claude 看一眼当前游戏画面，把提示文字、圆圈和方框画在游戏上。

- **长按 R5**：分析当前画面；**短按 R5**：关闭提示（可换成 L4/L5/R4）
- 小螃蟹待在屏幕顶部居中，走路时表示 Claude 正在想；位置和是否常驻可以设置
- 提示文字像字幕一样从右向左滑过一次；圈注和 1、2、3 的顺序编号留在画面上，短按 R5 关闭（最多两分钟）；没有编号的圈注在换画面后自动消失
- 思考强度可调：反应快选「快速」，要算数或规划选「仔细」
- 边想边显示：先出文字，再补圈注；分析途中画面换了，会作废并重新看一次
- **自动指导**：在本机比对画面，变化并停稳后才问 Claude，两次之间至少隔设定的秒数
- **游戏笔记**：Claude 会记下牌组、装备、任务等要点供下次参考，保存在本机，可在快捷菜单查看和清空
- **语音提问**：按住 L4 说话，松开后连同画面一起提问。先在快捷菜单里下载语音识别（约 290 MB）；识别在本机完成，录音不上传、不保存
- 快捷菜单里可以打字提问、设置每个游戏的目标、开启自动指导

需要 Steam Deck 游戏模式、Decky Loader 4.x，以及已登录的 Claude Code（`~/.local/bin/claude`）。
每次分析会把一张屏幕截图发给 Claude，并消耗该账号的用量；本地截图用完即删。
插件只看画面，不读写游戏进程，也不替你操作。联机竞技游戏请不要使用。

开发：`npm install --legacy-peer-deps`，`npm test`（`LIVE=1` 会真正调用 Claude），`./package.sh` 打包到 `out/`。

语音识别使用 [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx)（Apache-2.0）和 [SenseVoice](https://github.com/FunAudioLLM/SenseVoice) 模型（[模型许可](https://github.com/modelscope/FunASR/blob/main/MODEL_LICENSE)），由用户自行下载，不包含在本仓库和安装包里。

Skydeck 是个人项目，与 Anthropic、Valve 及各游戏厂商无关。Claude 和小螃蟹形象归 Anthropic 所有。
