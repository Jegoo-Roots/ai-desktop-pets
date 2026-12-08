# AI 桌宠 · 1.0

两套 Windows 桌宠，分别陪伴 Codex 和 Antigravity。它们可以跟随当前窗口、换表情、调大小、换肤，还有各自的气泡台词和轻微呼吸动画。

| 桌宠 | 对应应用 | 安装文档 |
| --- | --- | --- |
| **ChatGPT 娘** | Codex，包含 Sol 和 Astra 两套立绘 | [ChatGPT 娘使用说明](gpt-chan-codex/README.md) |
| **Gemini 娘** | Antigravity，包含五套可选立绘 | [Gemini 娘使用说明](stellar-companion/README.md) |

## 下载和安装

在仓库的 [Releases → 1.0](https://github.com/Jegoo-Roots/ai-desktop-pets/releases/tag/v1.0.0) 下载所需 ZIP，解压后在对应目录打开 PowerShell。两套桌宠可以分别安装。

**ChatGPT 娘**需要 Windows x64 或 ARM64、Python 3.9+ 和可从命令行调用的 Codex CLI。安装器会从 Electron 官方发行页下载并校验运行时。

```powershell
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

重新打开 Codex 后，在「设置 → Hooks」审核该桌宠的 Hooks。

**Gemini 娘**需要 Windows、Python 3.10+、Antigravity 和 Electron 45.5.0。首次单独安装时，从官方发行页下载与你系统架构相符的 ZIP，核对官方 SHA-256 后解压。

```powershell
powershell -ExecutionPolicy Bypass -File .\install-desktop.ps1 -ElectronExe "C:\Tools\Electron\electron.exe"
```

安装后重新打开 Antigravity，或开启一个新会话。可以从开始菜单打开「Gemini娘」。单独安装不需要预先安装 ChatGPT 娘。Electron 不包含在桌宠 ZIP 中。[Electron 45.5.0 官方下载](https://github.com/electron/electron/releases/tag/v45.5.0)

卸载分别运行对应目录的 `uninstall.ps1` 或 `uninstall-desktop.ps1`。移动鼠标到立绘右侧，可打开齿轮设置。

## 源码与许可

本项目原创代码采用 [MIT](LICENSE)。图片及第三方组件采用各自的许可。Gemini 娘内含两套 **CC BY-NC-SA 4.0** 立绘，转发或二创应保留署名、标明改动并遵守非商业和相同方式共享条款。完整来源、署名和适用范围见 [第三方许可](THIRD_PARTY_NOTICES.md)。

这是非官方同人桌宠项目。ChatGPT、Codex、Gemini 和 Antigravity 名称用于说明适配对象，其权利归各自权利方所有。
