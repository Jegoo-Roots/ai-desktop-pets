$GeminiHookGroup = 'gemini-chan-desktop'

function Get-GeminiHookConfig([string]$File) {
    if (-not (Test-Path -LiteralPath $File)) { return [pscustomobject]@{} }
    $config = Get-Content -LiteralPath $File -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($config -isnot [pscustomobject]) { throw "Invalid Antigravity hooks file: $File" }
    return $config
}

function Save-GeminiHookConfig([string]$File, [pscustomobject]$Config) {
    $directory = Split-Path -Parent $File
    New-Item -ItemType Directory -Path $directory -Force | Out-Null
    $id = [Guid]::NewGuid().ToString('N')
    $temp = Join-Path $directory "gemini-chan-hooks-$id.tmp"
    $backup = Join-Path $directory "gemini-chan-hooks-$id.bak"
    try {
        $json = $Config | ConvertTo-Json -Depth 100
        [IO.File]::WriteAllText($temp, $json + [Environment]::NewLine, [Text.UTF8Encoding]::new($false))
        if ([IO.File]::Exists($File)) { [IO.File]::Replace($temp, $File, $backup) }
        else { [IO.File]::Move($temp, $File) }
    } finally {
        if ([IO.File]::Exists($temp)) { [IO.File]::Delete($temp) }
    }
}

function Set-GeminiHooks([string]$File, [string]$Python, [string]$Script) {
    $config = Get-GeminiHookConfig $File
    $pythonCommand = $Python.Replace('\','/')
    if ($pythonCommand -match '\s') { $pythonCommand = '"' + $pythonCommand + '"' }
    $scriptArg = '"' + $Script.Replace('\','/') + '"'
    $events = [ordered]@{}
    foreach ($event in @('SessionStart','PreInvocation','PostInvocation','PreToolUse','PostToolUse','Stop')) {
        $handler = [ordered]@{type='command'; command="$pythonCommand -B $scriptArg $event"; timeout=2}
        if ($event -in @('PreToolUse','PostToolUse')) {
            $events[$event] = @([ordered]@{matcher=''; hooks=@($handler)})
        } else {
            $events[$event] = @($handler)
        }
    }
    $current = $config.PSObject.Properties[$GeminiHookGroup]
    if ($current) {
        if ($current.Value.SessionStart[0].command -notlike '*desktop-app/desktop/hook.py*') {
            throw "The global hook group '$GeminiHookGroup' is already in use."
        }
        if (($current.Value | ConvertTo-Json -Depth 100 -Compress) -eq ($events | ConvertTo-Json -Depth 100 -Compress)) { return }
        $current.Value = [pscustomobject]$events
    } else {
        Add-Member -InputObject $config -MemberType NoteProperty -Name $GeminiHookGroup -Value ([pscustomobject]$events)
    }
    Save-GeminiHookConfig $File $config
}

function Remove-GeminiHooks([string]$File) {
    $config = Get-GeminiHookConfig $File
    $current = $config.PSObject.Properties[$GeminiHookGroup]
    if (-not $current -or $current.Value.SessionStart[0].command -notlike '*desktop-app/desktop/hook.py*') { return }
    $config.PSObject.Properties.Remove($GeminiHookGroup)
    Save-GeminiHookConfig $File $config
}
