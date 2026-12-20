// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { autoRefresh } from './refresh';

let visibility: 'visible' | 'hidden';
const setVisibility = (v: 'visible' | 'hidden') => {
	visibility = v;
	document.dispatchEvent(new Event('visibilitychange'));
};

beforeEach(() => {
	vi.useFakeTimers();
	visibility = 'visible';
	vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

describe('autoRefresh', () => {
	it('runs on every interval while visible', () => {
		const fn = vi.fn();
		const stop = autoRefresh(fn, 1000);
		vi.advanceTimersByTime(3000);
		expect(fn).toHaveBeenCalledTimes(3);
		stop();
	});
	it('does not run while hidden', () => {
		visibility = 'hidden';
		const fn = vi.fn();
		const stop = autoRefresh(fn, 1000);
		vi.advanceTimersByTime(5000);
		expect(fn).not.toHaveBeenCalled();
		stop();
	});
	it('runs once on becoming visible when overdue, not when recent', () => {
		const fn = vi.fn();
		const stop = autoRefresh(fn, 1000);
		setVisibility('hidden');
		vi.advanceTimersByTime(5000);
		expect(fn).not.toHaveBeenCalled();
		setVisibility('visible');
		expect(fn).toHaveBeenCalledTimes(1);
		setVisibility('hidden');
		setVisibility('visible');
		expect(fn).toHaveBeenCalledTimes(1);
		stop();
	});
	it('stops for good', () => {
		const fn = vi.fn();
		autoRefresh(fn, 1000)();
		vi.advanceTimersByTime(5000);
		setVisibility('hidden');
		setVisibility('visible');
		expect(fn).not.toHaveBeenCalled();
	});
});
