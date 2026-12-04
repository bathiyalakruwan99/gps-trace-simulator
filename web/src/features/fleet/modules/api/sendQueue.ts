export interface SendQueueOptions {
  maxConcurrent?: number
  baseBackoffMs?: number
  maxRetries?: number
}

interface RetryableError extends Error {
  status?: number
}

export class SendQueue {
  private maxConcurrent: number
  private baseBackoffMs: number
  private maxRetries: number
  private inFlight = 0
  private pending: Array<() => void> = []
  private dispatchedCount = 0
  private failedCount = 0

  constructor(options: SendQueueOptions = {}) {
    this.maxConcurrent = options.maxConcurrent ?? 6
    this.baseBackoffMs = options.baseBackoffMs ?? 500
    this.maxRetries = options.maxRetries ?? 2
  }

  setMaxConcurrent(value: number) {
    this.maxConcurrent = Math.max(1, value)
    this.drain()
  }

  getStats() {
    return { inFlight: this.inFlight, queued: this.pending.length, dispatched: this.dispatchedCount, failed: this.failedCount }
  }

  async run<T>(task: () => Promise<T>): Promise<T> {
    await this.acquireSlot()
    try {
      return await this.runWithRetry(task)
    } finally {
      this.inFlight -= 1
      this.drain()
    }
  }

  private acquireSlot(): Promise<void> {
    if (this.inFlight < this.maxConcurrent) {
      this.inFlight += 1
      return Promise.resolve()
    }
    return new Promise((resolve) => {
      this.pending.push(() => {
        this.inFlight += 1
        resolve()
      })
    })
  }

  private drain() {
    while (this.inFlight < this.maxConcurrent && this.pending.length > 0) {
      const next = this.pending.shift()
      next?.()
    }
  }

  private async runWithRetry<T>(task: () => Promise<T>, attempt = 0): Promise<T> {
    try {
      const result = await task()
      this.dispatchedCount += 1
      return result
    } catch (error) {
      const status = (error as RetryableError).status
      const retryable = status === 429 || (typeof status === 'number' && status >= 500)
      if (retryable && attempt < this.maxRetries) {
        const delay = this.baseBackoffMs * 2 ** attempt
        await new Promise((resolve) => setTimeout(resolve, delay))
        return this.runWithRetry(task, attempt + 1)
      }
      this.failedCount += 1
      throw error
    }
  }
}
