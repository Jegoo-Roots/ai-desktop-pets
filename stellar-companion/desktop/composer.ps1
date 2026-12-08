# Read only the bounds of the visible Antigravity composer and its conversation identifier.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class ComposerDpi {
    [DllImport("user32.dll")]
    public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
}
"@
[void][ComposerDpi]::SetThreadDpiAwarenessContext([IntPtr](-4))
$ae = [Windows.Automation.AutomationElement]
$scope = [Windows.Automation.TreeScope]::Descendants
$onScreen = [Windows.Automation.PropertyCondition]::new($ae::IsOffscreenProperty, $false)
$names = foreach ($name in @('Message input','消息输入框','消息输入','輸入訊息','メッセージ入力')) {
    [Windows.Automation.PropertyCondition]::new($ae::NameProperty, $name)
}
$inputs = [Windows.Automation.AndCondition]::new($onScreen, [Windows.Automation.OrCondition]::new([Windows.Automation.Condition[]]$names))
$stopNames = foreach ($name in @('Stop','Stop generating','Stop response','Stop current turn','停止','停止生成','停止回复','停止回覆','応答を停止')) {
    [Windows.Automation.PropertyCondition]::new($ae::NameProperty, $name)
}
$stopButtons = [Windows.Automation.AndCondition]::new(
    $onScreen, [Windows.Automation.OrCondition]::new([Windows.Automation.Condition[]]$stopNames),
    [Windows.Automation.PropertyCondition]::new($ae::ControlTypeProperty,[Windows.Automation.ControlType]::Button)
)
$documents = [Windows.Automation.AndCondition]::new(
    $onScreen, [Windows.Automation.PropertyCondition]::new($ae::AutomationIdProperty, 'RootWebArea'),
    [Windows.Automation.PropertyCondition]::new($ae::ControlTypeProperty,[Windows.Automation.ControlType]::Document)
)
while ($null -ne ($line = [Console]::ReadLine())) {
    $handle = 0L
    if (-not [long]::TryParse($line,[ref]$handle)) { continue }
    $reply = @{window=$handle; rect=$null; session=$null; chat=$false; title=$null; busy=$null}
    try {
        $root = $ae::FromHandle([IntPtr]$handle)
        $bounds = $root.Current.BoundingRectangle
        $main = $null
        foreach ($document in $root.FindAll($scope,$documents)) {
            $pattern = $null
            if (-not $document.TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern,[ref]$pattern)) { continue }
            $url = $pattern.Current.Value
            if ($url -match '^https?://(?:127\.0\.0\.1|localhost)(?::\d+)?/(?<route>[^?#]*)') {
                $main = $document
                $reply.chat = $Matches.route -like 'c/*'
                if ($Matches.route -match '^c/(?<id>[a-zA-Z0-9_-]{1,80})(?:/|$)') {
                    $reply.session = $Matches.id
                    $reply.title = ($document.Current.Name -replace '\s*[-—]\s*Antigravity\s*$','').Trim()
                }
                break
            }
        }
        if (-not $main) { $main = $root }
        $best = [Windows.Rect]::Empty
        foreach ($element in $main.FindAll($scope,$inputs)) {
            try {
                $rect = $element.Current.BoundingRectangle
                if ($rect.IsEmpty -or $rect.Width -lt 90 -or $rect.Bottom -lt ($bounds.Top + 0.42 * $bounds.Height)) { continue }
                if ($best.IsEmpty -or $rect.Width -gt $best.Width) { $best = $rect }
            } catch [Windows.Automation.ElementNotAvailableException] {}
        }
        if (-not $best.IsEmpty) {
            $reply.rect = @{x=[int]$best.X;y=[int]$best.Y;width=[int]$best.Width;height=[int]$best.Height}
            $reply.busy = $false
            foreach ($button in $main.FindAll($scope,$stopButtons)) {
                $control = $button.Current
                $rect = $control.BoundingRectangle
                if ($control.IsEnabled -and -not $rect.IsEmpty -and
                    $rect.Top -ge ($best.Top - 36) -and $rect.Top -le ($best.Bottom + 110) -and
                    $rect.Left -ge ($best.Left - 35) -and $rect.Right -le ($best.Right + 85)) {
                    $reply.busy = $true
                    break
                }
            }
        }
    } catch {}
    [Console]::WriteLine(($reply | ConvertTo-Json -Compress))
}

