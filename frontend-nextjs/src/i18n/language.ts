export type ConsoleLanguage = 'vi-VN' | 'en-US';
export const consoleLanguages = [
	{ code: 'vi-VN', short: 'VI', label: 'Tiếng Việt' },
	{ code: 'en-US', short: 'EN', label: 'English' },
] as const;

export function getConsoleLanguage(): ConsoleLanguage {
	try {
		return localStorage.getItem('basjoo_locale') === 'en-US' ? 'en-US' : 'vi-VN';
	} catch {
		return 'vi-VN';
	}
}
