// AI providers the teacher can choose in the dashboard. Model lists are suggestions only;
// teachers may type any model ID their account can use.
export const PROVIDER_INFO = [
  {
    id: 'gemini',
    label: 'Google Gemini',
    short: 'Gemini',
    defaultModel: 'gemini-3.5-flash-lite',
    models: ['gemini-3.5-flash-lite', 'gemini-3.6-flash', 'gemini-3.1-flash-lite', 'gemini-2.5-flash'],
    speedNote: '대화가 빠른 Flash-Lite를 기본으로 써요.',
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
    speedNote: '주제 대화는 추론 없이 바로 답하도록 설정해요.',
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
    speedNote: 'Haiku가 가장 빨라요.',
    keyPlaceholder: 'sk-ant-로 시작하는 Claude API 키',
    keyUrl: 'https://console.anthropic.com/settings/keys',
    keyHelp: 'Claude Console → API keys',
  },
];
export const providerInfo = id => PROVIDER_INFO.find(item => item.id === id) || PROVIDER_INFO[0];
