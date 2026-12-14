interface Job {
  index: number
  run: () => Promise<void>
  cancelled: boolean
}

/**
 * Renders PDF pages a few at a time, always starting with the pages closest to
 * the one being read, so the visible page is sharp first.
 */
export class RenderScheduler {
  private queue: Job[] = []
  private running = 0
  private focus = 0
  private readonly concurrency: number

  constructor(concurrency = 2) {
    this.concurrency = concurrency
  }

  setFocus(index: number) {
    this.focus = index
  }

  schedule(index: number, run: () => Promise<void>): () => void {
    const job: Job = { index, run, cancelled: false }
    this.queue.push(job)
    queueMicrotask(() => this.pump())
    return () => {
      job.cancelled = true
      this.queue = this.queue.filter((item) => item !== job)
    }
  }

  private pump() {
    while (this.running < this.concurrency && this.queue.length > 0) {
      this.queue.sort((a, b) => Math.abs(a.index - this.focus) - Math.abs(b.index - this.focus))
      const job = this.queue.shift()!
      if (job.cancelled) continue
      this.running += 1
      job
        .run()
        .catch(() => undefined)
        .finally(() => {
          this.running -= 1
          this.pump()
        })
    }
  }
}
