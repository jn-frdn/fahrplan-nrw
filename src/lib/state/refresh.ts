/**
 * Run `fn` every `ms` while the tab is visible, and once on becoming visible if the last run
 * is older than `ms`. Does not run `fn` on start (the caller fetches first). Returns a stop function.
 */
export function autoRefresh(fn: () => void, ms: number): () => void {
	let last = Date.now();
	const run = () => {
		last = Date.now();
		fn();
	};
	const timer = setInterval(() => {
		if (document.visibilityState === 'visible') run();
	}, ms);
	const onVisible = () => {
		if (document.visibilityState === 'visible' && Date.now() - last >= ms) run();
	};
	document.addEventListener('visibilitychange', onVisible);
	return () => {
		clearInterval(timer);
		document.removeEventListener('visibilitychange', onVisible);
	};
}
