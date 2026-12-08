/** Badge kind for an AI response: the gateway reports model "fallback" when no provider answered. */
export function aiSourceKind(modelName) {
  return !modelName || modelName === 'fallback' ? 'unavailable' : 'ai'
}
