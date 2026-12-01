import { describe, expect, it } from 'vitest';
import { formatChatTime } from '../../src/utils/chatTime';

describe('Vietnam chat timestamps', () => {
	it.each([
		'2026-11-30T20:45:32',
		'2026-11-30 20:45:32',
		'2026-11-30T20:45:32.123456',
		'2026-11-30T20:45:32Z',
		'2026-11-30T20:45:32+00:00',
		'2026-12-01T03:45:32+07:00',
		'2026-11-30T15:45:32-05:00',
	])('shows the same instant for %s without double conversion', value => {
		expect(formatChatTime(value)).toContain('03:45');
		expect(formatChatTime(value)).toContain('01/12/2026');
	});

	it('uses 24-hour Vietnam time across a year boundary', () => {
		expect(formatChatTime('2026-12-31T17:00:00')).toContain('00:00');
		expect(formatChatTime('2026-12-31T17:00:00')).toContain('01/01/2027');
	});

	it.each([undefined, null, '', 'not-a-date', '2026-99-99T20:45:32'])('does not render an invalid date for %s', value => {
		expect(formatChatTime(value)).toBe('-');
	});
});
