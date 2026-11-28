// AI providers the teacher can choose in the dashboard. Model lists are suggestions only;
// teachers may type any model ID their account can use.
export const PROVIDER_INFO = [
  {
    id: 'gemini',
    label: 'Google Gemini',
    short: 'Gemini',
    defaultModel: 'gemini-2.5-flash',
    models: ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.5-pro', 'gemini-3-flash-preview'],
    keyPlaceholder: 'AIza로 시작하는 Gemini API 키',
    keyUrl: 'https://aistudio.google.com/app/apikey',
    keyHelp: 'Google AI Studio → Get API key',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    short: 'OpenAI',
    defaultModel: 'gpt-5.4-mini',
    models: ['gpt-5.4-mini', 'gpt-5.4-nano', 'gpt-5.4', 'gpt-4.1-mini'],
    keyPlaceholder: 'sk-로 시작하는 OpenAI API 키',
    keyUrl: 'https://platform.openai.com/api-keys',
    keyHelp: 'OpenAI Platform → API keys',
  },
  {
    id: 'anthropic',
    label: 'Anthropic Claude',
    short: 'Claude',
    defaultModel: 'claude-haiku-5-5',
    models: ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5'],
    keyPlaceholder: 'sk-ant-로 시작하는 Claude API 키',
    keyUrl: 'https://console.anthropic.com/settings/keys',
    keyHelp: 'Claude Console → API keys',
  },
];
export const providerInfo = id => PROVIDER_INFO.find(item => item.id === id) || PROVIDER_INFO[0];
