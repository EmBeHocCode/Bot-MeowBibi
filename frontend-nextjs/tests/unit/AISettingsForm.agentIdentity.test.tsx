// @vitest-environment jsdom
import React from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AISettingsForm from "../../src/components/AISettingsForm";
import { api } from "../../src/services/api";
import type { Agent } from "../../src/services/api";

vi.mock("../../src/components/HelpTooltip", () => ({ default: () => null }));
vi.mock("../../src/services/api", () => ({
	api: { getAgent: vi.fn(), getDefaultAgent: vi.fn(), updateAgent: vi.fn(), testAIApi: vi.fn() },
}));
vi.mock("react-i18next", () => ({
	useTranslation: () => ({ t: (key: string) => key }),
}));

const mockedApi = vi.mocked(api);
const fallback: Agent = {
	id: "agt_default", name: "Default", system_prompt: "Default prompt",
	model: "deepseek-v4-flash", temperature: 0.7, max_tokens: 1024,
	api_key_set: false, api_base: "https://api.deepseek.com/v1", provider_type: "deepseek",
	top_k: 8, similarity_threshold: 0.01, enable_context: false,
	is_active: true, created_at: "2026-01-01T00:00:00Z", persona_type: "general",
};
const gemini: Agent = {
	...fallback, id: "agt_gemini", name: "Gemini Demo", system_prompt: "Gemini prompt",
	model: "gemini-3.5-flash-lite", temperature: 0.3, api_key_set: true,
	api_base: "https://generativelanguage.googleapis.com/v1beta/openai",
	provider_type: "google", enable_context: true, persona_type: "custom",
};

beforeEach(() => {
	vi.clearAllMocks();
	mockedApi.getDefaultAgent.mockResolvedValue(fallback);
	mockedApi.getAgent.mockResolvedValue(gemini);
	mockedApi.updateAgent.mockResolvedValue(gemini);
});

describe("AI settings agent identity", () => {
	it("loads the route agent when its id becomes available without auto-saving defaults", async () => {
		const { rerender } = render(<AISettingsForm compact />);
		await screen.findByDisplayValue(fallback.model);
		rerender(<AISettingsForm agentId={gemini.id} compact />);
		await screen.findByDisplayValue(gemini.model);
		expect(mockedApi.getAgent).toHaveBeenCalledWith(gemini.id);
		expect(screen.getAllByRole("combobox")[1]).toHaveValue("google");
		expect(screen.getByRole("switch")).toBeChecked();
		await act(async () => { await new Promise(resolve => setTimeout(resolve, 900)); });
		expect(mockedApi.updateAgent).not.toHaveBeenCalled();
	});

	it("ignores a default-agent response that arrives after the route agent", async () => {
		let resolveDefault!: (value: Agent) => void;
		mockedApi.getDefaultAgent.mockReturnValue(new Promise(resolve => { resolveDefault = resolve; }));
		const { rerender } = render(<AISettingsForm compact />);
		await waitFor(() => expect(mockedApi.getDefaultAgent).toHaveBeenCalledOnce());
		rerender(<AISettingsForm agentId={gemini.id} compact />);
		await screen.findByDisplayValue(gemini.model);
		await act(async () => { resolveDefault(fallback); });
		expect(screen.getByDisplayValue(gemini.model)).toBeInTheDocument();
		expect(screen.queryByDisplayValue(fallback.model)).not.toBeInTheDocument();
		expect(screen.getAllByRole("combobox")[1]).toHaveValue("google");
	});

	it("ignores a stale load error after the current agent has loaded", async () => {
		let rejectDefault!: (reason: Error) => void;
		mockedApi.getDefaultAgent.mockReturnValue(new Promise((_resolve, reject) => { rejectDefault = reject; }));
		const { rerender } = render(<AISettingsForm compact />);
		await waitFor(() => expect(mockedApi.getDefaultAgent).toHaveBeenCalledOnce());
		rerender(<AISettingsForm agentId={gemini.id} compact />);
		await screen.findByDisplayValue(gemini.model);
		await act(async () => { rejectDefault(new Error("obsolete agent request failed")); });
		expect(screen.queryByText("obsolete agent request failed")).not.toBeInTheDocument();
		expect(screen.getByDisplayValue(gemini.model)).toBeInTheDocument();
	});
});
