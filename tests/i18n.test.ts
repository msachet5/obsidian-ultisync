import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { isSimplifiedChinese, translate } from '../src/i18n/translate.ts';
import { zhCN } from '../src/i18n/zh-CN.ts';

describe('localization', () => {
	it('follows Simplified Chinese without treating Traditional Chinese as Simplified', () => {
		for (const language of ['zh', 'zh-CN', 'zh_Hans', 'zh-SG']) assert.equal(isSimplifiedChinese(language), true);
		for (const language of ['en', 'fr', 'zh-TW', 'zh-Hant', 'zh-HK']) assert.equal(isSimplifiedChinese(language), false);
	});
	it('keeps English and unsupported languages unchanged', () => {
		assert.equal(translate('en', 'Sync now'), 'Sync now');
		assert.equal(translate('fr', 'Sync now'), 'Sync now');
		assert.equal(translate('zh', 'Sync now'), '立即同步');
		assert.equal(translate('zh', 'untranslated'), 'untranslated');
		assert.equal(translate('zh', 'constructor'), 'constructor');
	});
	it('preserves dynamic data and untranslated templates', () => {
		const t = (strings: TemplateStringsArray, ...args: unknown[]) => translate('zh-CN', strings, ...args);
		assert.equal(t`Pushing in ${5}s`, '将在 5 秒后上传');
		assert.equal(t`Remote copy: ${'笔记/{0}.md'}`, '远程副本：笔记/{0}.md');
		assert.equal(t`Untranslated: ${'a.md'}`, 'Untranslated: a.md');
		const en = (strings: TemplateStringsArray, ...args: unknown[]) => translate('en', strings, ...args);
		assert.equal(en`Pushing in ${5}s`, 'Pushing in 5s');
	});
	it('localizes sync activity and preserves file names', () => {
		const t = (strings: TemplateStringsArray, ...args: unknown[]) => translate('zh-CN', strings, ...args);
		assert.equal(t`Pushed ${3} change(s) to GitHub`, '已向 GitHub 上传 3 项修改');
		assert.equal(t`Conflict in ${'笔记/{0}.md'}`, '文件冲突：笔记/{0}.md');
		assert.equal(t`Fetching ${10} of ${74} file(s) that never arrived...`, '正在恢复 74 个缺失文件中的 10 个…');
	});
	it('does not lose interpolation placeholders', () => {
		const indices = (text: string) => [...text.matchAll(/\{(\d+)\}/g)].map(match => match[1]).sort();
		for (const [source, target] of Object.entries(zhCN)) assert.deepEqual(indices(target), indices(source), source);
	});
});
