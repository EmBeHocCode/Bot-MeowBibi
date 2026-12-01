import { describe, expect, it } from 'vitest';
import { formatAssistantMessageContent } from '../../src/utils/citations';

describe('bilingual reply presentation preserves customer navigation and complete text', () => {
	it.each([
		'Bạn mở [Bảo mật](https://vynxcloud.me/customer/security#account-password) để đổi mật khẩu nhé.',
		'Open [Security](https://vynxcloud.me/customer/security#account-password) to change your password.',
		'Ngân sách bạn đã nói là 200.000 đồng/tháng. Mình chưa có bảng giá đã duyệt để xác nhận gói phù hợp.',
		'Ví dụ mã: `items[1]`, và ghi chú [1] do người viết cung cấp. Không tự xóa nội dung.',
	])('does not truncate or blanket-strip %s', content => {
		expect(formatAssistantMessageContent(content).content).toBe(content);
	});
	it('keeps the complete answer and UTF-8 short label when resolving a legacy source anchor', () => {
		const result = formatAssistantMessageContent('Xem [Hướng dẫn](#source-1). Nếu màn hình khác, bạn cho mình biết đang ở mục nào nhé.',
			[{ type: 'url', title: 'Hướng dẫn Vynx', url: 'https://vynxcloud.me/customer/security' }]);
		expect(result.content).toBe('Xem Hướng dẫn. Nếu màn hình khác, bạn cho mình biết đang ở mục nào nhé.');
		expect(result.references).toEqual([{ title: 'Hướng dẫn Vynx', url: 'https://vynxcloud.me/customer/security' }]);
	});
});
