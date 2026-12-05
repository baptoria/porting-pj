# A separate, short-lived Windows application for the foreground-switch trial.
Add-Type -AssemblyName System.Windows.Forms
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class TrialForeground {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr handle);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr handle, IntPtr pid);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint from, uint to, bool attach);
  public static void ActivateTrial(IntPtr trial){
    uint own = GetCurrentThreadId(), active = GetWindowThreadProcessId(GetForegroundWindow(), IntPtr.Zero);
    bool attached = own != active && AttachThreadInput(own, active, true);
    try { SetForegroundWindow(trial); }
    finally { if(attached) AttachThreadInput(own, active, false); }
  }
}
'@
$form = New-Object Windows.Forms.Form
$form.Text = 'ED4 synthetic app-switch test'
$form.Width = 360
$form.Height = 100
$form.TopMost = $true
$timer = New-Object Windows.Forms.Timer
$timer.Interval = 6500
$timer.Add_Tick({ $form.Close() })
$check = New-Object Windows.Forms.Timer
$check.Interval = 300
$check.Add_Tick({
  $check.Stop()
  [Console]::WriteLine("foreground=" + ([TrialForeground]::GetForegroundWindow() -eq $form.Handle))
  [Console]::Out.Flush()
})
$form.Add_Shown({
  $form.Activate()
  [TrialForeground]::ActivateTrial($form.Handle)
  $check.Start()
  $timer.Start()
})
[void]$form.ShowDialog()
