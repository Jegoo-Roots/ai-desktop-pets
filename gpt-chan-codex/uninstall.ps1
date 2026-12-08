[CmdletBinding()]
param([switch]$NoStartup)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'tools\setup-common.ps1')

$watcherPid = Join-Path $localState 'watcher.pid'
if (Test-Path -LiteralPath $watcherPid) {
    $watcherId = 0
    if ([int]::TryParse((Get-Content -LiteralPath $watcherPid -Raw).Trim(), [ref]$watcherId)) {
        $watcher = Get-CimInstance Win32_Process -Filter "ProcessId = $watcherId"
        $watcherPath = Join-Path $market 'plugins\gpt-chan-codex\companion\watch-codex.py'
        if ($watcher -and $watcher.Name -in @('pythonw.exe','python.exe') -and
            $watcher.CommandLine -and $watcher.CommandLine.Contains($watcherPath)) {
            Stop-Process -Id $watcherId -ErrorAction SilentlyContinue
            Wait-Process -Id $watcherId -Timeout 5 -ErrorAction SilentlyContinue
        }
    }
}

if (Test-Path -LiteralPath $market) {
    $listed = Get-Content -LiteralPath $config -Raw -ErrorAction SilentlyContinue
    if ($listed -and $listed.Contains($selector)) { Invoke-Codex plugin remove $selector }
    if ($listed -and $listed.Contains($marketName)) { Invoke-Codex plugin marketplace remove $marketName }
    $baseline = Join-Path $localState 'config-baseline'
    $original = Join-Path $baseline 'original.toml'
    if ((Test-Path -LiteralPath $baseline) -and (Test-Path -LiteralPath $config)) {
        $current = [IO.File]::ReadAllText($config)
        if (Test-Path -LiteralPath $original) {
            $before = [IO.File]::ReadAllText($original)
            if ($current.TrimEnd() -ceq $before.TrimEnd()) {
                Copy-Item -LiteralPath $original -Destination $config -Force
            }
        } elseif ([string]::IsNullOrWhiteSpace($current)) {
            Remove-Item -LiteralPath $config -Force
        }
    }
    Remove-OwnedDirectory $localState $baseline 'config-baseline'
}
if (-not $NoStartup -and (Test-Path -LiteralPath $startupLink)) { Remove-Item -LiteralPath $startupLink -Force }

$pidFile = Join-Path $localState 'pid'
if (Test-Path -LiteralPath $pidFile) {
    $companionId = 0
    if ([int]::TryParse((Get-Content -LiteralPath $pidFile -Raw).Trim(), [ref]$companionId)) {
        $process = Get-CimInstance Win32_Process -Filter "ProcessId = $companionId"
        $pluginDir = Join-Path $market 'plugins\gpt-chan-codex'
        $cacheDir = Join-Path $codexHome "plugins\cache\$marketName\gpt-chan-codex"
        if ($process -and $process.Name -eq 'electron.exe' -and $process.CommandLine -and
            ($process.CommandLine.Contains($pluginDir) -or $process.CommandLine.Contains($cacheDir))) {
            Stop-Process -Id $companionId -ErrorAction SilentlyContinue
            Wait-Process -Id $companionId -Timeout 5 -ErrorAction SilentlyContinue
        }
    }
}

Remove-OwnedDirectory $codexHome $market 'gpt-chan-marketplace'
Remove-OwnedDirectory $env:APPDATA $roamingState 'gpt-chan-codex'
# Keep the pre-install config backups for recovery.
foreach ($leaf in @('port','token','pid','watcher.pid','runtime.json','launch-request.json','hook.log')) {
    $file = Join-Path $localState $leaf
    if (Test-Path -LiteralPath $file) { Remove-Item -LiteralPath $file -Force }
}
Remove-OwnedDirectory $localState (Join-Path $localState 'electron-45.5.0') 'electron-45.5.0'
Write-Host 'GPT 娘桌面伙伴已卸载。'
