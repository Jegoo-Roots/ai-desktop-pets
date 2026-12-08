$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'hooks-config.ps1')
Remove-GeminiHooks (Join-Path $env:USERPROFILE '.gemini/config/hooks.json')
$name = 'Gemini娘.lnk'
$oldName = 'Gemini Chan for Antigravity.lnk'
$startup = Join-Path ([Environment]::GetFolderPath('Startup')) $name
$programs = Join-Path ([Environment]::GetFolderPath('Programs')) $name
$desktop = Join-Path $env:LOCALAPPDATA 'stellar-companion/desktop-app/desktop'
if (Test-Path -LiteralPath $programs) {
    $wsh = New-Object -ComObject WScript.Shell
    $link = $wsh.CreateShortcut($programs)
    if ((Test-Path -LiteralPath $link.TargetPath) -and (Test-Path -LiteralPath (Join-Path $desktop 'main.js'))) {
        $quitArgs = '"' + $desktop + '" --quit'
        Start-Process -FilePath $link.TargetPath -ArgumentList $quitArgs -WindowStyle Hidden -Wait
    }
}
$previous = @(
    (Join-Path ([Environment]::GetFolderPath('Startup')) $oldName),
    (Join-Path ([Environment]::GetFolderPath('Programs')) $oldName)
)
foreach ($linkPath in @($startup,$programs) + $previous) {
    if (Test-Path -LiteralPath $linkPath) { Remove-Item -LiteralPath $linkPath }
}
Write-Output 'Gemini desktop shortcuts and hook removed. Skin preferences are kept.'


