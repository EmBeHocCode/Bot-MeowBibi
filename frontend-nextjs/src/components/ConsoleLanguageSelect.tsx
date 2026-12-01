import { useTranslation } from 'react-i18next';
import { consoleLanguages } from '../i18n/language';

export function ConsoleLanguageSelect() {
	const { t, i18n } = useTranslation('common');
	return (
		<select
			className="select"
			style={{ width: '100%', minWidth: 0, marginBottom: 'var(--space-2)' }}
			aria-label={t('settings.account.languageSection')}
			value={i18n?.language === 'en-US' ? 'en-US' : 'vi-VN'}
			onChange={event => { void i18n?.changeLanguage(event.target.value); }}
		>
			{consoleLanguages.map(language => <option key={language.code} value={language.code}>{language.label}</option>)}
		</select>
	);
}
