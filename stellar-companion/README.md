# Gemini娘

Windows 外置桌宠。它跟随 Antigravity，在 Antigravity 正上方显示。其他窗口盖到重叠部分时可以正常遮挡桌宠。可以自由拖动、戳戳、换肤和调大小。

## 本机安装与更新

在 PowerShell 中运行 `install-desktop.ps1`。安装后从开始菜单打开 **Gemini娘**，默认随 Windows 登录启动。安装脚本使用现有的 Electron 45.5.0 和 Python 3.10+，也可通过 `-ElectronExe`、`-PythonExe` 指定路径。

安装器把桌宠的事件处理器登记到 Antigravity 的全局 `%USERPROFILE%\.gemini\config\hooks.json`，并归档旧的内嵌插件。已有的其他 Hooks 会保留。侧栏、全页和聊天卡片不再加载。更新后打开一个新会话验证联动。

思考、调用工具、完成、失败和取消时会切换表情。台词参考 Gemini 4 Neon 的试写，保留自然的「喵」。桌宠只在本地记录简要事件状态，不保存提示词、工具参数、路径或原始报错。

## 设置与卸载

托盘可显示、隐藏或退出。设定保存在 `%LOCALAPPDATA%\stellar-companion\desktop-prefs.json`。运行 `uninstall-desktop.ps1` 可退出桌宠、移除快捷方式，并注销 Gemini娘自己的全局 Hook。其他 Hooks 与皮肤偏好保留。

齿轮里的「连接状态」可查看当前聊天、信号来源、工作状态和已确认的结果。只有界面信号时，忙碌结束后会安静回到待机。持续约 40 秒没有进展时会偶尔嘀咕一句。表情切换时呼吸持续，轻微位移和伸缩叠加。调尺寸和拖动时暂停，并遵循 Windows 的减少动画设置。

## 立绘与授权

- **星光猫耳**来自 [meow-ai-arena 的 Gemini 娘](https://github.com/chen-006/meow-ai-arena/tree/a15d0a0276f2ddd7a71d0fa7d406b0402f1201f2/art/expressions/Gemini_%E5%A4%A7)。角色形象设计参考：小叶子XIYZ；美术和制作：喵了个猫了个咪了个猫。MIT。
- **深蓝水手服**和**双星领结**来自 meow-ai-arena 的新版 [Gemini](https://github.com/chen-006/meow-ai-arena/tree/ed4ce4ba5d51f24b4d697b0ed37e752742944193/art/v2/expressions/Gemini)和 [Gemini_小](https://github.com/chen-006/meow-ai-arena/tree/ed4ce4ba5d51f24b4d697b0ed37e752742944193/art/v2/expressions/Gemini_%E5%B0%8F)，每套使用 12 张表情。角色形象设计参考：小叶子XIYZ；美术和制作：喵了个猫了个咪了个猫。MIT。
- **双子猫娘**和**星夜魔术师**来自 CrossPet 的 [Gemini 娘](https://github.com/lokicorvus/crosspet/tree/2b390b0eafc29553b075cba66bf3b3646f91d01e/characters/gemini)和[魔术师 Gemini](https://github.com/lokicorvus/crosspet/tree/2b390b0eafc29553b075cba66bf3b3646f91d01e/characters/gemini-magician)。原型参考社区 Gemini 娘设定，立绘和魔术师皮肤由 CrossPet 制作。插件使用裁剪、缩放过的透明静帧，按 [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) 授权。
- 素材和前端依赖的许可随附于 `assets`。两套 CrossPet 皮肤仅供非商业用途。
