import { zhCN } from './zh-CN.ts';

export function isSimplifiedChinese(language: string): boolean {
	const normalized = language.toLowerCase().replace(/_/g, '-');
	return normalized === 'zh' || normalized === 'zh-cn' || normalized === 'zh-sg'
		|| normalized === 'zh-hans' || normalized.startsWith('zh-hans-');
}

/** Translate display text only; never pass identifiers, paths or persisted state. */
export function translate(language: string, message: string | TemplateStringsArray, ...values: unknown[]): string {
	if (typeof message === 'string') {
		return isSimplifiedChinese(language) && Object.prototype.hasOwnProperty.call(zhCN, message)
			? zhCN[message]! : message;
	}
	const key = message.reduce((result, part, index) => result + (index === 0 ? '' : '{' + (index - 1) + '}') + part, '');
	if (!isSimplifiedChinese(language) || !Object.prototype.hasOwnProperty.call(zhCN, key)) {
		return message.reduce((result, part, index) => result + (index === 0 ? '' : String(values[index - 1])) + part, '');
	}
	return zhCN[key]!.replace(/\{(\d+)\}/g, (placeholder, index: string) =>
		Number(index) < values.length ? String(values[Number(index)]) : placeholder);
}
