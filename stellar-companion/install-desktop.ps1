param([string]$ElectronExe, [string]$PythonExe, [switch]$NoStartup, [switch]$Diagnostics, [switch]$NoLaunch)
$ErrorActionPreference = 'Stop'
$data = Join-Path $env:LOCALAPPDATA 'stellar-companion'
$package = Join-Path $data 'desktop-app'
$config = Join-Path $env:USERPROFILE '.gemini/config'
$plugin = Join-Path $config 'plugins/stellar-companion'
. (Join-Path $PSScriptRoot 'hooks-config.ps1')
$desktop = Join-Path $package 'desktop'
$utf8 = [Text.UTF8Encoding]::new($false)

if (-not $PythonExe) { $PythonExe = (Get-Command python.exe -CommandType Application | Select-Object -First 1).Source }
$PythonExe = (Resolve-Path -LiteralPath $PythonExe).Path
& $PythonExe -c "import sys; sys.exit(sys.version_info < (3,10))"
if ($LASTEXITCODE) { throw 'Python 3.10 or newer is required.' }

if (-not $ElectronExe) {
    $runtime = Join-Path $data 'electron-45.5.0'
    $ElectronExe = Join-Path $runtime 'electron.exe'
    if (-not (Test-Path -LiteralPath $ElectronExe)) {
        $existing = Join-Path $env:LOCALAPPDATA 'gpt-chan-codex/electron-45.5.0'
        if (-not (Test-Path -LiteralPath (Join-Path $existing '.verified'))) {
            throw 'Specify -ElectronExe with the path to Electron 45.5.0, or install the GPT Chan runtime first.'
        }
        New-Item -ItemType Directory -Force $runtime | Out-Null
        Get-ChildItem -LiteralPath $existing -Force | Copy-Item -Destination $runtime -Recurse -Force
    }
}
$ElectronExe = (Resolve-Path -LiteralPath $ElectronExe).Path

New-Item -ItemType Directory -Path $package -Force | Out-Null
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'desktop'),(Join-Path $PSScriptRoot 'assets') -Destination $package -Force -Recurse
[IO.File]::WriteAllText((Join-Path $desktop 'runtime.json'), (@{python=$PythonExe} | ConvertTo-Json), $utf8)

Set-GeminiHooks (Join-Path $config 'hooks.json') $PythonExe (Join-Path $desktop 'hook.py')

# Move the old plugin outside Antigravity's discovery directory after the global hook is ready.
if (Test-Path -LiteralPath (Join-Path $plugin 'plugin.json')) {
    $old = Get-Item -LiteralPath $plugin -Force
    $manifest = Get-Content -LiteralPath (Join-Path $old.FullName 'plugin.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($old.FullName -ne [IO.Path]::GetFullPath($plugin) -or
        ($old.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $manifest.name -ne 'stellar-companion') {
        throw "Could not verify the old Gemini companion plugin: $plugin"
    }
    $archive = Join-Path $data 'legacy-plugins'
    New-Item -ItemType Directory -Path $archive -Force | Out-Null
    if ((Get-Item -LiteralPath $archive -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) {
        throw "Could not verify the plugin archive directory: $archive"
    }
    $backup = Join-Path $archive ('stellar-companion-' + [Guid]::NewGuid().ToString('N'))
    try {
        Move-Item -LiteralPath $old.FullName -Destination $backup
    } catch [IO.IOException] {
        # The old MCP server may still hold its working directory open.
        $scriptPath = (Join-Path $old.FullName 'scripts/companion.py').Replace('\','/')
        $legacy = Get-CimInstance Win32_Process -Filter "Name='python.exe'" -ErrorAction SilentlyContinue |
            Where-Object { $_.CommandLine -and $_.CommandLine.Replace('\','/').IndexOf($scriptPath, [StringComparison]::OrdinalIgnoreCase) -ge 0 }
        if (-not $legacy) { throw }
        foreach ($server in $legacy) { Stop-Process -Id $server.ProcessId -ErrorAction SilentlyContinue }
        Move-Item -LiteralPath $old.FullName -Destination $backup
    }
    Write-Output "Previous in-app plugin archived at: $backup"
}

$name = 'Gemini娘.lnk'
$oldName = 'Gemini Chan for Antigravity.lnk'
$wsh = New-Object -ComObject WScript.Shell
$quotedPath = '"' + $desktop + '"'
$folders = @([Environment]::GetFolderPath('Programs'))
if (-not $NoStartup) { $folders += [Environment]::GetFolderPath('Startup') }
foreach ($folder in $folders) {
    $link = $wsh.CreateShortcut((Join-Path $folder $name))
    $link.TargetPath = $ElectronExe
    $link.Arguments = $quotedPath
    $link.WorkingDirectory = $desktop
    $link.Description = 'Gemini娘'
    $link.Save()
}
foreach ($folder in @([Environment]::GetFolderPath('Programs'),[Environment]::GetFolderPath('Startup'))) {
    $oldPath = Join-Path $folder $oldName
    if ((Test-Path -LiteralPath $oldPath) -and $wsh.CreateShortcut($oldPath).Arguments -eq $quotedPath) {
        Remove-Item -LiteralPath $oldPath
    }
}
$launch = $quotedPath
if ($Diagnostics) { $launch += ' --diagnostics' }
if (-not $NoLaunch) {
    Start-Process -FilePath $ElectronExe -ArgumentList $launch -WorkingDirectory $desktop -WindowStyle Hidden
}
Write-Output $desktop




