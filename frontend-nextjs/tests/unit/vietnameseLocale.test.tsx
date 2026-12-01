import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import en from '../../src/locales/en-US/common.json';
import viCommon from '../../src/locales/vi-VN/common.json';
import enAuth from '../../src/locales/en-US/auth.json';
import viAuth from '../../src/locales/vi-VN/auth.json';
import { getConsoleLanguage } from '../../src/i18n/language';
import { ConsoleLanguageSelect } from '../../src/components/ConsoleLanguageSelect';
import i18n from '../../src/i18n/config';

function flatten(value: unknown, prefix = ''): Record<string, string> {
	if (typeof value === 'string') return { [prefix]: value };
	return Object.fromEntries(Object.entries(value as Record<string, unknown>)
		.flatMap(([key, item]) => Object.entries(flatten(item, prefix ? `${prefix}.${key}` : key))));
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); localStorage.clear(); });

describe('Vietnamese and English console', () => {
	it.each([['common', en, viCommon], ['auth', enAuth, viAuth]] as const)('has complete UTF-8 %s copy with matching interpolation variables', (_namespace, english, vietnamese) => {
		const source = flatten(english), translated = flatten(vietnamese);
		expect(Object.keys(translated).sort()).toEqual(Object.keys(source).sort());
		for (const [key, value] of Object.entries(translated)) {
			expect(value, key).not.toBe('');
			expect(value, key).toBe(value.normalize('NFC'));
			expect(value, key).not.toMatch(/\uFFFD|áº|á»|Ä‘|Æ°|[\p{L}]\?[\p{L}]|\p{Script=Han}/u);
			expect((value.match(/{{[^}]+}}/g) || []).sort(), key).toEqual((source[key].match(/{{[^}]+}}/g) || []).sort());
		}
		expect(translated[_namespace === 'common' ? 'navigation.sessions' : 'login.title']).toMatch(/[ạảấệờộ]/u);
	});

	it.each([null, 'zh-CN', 'zh', 'unknown'])('migrates legacy/unset language %s to Vietnamese without clearing authentication', previous => {
		localStorage.setItem('token', 'synthetic-kept-token');
		if (previous) localStorage.setItem('basjoo_locale', previous);
		expect(getConsoleLanguage()).toBe('vi-VN');
		expect(localStorage.getItem('token')).toBe('synthetic-kept-token');
	});

	it('preserves an explicit English choice', () => {
		localStorage.setItem('basjoo_locale', 'en-US');
		expect(getConsoleLanguage()).toBe('en-US');
	});

	it('survives blocked browser storage', () => {
		vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new DOMException('Blocked', 'SecurityError'); });
		expect(getConsoleLanguage()).toBe('vi-VN');
	});

	it('switches the real i18n instance, document language and saved preference both ways', async () => {
		await i18n.changeLanguage('vi-VN');
		const user = userEvent.setup();
		render(<I18nextProvider i18n={i18n}><ConsoleLanguageSelect /></I18nextProvider>);
		await user.selectOptions(screen.getByRole('combobox', { name: 'Ngôn ngữ' }), 'en-US');
		expect(document.documentElement.lang).toBe('en-US');
		expect(localStorage.getItem('basjoo_locale')).toBe('en-US');
		expect(i18n.t('navigation.sessions')).toBe('Sessions');
		await user.selectOptions(screen.getByRole('combobox', { name: 'Language' }), 'vi-VN');
		expect(document.documentElement.lang).toBe('vi-VN');
		expect(localStorage.getItem('basjoo_locale')).toBe('vi-VN');
		expect(i18n.t('navigation.sessions')).toBe('Hội thoại');
	});
});
