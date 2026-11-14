const forbidden = /SESSDATA|bili_jct|\btoken\b/i

export function canLog(line: string): boolean {
  return !forbidden.test(line)
}

export function logInfo(line: string): void {
  if (!canLog(line)) return
  console.log(line)
}
