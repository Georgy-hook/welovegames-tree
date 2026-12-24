# Run via npm run qa:windows [-- desktop|phone|crowd|browser|arcade]. Keep this process
# separate from the user's terminal. A job limit cannot be detached later.
param(
  [ValidateSet('driver','desktop','phone','crowd','browser','arcade')][string]$Task='driver'
)
$ErrorActionPreference='Stop'
$arguments=[Environment]::GetCommandLineArgs()
if ($arguments.Length -lt 5 -or $arguments.Length -gt 6 -or
    $arguments[1] -ne '-NoProfile' -or $arguments[2] -ne '-NonInteractive' -or
    $arguments[3] -ne '-File' -or
    (Resolve-Path -LiteralPath $arguments[4]).Path -ne $PSCommandPath) {
  throw 'Use npm run qa:windows in a separate Windows PowerShell process.'
}

# Assign only this non-interactive worker and the processes it launches.
# JOBOBJECT_CPU_RATE_CONTROL_INFORMATION = 15. Enable (1) + hard cap (4).
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.ComponentModel;
using System.Diagnostics;
public static class WinterQA {
  [StructLayout(LayoutKind.Sequential)] struct Budget { public uint Flags, Value; }
  // Use native-sized fields so that child cleanup works on 32- and 64-bit hosts.
  [StructLayout(LayoutKind.Sequential)]
  struct Limits {
    public long ProcessTime, JobTime;
    public uint Flags;
    public UIntPtr MinWorkingSet, MaxWorkingSet;
    public uint ActiveProcesses;
    public UIntPtr Affinity;
    public uint PriorityClass, SchedulingClass;
    public ulong Reads, Writes, Others, BytesRead, BytesWritten, OtherBytes;
    public UIntPtr ProcessMemory, JobMemory, PeakProcessMemory, PeakJobMemory;
  }
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
  static extern IntPtr CreateJobObject(IntPtr a, string name);
  [DllImport("kernel32.dll", SetLastError=true)]
  static extern bool SetInformationJobObject(IntPtr handle, int kind, ref Budget value, uint size);
  [DllImport("kernel32.dll", SetLastError=true)]
  static extern bool SetInformationJobObject(IntPtr handle, int kind, ref Limits value, uint size);
  [DllImport("kernel32.dll", SetLastError=true)]
  static extern bool QueryInformationJobObject(IntPtr handle, int kind, out Budget value, uint size, IntPtr resultLength);
  [DllImport("kernel32.dll", SetLastError=true)]
  static extern bool AssignProcessToJobObject(IntPtr handle, IntPtr process);
  [DllImport("kernel32.dll", SetLastError=true)]
  static extern bool IsProcessInJob(IntPtr process, IntPtr handle, out bool inJob);
  static IntPtr group;
  public static void Limit(uint percent) {
    var p=Process.GetCurrentProcess();
    p.PriorityClass=ProcessPriorityClass.BelowNormal;
    group=CreateJobObject(IntPtr.Zero,null);
    // Windows calculates a nested hard cap as a fraction of its parent's
    // budget. Under another 15% worker use its allowance only once. Neither
    // its quota nor the other processes in its job are changed.
    Budget parent;
    uint target = percent*100;
    if (QueryInformationJobObject(IntPtr.Zero,15,out parent,8,IntPtr.Zero)
        && (parent.Flags & 5)==5 && parent.Value>0 && parent.Value<10000) {
      Console.WriteLine("Enclosing CPU limit: {0}%",parent.Value / 100.0);
      target = Math.Min(10000u,target*10000u / parent.Value);
    }
    var budget=new Budget{Flags=5,Value=target};
    // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE. If this worker is interrupted
    // the dedicated browser and local test server must not outlive it.
    var limits=new Limits{Flags=0x2000};
    if (group==IntPtr.Zero ||
        !SetInformationJobObject(group,9,ref limits,(uint)Marshal.SizeOf(typeof(Limits))) ||
        !SetInformationJobObject(group,15,ref budget,8)
        || !AssignProcessToJobObject(group,p.Handle)) throw new Win32Exception();
    Budget read;
    if(!QueryInformationJobObject(group,15,out read,8,IntPtr.Zero) || read.Value!=target || read.Flags!=5)throw new Win32Exception();
  }
  public static bool Ours(int id) {
    bool found;
    try{return IsProcessInJob(Process.GetProcessById(id).Handle,group,out found) && found;}
    catch{return false;}
  }
}
"@
[WinterQA]::Limit(15)
if (-not [WinterQA]::Ours($PID)) { throw 'Worker CPU limit unavailable.' }
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
$env:BROWSER='chromium'
$env:WLG_GPU_LOG='1'
$env:WLG_RENDERER='hardware'
$env:RAYON_NUM_THREADS='2'
$env:UV_THREADPOOL_SIZE='2'
$env:VIPS_CONCURRENCY='1'
$env:OMP_NUM_THREADS='1'
$env:OPENBLAS_NUM_THREADS='1'
Write-Output 'GPU checks / 15% aggregate CPU budget / below normal priority'
if ($Task -eq 'driver') {
  node scripts/gpu-check.mjs
} elseif ($Task -eq 'browser') {
  npm.cmd run test:browser
} elseif ($Task -eq 'arcade') {
  npm.cmd run test:arcade
  if ($LASTEXITCODE) { exit $LASTEXITCODE }
  node scripts/arcade.mjs --slow
} else {
  npm.cmd run build
  if ($LASTEXITCODE) { exit $LASTEXITCODE }
  if ($Task -eq 'desktop') {
    node scripts/bench-mobile.mjs --desktop --gpu-counters --scenes=keeper-tea,georgy-toast
  } elseif ($Task -eq 'phone') {
    node scripts/bench-mobile.mjs --cpu=6 --kbps=720 --latency=210 --width=360 --height=800 --dpr=2
  } else {
    node scripts/load.mjs --world 300 --watch --chrome --busy-phone
  }
}
exit $LASTEXITCODE
