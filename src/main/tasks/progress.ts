/**
 * Download speed: bytes received over a sliding window (default 5 s), so the number moves smoothly instead of
 * jumping with every segment.
 */
export class RateMeter {
	/** Running totals; the oldest one kept is the last from before the window (the baseline). */
	private readonly samples: { at: number; total: number }[] = []
	private total = 0
	private readonly started = Date.now()

	constructor(private readonly windowMs = 5000) {}

	add(bytes: number): void {
		this.total += bytes
		const at = Date.now()
		this.samples.push({ at, total: this.total })
		while (this.samples.length > 1 && this.samples[1].at <= at - this.windowMs) this.samples.shift()
	}

	/** Bytes per second over the window (0 when stalled), or undefined during the first 2 s. */
	rate(): number | undefined {
		const now = Date.now()
		const elapsed = now - this.started
		if (elapsed < 2000) return undefined
		const windowStart = now - Math.min(this.windowMs, elapsed)
		let baseline = 0
		for (const sample of this.samples) {
			if (sample.at > windowStart) break
			baseline = sample.total
		}
		return Math.max(0, (this.total - baseline) / ((now - windowStart) / 1000))
	}
}

/** Progress by video time: each segment counts for its duration. */
export class VideoProgress {
	private readonly durations: number[]
	private readonly totalSeconds: number
	private doneSeconds = 0
	private doneBytes = 0

	constructor(durations: number[]) {
		this.durations = durations.map((d) => (Number.isFinite(d) && d > 0 ? d : 0))
		this.totalSeconds = this.durations.reduce((sum, d) => sum + d, 0)
	}

	/** A segment is complete (now or from an earlier run): `bytes` is its size on disk. */
	segmentDone(idx: number, bytes: number): void {
		this.doneSeconds += this.durations[idx] ?? 0
		this.doneBytes += bytes
	}

	/** Whole percent done (100 only when everything is), by duration; by count when durations are missing. */
	percent(done: number, total: number): number {
		if (this.totalSeconds <= 0) return total > 0 ? Math.floor((done * 100) / total) : 0
		return done >= total ? 100 : Math.min(99, Math.floor((this.doneSeconds * 100) / this.totalSeconds))
	}

	/** Seconds left at `rate` bytes/s, estimated from the bytes per second of video so far; undefined if unknown. */
	secondsLeft(rate: number | undefined): number | undefined {
		if (!rate || rate < 1 || this.doneSeconds <= 0 || this.doneBytes <= 0) return undefined
		const remaining = ((this.totalSeconds - this.doneSeconds) * this.doneBytes) / this.doneSeconds
		return Math.max(0, Math.round(remaining / rate))
	}
}
