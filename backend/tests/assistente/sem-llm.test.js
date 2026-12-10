// Sem LLM configurado, a extração de foto NUNCA pode inventar dados:
// deve falhar explicitamente (erro llm_unavailable). O modo mock/demo
// só existe atrás da flag explícita ALLOW_MOCK_LLM=true.
// Roda com `npm test` (não entra no test:ci — importa models via extratorFoto).
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { getLlmRouter } from '../../services/llm/index.js';
import { analisarImagem } from '../../services/assistente/extratorFoto.js';
import { assistente } from '../../services/assistente/index.js';

let router;
let healthOriginal;

beforeEach(() => {
  delete process.env.OPENAI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  delete process.env.ALLOW_MOCK_LLM;
  // Garante "sem provedor" mesmo que o ambiente tenha um LLM local ativo.
  router = getLlmRouter();
  healthOriginal = router.health;
  router.health = async () => ({ cloud: false, ollama: false });
});

afterEach(() => {
  if (router && healthOriginal) router.health = healthOriginal;
  delete process.env.ALLOW_MOCK_LLM;
});

describe('extração sem LLM', () => {
  it('analisarImagem falha com llm_unavailable em vez de inventar dados', async () => {
    await assert.rejects(
      analisarImagem(Buffer.from('foto-falsa').toString('base64')),
      (err) => err.code === 'llm_unavailable'
    );
  });

  it('assistente padrão falha com llm_unavailable em vez de responder demo', async () => {
    await assert.rejects(
      assistente.conversar('olá'),
      (err) => err.code === 'llm_unavailable'
    );
  });

  it('com ALLOW_MOCK_LLM=true retorna a fixture demo marcada como isDemo', async () => {
    process.env.ALLOW_MOCK_LLM = 'true';
    const resultado = await analisarImagem(Buffer.from('foto-falsa').toString('base64'));
    assert.equal(resultado.isDemo, true);
    // A fixture é fictícia por definição — o teste documenta o valor
    // para ninguém confundir demo com dado real.
    assert.equal(resultado.dados?.valor, 280.5);
    assert.equal(resultado.dados?.nomePosto, 'Auto Posto XYZ (demo)');
  });
});
