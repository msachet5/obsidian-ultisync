import { getLanguage } from 'obsidian';
import { translate } from './translate';

/** Follow the Obsidian interface language, with English as the fallback. */
export function t(message: string | TemplateStringsArray, ...values: unknown[]): string {
	return translate(getLanguage(), message, ...values);
}
