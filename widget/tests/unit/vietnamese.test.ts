import { beforeAll, afterEach, describe, expect, it, vi } from 'vitest';
import { vietnameseWidgetText } from '../../src/locales/vi';

interface WidgetProbe {
	getText(key: string): string;
	getRequestLocale(): string;
	loadPublicConfig(): Promise<void>;
	destroy(): void;
	config: { title: string; welcomeMessage: string };
}
let Widget: new(config: { agentId: string; language?: string }) => WidgetProbe;
const instances: WidgetProbe[] = [];
beforeAll(async () => {
	await import('../../src/BasjooWidget');
	Widget = (window as unknown as { Basjoo: { Widget: typeof Widget } }).Basjoo.Widget;
});
afterEach(() => { for (const instance of instances.splice(0)) instance.destroy(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('Vietnamese widget, actual runtime class', () => {
	it('localizes every visitor control with preserved accents', () => {
		const widget = new Widget({ agentId: 'synthetic-vi', language: 'vi-VN' });
		instances.push(widget);
		for (const key of Object.keys(vietnameseWidgetText).filter(k => !['title', 'welcome'].includes(k))) {
			const text = widget.getText(key);
			expect(text).not.toContain('{{');
			expect(text).not.toMatch(/\uFFFD|[\p{L}]\?[\p{L}]|\p{Script=Han}/u);
		}
		expect(widget.getText('inputPlaceholder')).toBe('Nhập câu hỏi...');
		expect(widget.config.title).toBe('Trợ lý AI');
	});

	it('keeps English when explicitly selected on a Vietnamese page', () => {
		document.documentElement.lang = 'vi-VN';
		const widget = new Widget({ agentId: 'synthetic-en', language: 'en-US' });
		instances.push(widget);
		expect(widget.getText('inputPlaceholder')).toBe('Type your question...');
	});

	it('follows the host page language in automatic mode', () => {
		document.documentElement.lang = 'vi';
		const widget = new Widget({ agentId: 'synthetic-auto' });
		instances.push(widget);
		expect(widget.getRequestLocale()).toBe('vi');
		expect(widget.getText('closeWindow')).toBe('Đóng');
	});

	it.each(['vi-VN', 'en-US'])('localizes the actual backend factory welcome for %s', async language => {
		vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
			widget_title: 'AI 客服', welcome_message: '您好！我是Basjoo助手，有什么可以帮您的吗？',
		}), { status: 200, headers: { 'Content-Type': 'application/json' } })));
		const widget = new Widget({ agentId: 'synthetic-factory', language });
		instances.push(widget);
		await widget.loadPublicConfig();
		expect(widget.config.welcomeMessage).toBe(language === 'vi-VN'
			? 'Chào bạn, mình có thể hỗ trợ gì cho bạn?' : 'Hello! How can I help you?');
		expect(widget.config.title).toBe(language === 'vi-VN' ? 'Trợ lý AI' : 'AI Assistant');
	});

	it('does not overwrite operator-authored welcome content', async () => {
		const welcome = 'Nội dung riêng của cửa hàng, giữ nguyên dấu và liên kết.';
		vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ welcome_message: welcome }), { status: 200 })));
		const widget = new Widget({ agentId: 'synthetic-custom', language: 'en-US' });
		instances.push(widget);
		await widget.loadPublicConfig();
		expect(widget.config.welcomeMessage).toBe(welcome);
	});
});
