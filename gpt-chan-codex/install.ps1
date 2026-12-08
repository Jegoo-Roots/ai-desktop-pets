[CmdletBinding()]
param([string]$ElectronExe, [string]$ElectronArchive, [switch]$NoStart, [switch]$NoStartup)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'tools\setup-common.ps1')

if (-not (Get-Command python.exe -ErrorAction SilentlyContinue)) { throw '请先安装 Python 3，并将 python.exe 加入 PATH。' }
$null = & python.exe -c 'import sys; assert sys.version_info >= (3, 9)'
if ($LASTEXITCODE) { throw '需要 Python 3.9 或更新版本。' }

New-Item -ItemType Directory -Force -Path $market, $localState | Out-Null
if ($ElectronExe -and $ElectronArchive) { throw '请选择 ElectronExe 或 ElectronArchive 之一。' }
if ($ElectronExe) {
    $electron = (Resolve-Path -LiteralPath $ElectronExe).Path
    if ([IO.Path]::GetFileName($electron) -ne 'electron.exe') { throw '请选择官方 Electron 发行包中的 electron.exe。' }
} else {
    $electron = Install-Electron $ElectronArchive
}

$baseline = Join-Path $localState 'config-baseline'
if (-not (Test-Path -LiteralPath $baseline)) {
    New-Item -ItemType Directory -Path $baseline | Out-Null
    if (Test-Path -LiteralPath $config) {
        Copy-Item -LiteralPath $config -Destination (Join-Path $baseline 'original.toml')
    }
}
if (Test-Path -LiteralPath $config) {
    $backup = Join-Path $localState ('config-before-install-' + [Guid]::NewGuid() + '.toml')
    Copy-Item -LiteralPath $config -Destination $backup
    Write-Host "Codex 配置备份 $backup"
}

$plugin = Join-Path $market 'plugins\gpt-chan-codex'
New-Item -ItemType Directory -Force -Path $plugin | Out-Null
foreach ($part in @('.codex-plugin','assets','companion','hooks')) {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $part) -Destination $plugin -Recurse -Force
}
$manifest = @{
    name = $marketName
    interface = @{ displayName = 'GPT 娘桌面伙伴' }
    plugins = @(@{
        name = 'gpt-chan-codex'
        source = @{ source = 'local'; path = './plugins/gpt-chan-codex' }
        policy = @{ installation = 'AVAILABLE'; authentication = 'ON_INSTALL' }
        category = 'Productivity'
    })
}
$marketMetadata = Join-Path $market '.agents\plugins'
New-Item -ItemType Directory -Force -Path $marketMetadata | Out-Null
Write-Utf8 (Join-Path $marketMetadata 'marketplace.json') ($manifest | ConvertTo-Json -Depth 8)

Invoke-Codex plugin marketplace add $market
Invoke-Codex plugin add $selector
Write-Utf8 (Join-Path $localState 'runtime.json') (@{ electron = $electron; python = (Get-Command python.exe).Source } | ConvertTo-Json -Compress)

$pythonw = (Get-Command pythonw.exe -ErrorAction SilentlyContinue).Source
if (-not $pythonw) { $pythonw = (Get-Command python.exe).Source }
$launchArgs = '"' + (Join-Path $plugin 'companion\watch-codex.py') + '"'
if (-not $NoStartup) {
    $shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($startupLink)
    $shortcut.TargetPath = $pythonw
    $shortcut.Arguments = $launchArgs
    $shortcut.WorkingDirectory = $plugin
    $shortcut.Description = 'GPT 娘桌面伙伴'
    $shortcut.Save()
}
if (-not $NoStart) {
    Start-Process -FilePath $pythonw -ArgumentList $launchArgs -WorkingDirectory $plugin -WindowStyle Hidden
}
Write-Host '安装完成。重新启动 Codex 后，在设置 → Hooks 或 CLI 的 /hooks 审核并信任 GPT 娘 Hooks。'
Write-Host '回滚运行同目录下的 uninstall.ps1。'
