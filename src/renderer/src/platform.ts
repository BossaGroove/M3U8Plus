// The main process opens each page with ?platform=<process.platform>. The native window
// controls share the app's title bar (macOS traffic lights on the left, the Windows caption
// buttons on the right), and the stylesheets leave room for them by platform.
document.documentElement.dataset.platform = new URLSearchParams(location.search).get('platform') ?? ''
