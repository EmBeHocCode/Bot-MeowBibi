const vietnamChatTime = new Intl.DateTimeFormat('vi-VN', {
	timeZone: 'Asia/Ho_Chi_Minh',
	day: '2-digit',
	month: '2-digit',
	year: 'numeric',
	hour: '2-digit',
	minute: '2-digit',
	hourCycle: 'h23',
});

export function formatChatTime(value: string | null | undefined): string {
	if (!value) return '-';
	// SQLite UTC datetimes arrive without an offset; explicit offsets are already unambiguous.
	const normalized = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(value)
		? value.replace(' ', 'T') + 'Z'
		: value;
	const date = new Date(normalized);
	return Number.isNaN(date.getTime()) ? '-' : vietnamChatTime.format(date);
}
