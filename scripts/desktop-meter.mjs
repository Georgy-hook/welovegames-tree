import { cpus } from 'node:os'
import { setTimeout as wait } from 'node:timers/promises'
import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const run = promisify(execFile)
const script = fileURLToPath(new URL('./gpu-engine.ps1', import.meta.url))

// This optional local probe uses the Windows 3D engine counter for the
// dedicated GPU process. Keep wall-clock CPU samples independent of it.
async function engineSample(id, duration) {
  if (!id) return null
  try {
    const until = Math.floor(Date.now() + duration - 350)
    const { stdout } = await run(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-File', script, String(id), String(until)],
      { windowsHide: true, timeout: duration },
    )
    const data = JSON.parse(stdout)
    return data.elapsedMs >= 1000 &&
      data.elapsedMs <= duration &&
      data.engines > 0 &&
      Number.isFinite(data.busy3D) &&
      data.busy3D >= 0 &&
      data.busy3D <= 100
      ? data
      : null
  } catch {
    // Windows counters may be disabled or inaccessible without permission.
    return null
  }
}

// The browser under test has its own profile. CDP process counters cover
// only this instance, including renderer, browser, GPU host and utilities.
// CPU time spent by the GPU process is still CPU time, not GPU utilization.
export async function desktopMeter(browser) {
  const agent = await browser.newBrowserCDPSession()
  const cores = cpus().length
  async function snapshot() {
    const { processInfo } = await agent.send('SystemInfo.getProcessInfo')
    return { at: performance.now(), processes: new Map(processInfo.map((p) => [p.id, p])) }
  }
  return async function measure(phase, duration) {
    const first = await snapshot()
    const measureGPU = process.platform === 'win32' && process.argv.includes('--gpu-counters')
    const gpu = measureGPU && [...first.processes.values()].find((p) => p.type.toLowerCase() === 'gpu')
    const counter = measureGPU && engineSample(gpu?.id, duration)
    await wait(duration)
    const last = await snapshot()
    const elapsed = last.at - first.at
    let seconds = 0,
      persistent = 0
    for (const [id, p] of last.processes) {
      const initial = first.processes.get(id)
      if (!initial || initial.type !== p.type) continue
      seconds += Math.max(0, p.cpuTime - initial.cpuTime)
      persistent++
    }
    const result = {
      phase,
      logicalCPUs: cores,
      elapsedMs: Math.round(elapsed),
      browserCpuSeconds: +seconds.toFixed(3),
      browserCpuPercent: +((100000 * seconds) / (elapsed * cores)).toFixed(2),
      persistentProcesses: persistent,
      changedProcesses: first.processes.size + last.processes.size - 2 * persistent,
    }
    console.log('cpuSample', JSON.stringify(result))
    if (measureGPU) {
      const reading = await counter
      const valid = reading && last.processes.get(gpu.id)?.type === gpu.type
      console.log('gpuSample', JSON.stringify({ phase, ...(valid ? reading : { busy3D: null }) }))
    }
    return result
  }
}
