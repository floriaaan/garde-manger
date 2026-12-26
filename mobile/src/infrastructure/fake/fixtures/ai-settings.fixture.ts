import type { AiSettings } from '../../../domain/settings/ai-settings.js'

export const fakeAiSettings: AiSettings = {
  activeProvider: 'gemini',
  source: 'environment',
  availableProviders: ['gemini', 'openai'],
  canChooseProvider: true,
  models: { vision: 'gemini-3.5-flash-lite', text: 'gemini-3.5-flash-lite' },
  access: { plan: 'free', used: 2, limit: 5, resetsAt: null, expiresAt: null },
}
