// The main process opens each page with ?platform=<process.platform>. The native window
// controls share the app's title bar (macOS traffic lights on the left, the Windows caption
// buttons on the right), and the stylesheets leave room for them by platform.
const platform = new URLSearchParams(location.search).get('platform') ?? ''
document.documentElement.dataset.platform = platform

/** Windows has stricter file-name rules (see shared/fileName.ts). */
export const isWindows = platform === 'win32'
