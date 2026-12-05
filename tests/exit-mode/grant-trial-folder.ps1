param([string]$BrowserTitle)
if($BrowserTitle -notmatch '^ED4-NATIVE-[a-f0-9-]{36}$'){throw 'Unexpected trial title'}
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$proc = @(Get-Process chrome | Where-Object {$_.MainWindowTitle.StartsWith($BrowserTitle)})
if($proc.Count -ne 1){throw 'Expected one synthetic trial window'}
$el = [Windows.Automation.AutomationElement]::FromHandle($proc[0].MainWindowHandle)
$cond = New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::Button)
# "Save changes" in the Korean Chrome UI. Keep the PS5 source ASCII.
$saveChanges = -join ([char[]](0xBCC0,0xACBD,0xC0AC,0xD56D,0x20,0xC800,0xC7A5))
foreach($e in $el.FindAll([Windows.Automation.TreeScope]::Descendants, $cond)){
  Write-Output ('button64=' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($e.Current.Name)))
  $allow = -join ([char[]](0xD5C8,0xC6A9))
  $once = -join ([char[]](0xc774,0xbc88,0xc5d0,0xb9cc,0x20,0xd5c8,0xc6a9))
  if($e.Current.Name -in @($saveChanges,$allow,$once,'Save changes','Allow','Allow this time','Allow on every visit')){
    $e.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
    Write-Output 'granted'
    break
  }
}
