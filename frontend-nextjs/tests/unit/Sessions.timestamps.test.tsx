import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import Sessions from '../../src/views/Sessions';

vi.mock('../../src/context/AuthContext', () => ({
	useAuth: () => ({ token: 'fixture-token', admin: { id: 1 } }),
}));
vi.mock('../../src/hooks/useMediaQuery', () => ({ useIsMobile: () => false }));
vi.mock('../../src/components/AdminLayout', () => ({ default: ({ children }: { children: React.ReactNode }) => <main>{children}</main> }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('../../src/services/api', () => ({ api: {}, substituteMacroVariables: vi.fn() }));

beforeEach(() => {
	Element.prototype.scrollIntoView = vi.fn();
	vi.stubGlobal('WebSocket', class {
		onopen = null;
		onmessage = null;
		onerror = null;
		onclose = null;
		close() {}
	});
	vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
		const body = String(input).includes('/messages')
			? [{ id: 1, role: 'user', content: 'Synthetic timezone fixture', created_at: '2026-11-30T20:45:32' }]
			: { items: [{ id: 'timezone-fixture', session_id: 'timezone-fixture', status: 'active',
				message_count: 1, created_at: '2026-11-30T20:40:00', updated_at: '2026-11-30T20:45:32',
				last_message: 'Synthetic timezone fixture' }], total: 1 };
		return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
	}));
});

describe('Sessions timestamp surface', () => {
	it('renders both list and transcript in Vietnam time for offset-less API timestamps', async () => {
		const user = userEvent.setup();
		render(<MemoryRouter initialEntries={['/agents/fixture/sessions']}>
			<Routes><Route path="/agents/:agentId/sessions" element={<Sessions />} /></Routes>
		</MemoryRouter>);
		const row = await screen.findByTestId('session-row-timezone-fixture');
		expect(within(row).getByText(/03:45.*01\/12\/2026|01\/12\/2026.*03:45/)).toBeInTheDocument();
		await user.click(within(row).getByRole('button'));
		expect(await screen.findAllByText(/03:45.*01\/12\/2026|01\/12\/2026.*03:45/)).toHaveLength(2);
		expect(screen.queryByText(/20:45/)).toBeNull();
	});
});
