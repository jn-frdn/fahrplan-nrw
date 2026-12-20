export type LocateResult =
	{ lat: number; lon: number } | { error: 'denied' | 'unavailable' | 'timeout' };

/** One position fix. Call only from a user tap: this may show the browser's permission prompt. */
export function locate(): Promise<LocateResult> {
	return new Promise((resolve) => {
		if (typeof navigator === 'undefined' || !navigator.geolocation) {
			resolve({ error: 'unavailable' });
			return;
		}
		navigator.geolocation.getCurrentPosition(
			(pos) => resolve({ lat: pos.coords.latitude, lon: pos.coords.longitude }),
			(err) =>
				resolve({ error: err.code === 1 ? 'denied' : err.code === 3 ? 'timeout' : 'unavailable' }),
			{ enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
		);
	});
}

/** True only if the permission is already granted. Never prompts; false when unsupported. */
export async function locationAlreadyGranted(): Promise<boolean> {
	try {
		if (typeof navigator === 'undefined' || !navigator.permissions) return false;
		const status = await navigator.permissions.query({ name: 'geolocation' });
		return status.state === 'granted';
	} catch {
		return false;
	}
}
