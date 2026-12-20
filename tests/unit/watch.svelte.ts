// Test helper: records every value fn() returns as its reactive dependencies change.
export function watch<T>(fn: () => T): { values: T[]; stop: () => void } {
	const values: T[] = [];
	const stop = $effect.root(() => {
		$effect(() => {
			values.push(fn());
		});
	});
	return { values, stop };
}
