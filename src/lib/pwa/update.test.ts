import { describe, expect, it, vi } from 'vitest';
import { keepCurrent, MIN_CHECK_MS, type UpdateEnv } from './update.ts';

function setup({ controlled = true, typing = false } = {}) {
	const update = vi.fn(() => Promise.resolve());
	const sw = Object.assign(new EventTarget(), {
		controller: controlled ? ({} as ServiceWorker) : null,
		getRegistration: vi.fn(() =>
			Promise.resolve({ update } as unknown as ServiceWorkerRegistration)
		)
	});
	const visibility: { visibilityState: DocumentVisibilityState } = { visibilityState: 'visible' };
	const doc = Object.assign(new EventTarget(), visibility, {
		activeElement: { matches: () => typing } as unknown as Element
	});
	let time = 0;
	const reload = vi.fn();
	const env: UpdateEnv = { sw, doc, reload, now: () => time };
	const stop = keepCurrent(env);
	const show = (state: DocumentVisibilityState) => {
		doc.visibilityState = state;
		doc.dispatchEvent(new Event('visibilitychange'));
	};
	const takeOver = () => sw.dispatchEvent(new Event('controllerchange'));
	const tick = (ms: number) => (time += ms);
	const flush = () => new Promise((r) => setTimeout(r));
	return { update, sw, doc, reload, stop, show, takeOver, tick, flush };
}

describe('keepCurrent', () => {
	it('looks for a new version at start and when the app comes back, at most once a minute', async () => {
		const t = setup();
		await t.flush();
		expect(t.update).toHaveBeenCalledTimes(1);
		t.show('hidden');
		t.show('visible');
		await t.flush();
		expect(t.update).toHaveBeenCalledTimes(1);
		t.tick(MIN_CHECK_MS);
		t.show('hidden');
		t.show('visible');
		await t.flush();
		expect(t.update).toHaveBeenCalledTimes(2);
	});

	it('reloads once when a new worker takes over', () => {
		const t = setup();
		t.takeOver();
		t.takeOver();
		expect(t.reload).toHaveBeenCalledTimes(1);
	});

	it('does not reload on the first install', () => {
		const t = setup({ controlled: false });
		t.takeOver();
		expect(t.reload).not.toHaveBeenCalled();
	});

	it('waits until the app is in the background while something is being typed', () => {
		const t = setup({ typing: true });
		t.takeOver();
		expect(t.reload).not.toHaveBeenCalled();
		t.show('hidden');
		expect(t.reload).toHaveBeenCalledTimes(1);
	});

	it('stops listening', () => {
		const t = setup();
		t.stop();
		t.takeOver();
		expect(t.reload).not.toHaveBeenCalled();
	});

	it('survives a failed check (offline)', async () => {
		const t = setup();
		t.sw.getRegistration.mockReturnValueOnce(Promise.reject(new Error('offline')));
		t.tick(MIN_CHECK_MS);
		t.show('visible');
		await t.flush();
		expect(t.reload).not.toHaveBeenCalled();
	});
});
