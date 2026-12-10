// Testes do endpoint de integração POST /api/integrations/mimo/despesa:
// - falha sem API key e com chave errada;
// - casamento exato por código cria Lancamento 'pendente' + foto confirmada;
// - ambiguidade → 409 pendente_gestor com candidatas (sem Lancamento);
// - nenhuma obra → 422 aguardando_obra (sem Lancamento);
// - idempotência: mesma foto duas vezes não duplica;
// - nunca vincula obra de outra empresa (empresaId do payload é ignorado).
// Roda com `npm test` (não entra no test:ci — ver comentário no CI).
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { connectTestDb, disconnectTestDb, clearCollections, withBypassTenant } from '../helpers/mongo.js';
import integrationsRouter from '../../routes/integrations.js';
import Empresa from '../../models/Empresa.js';
import Obra from '../../models/Obra.js';
import Lancamento from '../../models/Lancamento.js';
import LancamentoFoto from '../../models/LancamentoFoto.js';

const CHAVE_TESTE = 'chave-teste-mimo-123';

let app;
let server;
let baseUrl;
let empresaId;
let obraEscolaId;
let obraEscolaEstadualId;

function fotoBase64(rotulo) {
  return Buffer.from(`foto-falsa-despesa-${rotulo}`).toString('base64');
}

before(async () => {
  await connectTestDb();
  app = express();
  app.use(express.json({ limit: '5mb' }));
  app.use('/api/integrations', integrationsRouter);
  app.use((err, req, res, next) => res.status(err.status || 500).json({ error: err.message }));
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await disconnectTestDb();
  delete process.env.MIMO_API_KEY;
  delete process.env.MIMO_EMPRESA_ID;
});

beforeEach(async () => {
  await clearCollections();
  const empresa = await Empresa.create({ nome: 'Construtora Teste', slug: 'construtora-teste' });
  empresaId = empresa._id;
  process.env.MIMO_API_KEY = CHAVE_TESTE;
  process.env.MIMO_EMPRESA_ID = String(empresaId);
  await withBypassTenant(empresaId, null, async () => {
    const escola = await Obra.create({
      codigo: 'OBR-001',
      nome: 'Reforma Escola Municipal',
      status: 'em_andamento',
      empresa: empresaId
    });
    obraEscolaId = escola._id;
    const estadual = await Obra.create({
      codigo: 'OBR-002',
      nome: 'Reforma Escola Estadual',
      status: 'em_andamento',
      empresa: empresaId
    });
    obraEscolaEstadualId = estadual._id;
  });
  // Empresa B, para provar isolamento de tenant (não deve ser alcançável).
  const empresaB = await Empresa.create({ nome: 'Outra Construtora', slug: 'outra-construtora' });
  await withBypassTenant(empresaB._id, null, async () => {
    await Obra.create({
      codigo: 'OBR-999',
      nome: 'Obra Outra Empresa',
      status: 'em_andamento',
      empresa: empresaB._id
    });
  });
});

async function postDespesa(corpo, apiKey = CHAVE_TESTE) {
  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) headers['X-Api-Key'] = apiKey;
  const res = await fetch(`${baseUrl}/api/integrations/mimo/despesa`, {
    method: 'POST',
    headers,
    body: JSON.stringify(corpo)
  });
  return { status: res.status, corpo: await res.json() };
}

describe('POST /api/integrations/mimo/despesa', () => {
  it('falha sem API key', async () => {
    const { status } = await postDespesa(
      { tipoDocumento: 'abastecimento', valor: 100, fotoBase64: fotoBase64('sem-chave') },
      null
    );
    assert.equal(status, 401);
  });

  it('falha com chave errada', async () => {
    const { status } = await postDespesa(
      { tipoDocumento: 'abastecimento', valor: 100, fotoBase64: fotoBase64('chave-errada') },
      'chave-totalmente-errada'
    );
    assert.equal(status, 401);
  });

  it('casa por código exato e cria Lancamento pendente + foto confirmada', async () => {
    const { status, corpo } = await postDespesa({
      tipoDocumento: 'abastecimento',
      valor: 280.5,
      data: '2026-12-10',
      fornecedorNome: 'Auto Posto Teste',
      fornecedorDocumento: '12.345.678/0001-90',
      obraCodigo: 'OBR-001',
      fotoBase64: fotoBase64('codigo-exato'),
      confidence: 0.9,
      placa: 'ABC1D23',
      litros: 42
    });
    assert.equal(status, 201, JSON.stringify(corpo));
    assert.equal(corpo.status, 'confirmado');
    assert.equal(corpo.metodoCasamento, 'codigo');
    assert.equal(corpo.idempotente, false);
    assert.equal(String(corpo.obra._id), String(obraEscolaId));
    assert.ok(corpo.lancamentoId);
    assert.ok(corpo.lancamentoFotoId);

    const lancamento = await withBypassTenant(empresaId, null, () =>
      Lancamento.findById(corpo.lancamentoId)
    );
    assert.equal(lancamento.status, 'pendente');
    assert.equal(lancamento.tipo, 'pagar');
    assert.equal(lancamento.placa, 'ABC1D23');
    assert.equal(lancamento.litros, 42);
    assert.equal(String(lancamento.obra), String(obraEscolaId));

    const foto = await withBypassTenant(empresaId, null, () =>
      LancamentoFoto.findById(corpo.lancamentoFotoId)
    );
    assert.equal(foto.status, 'confirmado');
    assert.equal(foto.origem, 'mimo');
    assert.equal(String(foto.obraConfirmada), String(obraEscolaId));
  });

  it('ambiguidade → 409 pendente_gestor com candidatas e sem Lancamento', async () => {
    const { status, corpo } = await postDespesa({
      tipoDocumento: 'servico',
      valor: 500,
      data: '2026-12-10',
      fornecedorNome: 'Prestador Teste',
      obraTexto: 'Reforma Escola',
      fotoBase64: fotoBase64('ambiguo')
    });
    assert.equal(status, 409, JSON.stringify(corpo));
    assert.equal(corpo.status, 'pendente_gestor');
    assert.equal(corpo.lancamentoId, null);
    assert.equal(corpo.candidatas.length, 2);
    assert.ok(corpo.candidatas.some((c) => String(c.obra) === String(obraEscolaId)));
    assert.ok(corpo.candidatas.some((c) => String(c.obra) === String(obraEscolaEstadualId)));

    const total = await withBypassTenant(empresaId, null, () => Lancamento.countDocuments());
    assert.equal(total, 0, 'nenhum Lancamento pode ser criado quando a obra é ambígua');
  });

  it('nenhuma obra → 422 aguardando_obra e sem Lancamento', async () => {
    const { status, corpo } = await postDespesa({
      tipoDocumento: 'alimentacao',
      valor: 89.9,
      data: '2026-12-10',
      fornecedorNome: 'Restaurante Teste',
      obraTexto: 'Obra Inexistente Xyz',
      fotoBase64: fotoBase64('sem-obra')
    });
    assert.equal(status, 422, JSON.stringify(corpo));
    assert.equal(corpo.status, 'aguardando_obra');
    assert.equal(corpo.lancamentoId, null);
    assert.deepEqual(corpo.candidatas, []);

    const total = await withBypassTenant(empresaId, null, () => Lancamento.countDocuments());
    assert.equal(total, 0);
  });

  it('idempotência: mesma foto duas vezes não duplica', async () => {
    const corpoBase = {
      tipoDocumento: 'abastecimento',
      valor: 280.5,
      data: '2026-12-10',
      fornecedorNome: 'Auto Posto Teste',
      obraCodigo: 'OBR-001',
      fotoBase64: fotoBase64('idempotente')
    };
    const primeira = await postDespesa(corpoBase);
    assert.equal(primeira.status, 201, JSON.stringify(primeira.corpo));
    const segunda = await postDespesa(corpoBase);
    assert.equal(segunda.status, 200, JSON.stringify(segunda.corpo));
    assert.equal(segunda.corpo.idempotente, true);
    assert.equal(String(segunda.corpo.lancamentoFotoId), String(primeira.corpo.lancamentoFotoId));
    assert.equal(String(segunda.corpo.lancamentoId), String(primeira.corpo.lancamentoId));

    const totalLancamentos = await withBypassTenant(empresaId, null, () => Lancamento.countDocuments());
    const totalFotos = await withBypassTenant(empresaId, null, () => LancamentoFoto.countDocuments());
    assert.equal(totalLancamentos, 1);
    assert.equal(totalFotos, 1);
  });

  it('não vincula obra de outra empresa mesmo com o código dela', async () => {
    const { status, corpo } = await postDespesa({
      tipoDocumento: 'boleto',
      valor: 1000,
      dataVencimento: '2026-12-20',
      fornecedorNome: 'Fornecedor Teste',
      obraCodigo: 'OBR-999',
      empresaId: 'qualquer-coisa-no-payload-e-ignorada',
      fotoBase64: fotoBase64('outra-empresa')
    });
    assert.equal(status, 422, JSON.stringify(corpo));
    assert.equal(corpo.status, 'aguardando_obra');
    assert.equal(corpo.lancamentoId, null);
  });
});
