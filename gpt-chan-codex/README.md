# GPT 娘桌面伙伴

Windows 桌面伙伴，为 Codex CLI 和桌面端显示两套独立的立绘。默认启用「跟随模型」。

| Codex 模型 | 默认皮肤 |
| --- | --- |
| Sol 及所有其他非 Astra 模型，例如 `gpt-6.2-sol` | 短发水手服 Sol |
| GPT Astra，例如 `gpt-6.2-astra` | 长发缎带 Astra |

在 Windows 上跟随 Codex 窗口时，桌宠只读该窗口模型按钮的可访问性标签。切换模型或切换到另一聊天时，只要模型按钮显示新模型，桌宠就会更新。隐藏按钮、部分版本不暴露标签或使用 CLI 时，模型仍可由该轮 Hooks 提供。各模型可以保存自己的手动选肤，两套角色共用同一个尺寸，并按图像的可见高度绘制。选「跟随模型」可以清除当前模型的手动选择。首次收到事件前，桌宠会尝试读取用户配置中的默认模型。跟随桌面窗口时，立绘和表情分别绑定当前窗口的模型按钮和当前聊天。桌宠优先使用当前窗口公开且能在本机索引确认的会话 ID，否则用可访问性标题查找唯一会话。标题未加载或重名时，窗口按钮仍可提示工作中。

## 连接状态与立绘

设置中的「连接状态」只显示当前聊天和工作状态。拖动尺寸滑条会实时缩放立绘，窗口、设置栏和气泡保持原位。松手保存尺寸，关闭设置后窗口恢复紧凑布局。完成、取消、失败等待明确事件；只有窗口运行状态时，工作结束后回待机。信息仅显示在本机桌宠中。

立绘在所有表情下轻轻上提并拉伸，随后缓慢回落。切换表情时保持呼吸的节奏，Astra 的节奏较慢，起伏也更小。调大小和拖动时暂停，系统开启「减少动态效果」时关闭。

## 安装与卸载

需要 Windows x64 或 ARM64、可从命令行运行的 Codex CLI，以及加入 PATH 的 Python 3.9 或更新版本。解压 ZIP，切换到插件目录后运行：

```powershell
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

安装器从 Electron 官方发行页下载并校验运行时。已有官方 ZIP 可传 `-ElectronArchive .\electron-v45.5.0-win32-x64.zip`。安装器通过 Codex CLI 注册本地插件，并创建 Windows 登录时启动的轻量监听器。监听器只有发现 Codex 窗口时才启动桌宠。重新打开 Codex，在桌面端「设置 → Hooks」或 CLI 的 `/hooks` 审核并信任本插件的 Hooks。Codex 在插件脚本变化后会要求重新审核。

卸载命令：

```powershell
powershell -ExecutionPolicy Bypass -File .\uninstall.ps1
```

卸载会移除插件、启动项、端口和偏好。安装前的配置备份保存在 `%LOCALAPPDATA%\gpt-chan-codex`。安装器通过 Codex 自己的插件命令更新配置，保留用户的其他插件、Hook 来源和 `notify`。卸载时，若 Codex 的改动仅导致末尾空白变化，会还原安装前的文件字节。

## 30 秒演示

1. 选 Sol，发一句「帮我查看工作区文件，最后说完成」。看 Sol 进入思考、显示工具名，再进入完成表情。
2. 在同一会话切到 Astra。桌宠读取模型按钮后，立绘换成长发缎带 Astra。打开右侧齿轮，调大角色。切回 Sol 并提交消息，Sol 和 Astra 会保持同一个高度。
3. 连续戳 7 下看表情变化。可拖动、钉住或从右侧设置面板复位。用 `Ctrl+Alt+Shift+G` 或托盘双击恢复隐藏的伙伴。托盘「键盘互动」将焦点交给伙伴，可按 Enter 或空格戳。

## 跟随 Codex 窗口

默认贴在 Codex 桌面窗口的右下附近。窗口移动、跨屏或调整大小时重新定位。桌宠在 Windows 层级上紧邻 Codex，其他程序盖住 Codex 时也会盖住桌宠。最小化只隐藏桌宠，还原会显示；关闭最后一个 Codex 窗口时桌宠随之退出，下次打开 Codex 自动启动。拖动桌宠会调整相对 Codex 窗口的位置。只用 Codex CLI 时，可以从托盘关闭「跟随 Codex 窗口」来独立显示桌宠。独立模式会跟随 CLI 的工作事件，无法查看实际审批界面，因此不显示待审批表情。

## 表情与气泡

- 提交、请求模型和工具完成用思考表情；调用工具、启动分身用得意表情；当前聊天确实出现可点击的允许与拒绝按钮时，才用惊讶表情提示审批。自动审批不会触发。
- 完成或分身返回用开心表情；请求失败用伤心，连续失败或整理上下文时用铁盆。普通中断和工具中断有不同表情。响应里明确表示额度或余额耗尽时，切到「本轮因额度暂停」独立状态。短时限流仍是普通错误。
- 运行超过 30 秒没收到新事件时进入久候提醒。如果结束事件丢失，桌宠会自行回到待机。距上次在 Codex 或桌宠里的鼠标、键盘互动满 5 分钟才打哈欠，后台 Hooks 事件不会重置这段计时。忙碌时戳角色有专门回应；连续戳会有逐级变化，每次会换句。钉住、解锁和拖动也各有反馈。
- Sol 的反应更外露，久候时会走神，连续失败会戴上铁盆。Astra 久候时维持专注，连续失败会冷静复查，整理上下文和调用工具时也更克制。两套气泡都使用浅色绿底，运行中会轮换短句。

## 本机兼容性

- 本机为 `codex-cli 0.169.0-alpha.11.1`，`hooks` 和 `plugins` 均启用。本地市场由安装器注册；Codex 的插件缓存落在 `$CODEX_HOME\plugins\cache\gpt-chan-windows-local\gpt-chan-codex\1.0.0`。插件入口是 `.codex-plugin/plugin.json`，事件处理器在 `hooks/hooks.json`。同层 `hooks.json` 和 TOML Hooks 能同时加载，但 Codex 有启动提示，重复定义也会重复触发。
- 使用本机 Codex CLI 和本地 Responses 测试服务采集两种模型的实际 stdin。确认了 `SessionStart`、`UserPromptSubmit`、`PreToolUse`、`PreModelRequest`、`PostModelRequest`、`Stop` 和 `SessionEnd`。前六类样本都有 `hook_event_name`、`session_id`、`cwd`、`model`，轮次事件还有 `turn_id`。工具开始有 `tool_name`，模型请求结束有 `status`、`error`。会话结束样本省略了 `model`。工具完成、授权、分身、压缩和中断按官方结构接入，实际触发取决于当前客户端和操作。
- 探针的 `Stop` 没有错误字段。实际模型请求失败以 `PostModelRequest.status` 识别，第二次连续失败显示铁盆。普通工具命令退出非零是否会报告给桌宠取决于 Codex 的 Hook 载荷；并非每次命令失败都代表整轮失败。若另一版本仅提供 `notify`，只有整轮完成信号，无法精确显示开始、工具或可靠跟随模型。当前安装器使用本机已启用的 Hooks。
- 安装后还须在 Codex 审核 Hooks，才能收到思考、工具、完成和失败等事件。审批提示由当前桌面聊天的可操作按钮确认。
- 插件通过带本地令牌的 `127.0.0.1` HTTP 发送事件元数据。提示词、工具入参和输出不发送。桥接进程失败时保持 stdout 安静，并以状态码 0 结束。桌面模式由登录监听器负责自动启动。隐藏时窗口继续接收事件。手动退出当前桌宠可等到下次重新打开 Codex 时启动。
- 内置两套原尺寸（768×768）无损 WebP 半身表情、圆头像、透明边界数据和上游 MIT 许可。上游另有全身立绘，构图与这套半身表情不同。角色设计与美术署名见 `assets/NOTICE.md`。重做素材使用 Python 3 与 Pillow，运行 `python .\tools\fetch-gpt.py`；状态机回归测试运行 `node .\tools\test-state.js`。

参考：[Codex Hooks](https://learn.chatgpt.com/docs/hooks)、[插件打包与本地市场](https://developers.openai.com/plugins/build/plugins)、[Electron 发行包](https://github.com/electron/electron/releases/tag/v45.5.0)。
