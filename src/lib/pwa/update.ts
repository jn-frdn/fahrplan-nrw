// Keeps an open or installed app on the newest version. The service worker answers from its
// cache, and phones resume an installed app instead of reloading it, so without this the old
// version can stay on screen for days: the browser only looks for a new worker on a navigation,
// and even then the page that is already running keeps its old code.
//
// Here: look for a new worker at start and whenever the app comes back to the foreground (at most
// once a minute). The new worker takes over at once (skipWaiting + clients.claim); when it does,
// reload, which keeps the screen because it lives in the URL hash. If something is being typed,
// wait until the app goes to the background instead, so no input is lost.

export const MIN_CHECK_MS = 60_000;

export interface UpdateEnv {
	sw: Pick<ServiceWorkerContainer, 'controller' | 'getRegistration'> & EventTarget;
	doc: Pick<Document, 'visibilityState' | 'activeElement'> & EventTarget;
	reload: () => void;
	now: () => number;
}

const EDITABLE = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

function typing(doc: UpdateEnv['doc']): boolean {
	const el = doc.activeElement;
	return !!el && typeof el.matches === 'function' && el.matches(EDITABLE);
}

/** Starts watching; returns a function that stops it. */
export function keepCurrent({ sw, doc, reload, now }: UpdateEnv): () => void {
	// A worker taking over a page that had none is the first install, not an update.
	let controlled = !!sw.controller;
	let pending = false;
	let reloaded = false;
	let lastCheck = -Infinity;

	const doReload = () => {
		if (reloaded) return;
		reloaded = true;
		reload();
	};

	const check = () => {
		if (now() - lastCheck < MIN_CHECK_MS) return;
		lastCheck = now();
		sw.getRegistration()
			.then((reg) => reg?.update())
			.catch(() => {}); // offline or a failed fetch: try again next time
	};

	const onControllerChange = () => {
		if (!controlled) {
			controlled = true;
			return;
		}
		if (doc.visibilityState === 'hidden' || !typing(doc)) doReload();
		else pending = true;
	};

	const onVisibility = () => {
		if (doc.visibilityState === 'hidden') {
			if (pending) doReload();
		} else check();
	};

	sw.addEventListener('controllerchange', onControllerChange);
	doc.addEventListener('visibilitychange', onVisibility);
	check();

	return () => {
		sw.removeEventListener('controllerchange', onControllerChange);
		doc.removeEventListener('visibilitychange', onVisibility);
	};
}
