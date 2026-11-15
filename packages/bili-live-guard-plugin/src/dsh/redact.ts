const forbidden = /SESSDATA|bili_jct|\btoken\b/i

export function canLog(line: string): boolean {
  return !forbidden.test(line)
}

let logSink: ((line: string) => void) | null = null

export function setLogSink(next: ((line: string) => void) | null): void {
  logSink = next
}

export function logInfo(line: string): void {
  if (!canLog(line)) return
  console.log(line)
  logSink?.(line)
}
