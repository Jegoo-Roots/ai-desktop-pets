$codex = (Get-Command codex.exe -ErrorAction Stop).Source
$codexHome = if ($env:CODEX_HOME) { $env:CODEX_HOME } else { Join-Path $env:USERPROFILE '.codex' }
$env:CODEX_HOME = $codexHome
$config = Join-Path $codexHome 'config.toml'
$marketName = 'gpt-chan-windows-local'
$selector = "gpt-chan-codex@$marketName"
$market = Join-Path $codexHome 'gpt-chan-marketplace'
$localState = Join-Path $env:LOCALAPPDATA 'gpt-chan-codex'
$roamingState = Join-Path $env:APPDATA 'gpt-chan-codex'
$startupLink = Join-Path ([Environment]::GetFolderPath('Startup')) 'GPT Chan Codex.lnk'

function Write-Utf8([string]$File, [string]$Content) {
    [IO.File]::WriteAllText($File, $Content, [Text.UTF8Encoding]::new($false))
}

function Invoke-Codex {
    & $codex @args
    if ($LASTEXITCODE) { throw "Codex 命令失败 ($LASTEXITCODE) $args" }
}

function Remove-OwnedDirectory([string]$Parent, [string]$Target, [string]$Leaf) {
    $expected = [IO.Path]::GetFullPath((Join-Path $Parent $Leaf))
    if (Test-Path -LiteralPath $Target) {
        $item = Get-Item -LiteralPath $Target -Force
        if ($item.FullName -ne $expected -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            throw "无法确认卸载目标 $Target"
        }
        Remove-Item -LiteralPath $item.FullName -Recurse -Force
    }
}

function Install-Electron([string]$ExistingArchive) {
    $version = '45.5.0'
    $arch = switch ($env:PROCESSOR_ARCHITEW6432) {
        'ARM64' { 'arm64' }
        'AMD64' { 'x64' }
        default {
            switch ($env:PROCESSOR_ARCHITECTURE) {
                'ARM64' { 'arm64' }
                'AMD64' { 'x64' }
                default { throw '需要 Windows x64 或 ARM64。' }
            }
        }
    }
    # SHA-256 published by the Electron project in the GitHub release asset metadata.
    $expected = @{
        x64 = '20155c8b8aa5b1f575f3757bdf21490e0bac2f19a65a26ce9ba99bcf9f2c69bd'
        arm64 = '5b00f9a9fb4dff9ce448b7ff33eae14af9318b3207f7a66170254cd541becd48'
    }[$arch]
    $destination = Join-Path $localState "electron-$version"
    $exe = Join-Path $destination 'electron.exe'
    $marker = Join-Path $destination '.verified'
    if ((Test-Path -LiteralPath $exe) -and (Test-Path -LiteralPath $marker) -and
        (Get-Content -LiteralPath $marker -Raw) -eq $expected) { return $exe }
    $asset = "electron-v$version-win32-$arch.zip"
    $tempArchive = $null
    try {
        if ($ExistingArchive) {
            $archive = (Resolve-Path -LiteralPath $ExistingArchive).Path
        } else {
            $tempArchive = Join-Path $localState ($asset + '.download.zip')
            $archive = $tempArchive
            $base = "https://github.com/electron/electron/releases/download/v$version"
            & curl.exe -fLsS --retry 2 --connect-timeout 15 "$base/$asset" -o $archive
            if ($LASTEXITCODE) { throw '无法下载 Electron。可以从官方发行页下载 ZIP 后使用 -ElectronArchive。' }
        }
        if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne $expected) {
            throw 'Electron SHA256 校验失败。'
        }
        Expand-Archive -LiteralPath $archive -DestinationPath $destination -Force
        if (-not (Test-Path -LiteralPath $exe)) { throw 'Electron 运行时解压失败。' }
        Write-Utf8 $marker $expected
        return $exe
    } finally {
        if ($tempArchive -and (Test-Path -LiteralPath $tempArchive)) {
            Remove-Item -LiteralPath $tempArchive -Force
        }
    }
}
