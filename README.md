# Skydeck（Decky 插件）

让 Claude 看一眼当前游戏画面，把提示文字、圆圈、方框和箭头画在游戏上。

- **长按 R5**：分析当前画面；**短按 R5**：关闭提示（可换成 L4/L5/R4）
- 快捷菜单里可以打字提问、设置每个游戏的目标、开启自动指导

需要 Steam Deck 游戏模式、Decky Loader 4.x，以及已登录的 Claude Code（`~/.local/bin/claude`）。
每次分析会把一张屏幕截图发给 Claude，并消耗该账号的用量；本地截图用完即删。
插件只看画面，不读写游戏进程，也不替你操作。联机竞技游戏请不要使用。

开发：`npm install --legacy-peer-deps`，`npm test`（`LIVE=1` 会真正调用 Claude），`./package.sh` 打包到 `out/`。
