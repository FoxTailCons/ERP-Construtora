// Middleware de autenticação por API key para integrações externas
// (ex.: Mimo postando despesas extraídas de foto).
// Comparação em tempo constante (timingSafeEqual sobre digests SHA-256)
// para não vazar a chave por timing.
// Chave por empresa, via env (o modelo Empresa NÃO tem campo para hash de
// chave — guardar hash no banco é o próximo passo, ver README):
//   MIMO_API_KEY + MIMO_EMPRESA_ID            (uma empresa)
//   MIMO_API_KEYS=empresaId:segredo,...       (várias empresas)
// O segredo NUNCA é logado nem devolvido na resposta.
import crypto from 'node:crypto';

function digest(valor) {
  return crypto.createHash('sha256').update(String(valor)).digest();
}

function comparacaoSegura(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const da = digest(a);
  const db = digest(b);
  if (da.length !== db.length) return false;
  return crypto.timingSafeEqual(da, db);
}

/**
 * Resolve a empresa dona da API key, lendo o env a cada chamada
 * (nunca em cache de módulo — permite trocar a chave sem restart e
 * facilita testes que trocam process.env).
 * @returns {string|null} empresaId ou null quando a chave não confere.
 */
export function resolverEmpresaPorApiKey(apiKey, env = process.env) {
  if (!apiKey || typeof apiKey !== 'string') return null;

  const lista = env.MIMO_API_KEYS;
  if (lista) {
    for (const par of String(lista).split(',')) {
      const idx = par.indexOf(':');
      if (idx <= 0) continue;
      const empresaId = par.slice(0, idx).trim();
      const segredo = par.slice(idx + 1).trim();
      if (empresaId && segredo && comparacaoSegura(apiKey, segredo)) {
        return empresaId;
      }
    }
    return null;
  }

  const chaveUnica = env.MIMO_API_KEY;
  const empresaUnica = env.MIMO_EMPRESA_ID;
  if (chaveUnica && empresaUnica && comparacaoSegura(apiKey, chaveUnica)) {
    return empresaUnica;
  }
  return null;
}

export function chavesMimoConfiguradas(env = process.env) {
  return Boolean(env.MIMO_API_KEYS || (env.MIMO_API_KEY && env.MIMO_EMPRESA_ID));
}

/**
 * Middleware Express: exige header X-Api-Key válido e anota
 * req.empresaId (tenant) e req.integracao = 'mimo'.
 * NUNCA confia em empresaId vindo do corpo da requisição.
 */
export function apiKeyAuth(req, res, next) {
  const apiKey = req.get('X-Api-Key');
  if (!apiKey) {
    return res.status(401).json({ error: 'X-Api-Key obrigatória' });
  }
  const empresaId = resolverEmpresaPorApiKey(apiKey);
  if (!empresaId) {
    return res.status(401).json({ error: 'X-Api-Key inválida' });
  }
  req.empresaId = empresaId;
  req.integracao = 'mimo';
  return next();
}

export default apiKeyAuth;
