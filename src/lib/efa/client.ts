export const EFA_BASE = 'https://www.westfalenfahrplan.de/nwl-efa/';

const COMMON_PARAMS: Record<string, string> = {
	outputFormat: 'rapidJSON',
	coordOutputFormat: 'WGS84[dd.ddddd]',
	locationServerActive: '1'
};

export class EfaError extends Error {
	readonly kind: 'network' | 'http' | 'format';

	constructor(kind: 'network' | 'http' | 'format', message: string) {
		super(message);
		this.name = 'EfaError';
		this.kind = kind;
	}
}

/** The full request URL: endpoint, the common params, then the caller's params. */
export function efaUrl(endpoint: string, params: Record<string, string>): string {
	const url = new URL(endpoint, EFA_BASE);
	for (const [key, value] of Object.entries({ ...COMMON_PARAMS, ...params })) {
		url.searchParams.set(key, value);
	}
	return url.toString();
}

/**
 * A CORS-simple GET: no custom headers, no credentials, no referrer.
 * Throws EfaError('network' | 'http' | 'format'); an abort is rethrown as is.
 */
export async function efaGet(
	endpoint: string,
	params: Record<string, string>,
	signal?: AbortSignal
): Promise<unknown> {
	let response: Response;
	try {
		response = await fetch(efaUrl(endpoint, params), {
			mode: 'cors',
			credentials: 'omit',
			referrerPolicy: 'no-referrer',
			signal
		});
	} catch (e) {
		if (signal?.aborted) throw e;
		throw new EfaError('network', `${endpoint}: network error`);
	}
	if (response.status !== 200) throw new EfaError('http', `${endpoint}: HTTP ${response.status}`);
	try {
		return await response.json();
	} catch (e) {
		if (signal?.aborted) throw e;
		throw new EfaError('format', `${endpoint}: not JSON`);
	}
}
