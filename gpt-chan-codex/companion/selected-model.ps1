# Read the active chat title, model picker, and manual approval controls for a matched Codex window.
param([long]$WindowHandle)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
$type = [System.Windows.Automation.AutomationElement]::ControlTypeProperty
$pickerTypes = [System.Windows.Automation.OrCondition]::new(
    [System.Windows.Automation.PropertyCondition]::new($type,[System.Windows.Automation.ControlType]::Button),
    [System.Windows.Automation.PropertyCondition]::new($type,[System.Windows.Automation.ControlType]::ComboBox)
)
$onScreen = [System.Windows.Automation.PropertyCondition]::new(
    [System.Windows.Automation.AutomationElement]::IsOffscreenProperty, $false
)
$condition = [System.Windows.Automation.AndCondition]::new($pickerTypes, $onScreen)
$chatDocument = [System.Windows.Automation.AndCondition]::new(
    [System.Windows.Automation.PropertyCondition]::new($type,[System.Windows.Automation.ControlType]::Document),
    [System.Windows.Automation.PropertyCondition]::new(
        [System.Windows.Automation.AutomationElement]::AutomationIdProperty, 'RootWebArea'
    ),
    $onScreen
)
$descendants = [System.Windows.Automation.TreeScope]::Descendants
$allowLabel = '^(Allow once|Allow this conversation|Always allow|Allow all edits|Allow similar commands|Approve once|允许一次|仅允许一次|仅此一次|仅本次允许|只允许一次|始终允许|允许此对话|允许此会话|允许本次对话|允许所有编辑|允许类似命令|允許一次|允許此對話|一律允許|一度だけ許可|この会話を許可|常に許可)$'
$denyLabel = '^(Deny|Decline|Reject|拒绝|不允许|不同意|拒絕|拒否)$'

function Read-Chat([long]$Handle) {
    $root = [System.Windows.Automation.AutomationElement]::FromHandle([IntPtr]$Handle)
    $document = $root.FindFirst($descendants, $chatDocument)
    if (-not $document) { return @{window=$Handle;title=$null;model=$null;approval=$false;busy=$false} }
    $title = $document.Current.Name.Trim()
    $sessionId = $null
    $value = $null
    if ($document.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$value)) {
        if ($value.Current.Value -match '^app://-/(?:local|thread|chat)/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?:[/?#]|$)') {
            $sessionId = $Matches[1]
        }
    }
    $bounds = $document.Current.BoundingRectangle
    $best = $null
    $modelRect = $null
    $stopButtons = [System.Collections.Generic.List[object]]::new()
    $bottom = $bounds.Top + $bounds.Height * 0.30
    $allows = [System.Collections.Generic.List[object]]::new()
    $denies = [System.Collections.Generic.List[object]]::new()
    foreach ($element in $document.FindAll($descendants, $condition)) {
        try {
            $current = $element.Current
            $rect = $current.BoundingRectangle
            if ($rect.IsEmpty) { continue }
            $label = $current.Name.Trim()
            if ($current.IsEnabled -and $current.ControlType -eq [System.Windows.Automation.ControlType]::Button) {
                if ($label -match '^(Stop|Stop generating|Stop response|Stop generation|Stop current turn|停止|停止生成|停止响应|停止回复|停止当前轮次|停止回覆)$') {
                    $stopButtons.Add($rect)
                }
                if ($label -match $allowLabel) { $allows.Add($rect) }
                if ($label -match $denyLabel) { $denies.Add($rect) }
            }
            if ($rect.Bottom -lt $bottom -or $current.AutomationId -notlike 'radix-*') { continue }
            if ($label -notmatch '^GPT[-\s]+(\d+(?:\.\d+)*)(?:[-\s]+(Sol|Astra|Terra|Nano|Mini|Pro|Codex))?(?:\b|$)') { continue }
            $best = "gpt-$($Matches[1])"
            if ($Matches[2]) { $best += '-' + $Matches[2].ToLowerInvariant() }
            $bottom = $rect.Bottom
            $modelRect = $rect
        } catch [System.Windows.Automation.ElementNotAvailableException] {}
    }

    $approval = $false
    foreach ($allow in $allows) {
        foreach ($deny in $denies) {
            $height = [Math]::Max($allow.Height, $deny.Height)
            if ([Math]::Abs($allow.Top - $deny.Top) -le 2.5 * $height -and
                [Math]::Abs($allow.Left - $deny.Left) -le 13 * $height) { $approval = $true }
        }
    }
    $busy = $false
    foreach ($stop in $stopButtons) {
        # Match the composer row when the model picker is available. Some compact layouts hide it.
        if ($modelRect -and [Math]::Abs($stop.Top - $modelRect.Top) -le 2 * [Math]::Max($stop.Height, $modelRect.Height)) {
            $busy = $true
        } elseif (-not $modelRect -and $stop.Top -gt $bounds.Top + $bounds.Height * 0.65) {
            $busy = $true
        }
    }
    return @{window=$Handle;title=$title;sessionId=$sessionId;model=$best;approval=$approval;busy=$busy}
}

function Write-Selection([long]$Handle) {
    $chat = @{window=$Handle;title=$null;model=$null;approval=$false;busy=$false}
    try { $chat = Read-Chat $Handle } catch {}
    [Console]::WriteLine(($chat | ConvertTo-Json -Compress))
}

if ($WindowHandle) { Write-Selection $WindowHandle; exit }
while ($null -ne ($line = [Console]::ReadLine())) {
    $handle = 0L
    if ([long]::TryParse($line, [ref]$handle) -and $handle -gt 0) {
        Write-Selection $handle
    }
}
