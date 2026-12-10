import MockAssistente from './MockAssistente.js';

/**
 * Modo mock/demo: só existe atrás da flag explícita ALLOW_MOCK_LLM=true,
 * desligada por padrão. Sem LLM configurado e sem a flag, o assistente
 * padrão é um guarda que FALHA explicitamente (erro llm_unavailable) em
 * vez de responder com dados fictícios de demonstração. A extração real
 * é coberta pela Mimo externamente, via POST /api/integrations/mimo/despesa.
 */
export function mockLlmPermitido() {
  return process.env.ALLOW_MOCK_LLM === 'true';
}

function criarAssistenteIndisponivel() {
  const erro = () => {
    const err = new Error(
      'Nenhum provedor de LLM configurado. Configure OPENAI_API_KEY ou GEMINI_API_KEY, ' +
      'ou ative ALLOW_MOCK_LLM=true apenas em desenvolvimento/teste.'
    );
    err.code = 'llm_unavailable';
    err.status = 503;
    return err;
  };
  return {
    isDemo: false,
    indisponivel: true,
    async conversar() { throw erro(); }
  };
}

let assistente = mockLlmPermitido() ? new MockAssistente() : criarAssistenteIndisponivel();
let cacheOpenAI = null;
let cacheGemini = null;
let cacheOpenAIKey = null;
let cacheGeminiKey = null;

async function criarAssistente() {
  if (process.env.OPENAI_API_KEY) {
    const { default: OpenAIAssistente } = await import('./OpenAIAssistente.js');
    assistente = new OpenAIAssistente();
    console.log('[Assistente] Provável: OpenAI (gpt-4o-mini)');
  } else if (process.env.GEMINI_API_KEY) {
    const { default: GeminiAssistente } = await import('./GeminiAssistente.js');
    assistente = new GeminiAssistente();
    console.log('[Assistente] Provável: Gemini (gemini-1.5-flash)');
  } else if (mockLlmPermitido()) {
    assistente = new MockAssistente();
    console.log('[Assistente] Modo: Mock (🔬 MODO DEMONSTRAÇÃO)');
  } else {
    assistente = criarAssistenteIndisponivel();
    console.log('[Assistente] Sem LLM configurado — assistente indisponível (llm_unavailable). Configure OPENAI_API_KEY ou GEMINI_API_KEY.');
  }
  return assistente;
}

async function criarAssistenteComChave(provider, apiKey) {
  if (!apiKey || typeof apiKey !== 'string' || apiKey.trim().length < 10) {
    return assistente;
  }

  if (provider === 'openai') {
    if (cacheOpenAI && cacheOpenAIKey === apiKey) return cacheOpenAI;
    const { default: OpenAIAssistente } = await import('./OpenAIAssistente.js');
    cacheOpenAI = new OpenAIAssistente(apiKey);
    cacheOpenAIKey = apiKey;
    return cacheOpenAI;
  }

  if (provider === 'gemini') {
    if (cacheGemini && cacheGeminiKey === apiKey) return cacheGemini;
    const { default: GeminiAssistente } = await import('./GeminiAssistente.js');
    cacheGemini = new GeminiAssistente(apiKey);
    cacheGeminiKey = apiKey;
    return cacheGemini;
  }

  return assistente;
}

export { assistente, criarAssistente, criarAssistenteComChave };
export default assistente;
