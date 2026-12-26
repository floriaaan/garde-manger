import { test } from '@japa/runner'
import logger from '@adonisjs/core/services/logger'
import { logAiAdapterFailure } from '#infrastructure/settings/log-ai-adapter-failure'

test('the log of an unreadable answer tells its shape, never its content', ({ assert }) => {
  const original = logger.warn
  const lines: unknown[] = []
  logger.warn = ((line: unknown) => lines.push(line)) as typeof logger.warn
  try {
    logAiAdapterFailure('receipt-extraction', 'gemini', new Error('x'), {
      answer: '```json\n{"storeName": "Pharmacie du Centre", "items": [',
    })
    logAiAdapterFailure('receipt-extraction', 'ollama', new Error('x'), {
      url: 'http://user:secret@ollama.lan:11434',
    })
  } finally {
    logger.warn = original
  }
  assert.containsSubset(lines, [
    { answer: { startsLikeJson: true, endsLikeJson: false, validJson: false } },
    { host: 'ollama.lan:11434' },
  ])
  assert.notMatch(JSON.stringify(lines), /Pharmacie|secret/)
})
