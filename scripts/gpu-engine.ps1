# Called only by the optional Windows desktop benchmark. Select the 3D
# engines belonging to this Chrome GPU process, never the whole adapter.
param([int]$ChromeGpu, [long]$UntilMs)
$ErrorActionPreference='Stop'
if ($ChromeGpu -le 0) { throw 'Expected a Chrome GPU process id' }
$category=[Diagnostics.PerformanceCounterCategory]::new('GPU Engine')
$counters=@($category.GetInstanceNames() |
  Where-Object { $_ -like ('pid_'+$ChromeGpu+'_*_engtype_3D') } |
  ForEach-Object {
    [Diagnostics.PerformanceCounter]::new('GPU Engine','Utilization Percentage',$_,$true)
  })
try {
  if (!$counters.Count) { throw 'No 3D engine for this process' }
  $first=@($counters | ForEach-Object { $_.NextSample() })
  # Initialization time depends on the local performance counter service.
  # End within the measured pose. A missing sample must never look like 0%.
  $remaining=$UntilMs-[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  if ($remaining -lt 1000 -or $remaining -gt 8500) { throw 'Insufficient sample window' }
  $clock=[Diagnostics.Stopwatch]::StartNew()
  Start-Sleep -Milliseconds $remaining
  $last=@($counters | ForEach-Object { $_.NextSample() })
  $clock.Stop()
  $busy=0.0
  for ($i=0; $i -lt $counters.Count; $i++) {
    $usage=[Diagnostics.CounterSample]::Calculate($first[$i],$last[$i])
    # Different engines can execute concurrently.
    $busy=[Math]::Max($busy,[double]$usage)
  }
  [pscustomobject]@{
    elapsedMs=$clock.ElapsedMilliseconds
    engines=$counters.Count
    busy3D=[Math]::Round($busy,2)
  } | ConvertTo-Json -Compress
} finally {
  foreach ($counter in $counters) { $counter.Dispose() }
}
