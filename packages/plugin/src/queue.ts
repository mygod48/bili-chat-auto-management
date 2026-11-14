export class SerialGate {
  private active = 0
  private readonly waiting: Array<(ok: boolean) => void> = []
  readonly limit = 8

  get depth(): number {
    return this.active + this.waiting.length
  }

  enter(): Promise<boolean> {
    if (this.active + this.waiting.length >= this.limit) return Promise.resolve(false)
    if (this.active === 0) {
      this.active = 1
      return Promise.resolve(true)
    }
    return new Promise((resolve) => {
      this.waiting.push(resolve)
    })
  }

  leave(): void {
    const next = this.waiting.shift()
    if (next) next(true)
    else this.active = 0
  }
}
