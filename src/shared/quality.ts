/**
 * Settings → Default Quality: which variant of a master playlist to download.
 * "highest", or a target class: if the stream doesn't offer it, the next better one is used,
 * and if nothing is better, the best there is. Never a worse quality when a better one exists.
 */

export const QUALITIES = ['highest', '2160p', '1080p', '720p', '480p'] as const
export type Quality = (typeof QUALITIES)[number]
export const isQuality = (value: unknown): value is Quality => QUALITIES.includes(value as Quality)

/**
 * The "p" class of a picture: its short side, or for frames wider than 16:9 the 16:9 height of
 * their width, so 1920x800 is 1080p and 1280x544 is 720p. Portrait frames count the same way round.
 */
export function qualityClass(width: number, height: number): number {
	const short = Math.min(width, height)
	const long = Math.max(width, height)
	return Math.max(short, Math.round((long * 9) / 16))
}

interface Resolution {
	width: number
	height: number
}

interface Rated<T> {
	variant: T
	lines: number
	bandwidth: number
}

/**
 * The variant with this resolution (the closest bandwidth among them), or undefined: an edited download keeps
 * the quality it was started with, so its segments still match.
 */
export function matchVariant<T extends { attributes: Record<string, unknown> }>(variants: readonly T[], quality: { width?: number; height?: number; bandwidth?: number }): T | undefined {
	if (!quality.width || !quality.height) return undefined
	const same = variants.filter((variant) => {
		const resolution = (variant.attributes.RESOLUTION ?? variant.attributes.resolution) as Resolution | undefined
		return resolution?.width === quality.width && resolution?.height === quality.height
	})
	const gap = (variant: T): number => Math.abs(Number(variant.attributes.BANDWIDTH ?? variant.attributes.bandwidth ?? 0) - (quality.bandwidth ?? 0))
	return same.reduce<T | undefined>((best, variant) => (best === undefined || gap(variant) < gap(best) ? variant : best), undefined)
}

/** The variant to download for `quality`, or undefined if there are none. */
export function pickVariant<T extends { attributes: Record<string, unknown> }>(variants: readonly T[], quality: Quality): T | undefined {
	const rated: Rated<T>[] = variants.map((variant) => {
		const attributes = variant.attributes
		const resolution = (attributes.RESOLUTION ?? attributes.resolution) as Resolution | undefined
		const bandwidth = Number(attributes.BANDWIDTH ?? attributes['AVERAGE-BANDWIDTH'] ?? attributes.bandwidth ?? 0)
		return { variant, lines: resolution?.width && resolution.height ? qualityClass(resolution.width, resolution.height) : 0, bandwidth: Number.isFinite(bandwidth) ? bandwidth : 0 }
	})
	if (rated.length === 0) return undefined
	// Variants without a resolution (audio only, or unlabelled) only count when none has one.
	const sized = rated.filter((r) => r.lines > 0)
	const best = (list: Rated<T>[]): T => list.reduce((a, b) => (b.lines - a.lines || b.bandwidth - a.bandwidth) > 0 ? b : a).variant
	if (quality === 'highest' || sized.length === 0) return best(sized.length ? sized : rated)
	const target = Number.parseInt(quality, 10)
	const enough = sized.filter((r) => r.lines >= target)
	if (enough.length === 0) return best(sized)
	const lowest = Math.min(...enough.map((r) => r.lines))
	return best(enough.filter((r) => r.lines === lowest))
}
