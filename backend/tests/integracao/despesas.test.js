// Testes da correção do POST /api/despesas:
// - cria o Lancamento com descricao (obrigatória no schema);
// - persiste placa/litros (antes descartados em silêncio pelo Mongoose);
// - corrige observacao/fornecedores para observacoes/fornecedor.
// Roda com `npm test` (não entra no test:ci — ver comentário no CI).
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import jwt from 'jsonwebtoken';
import { connectTestDb, disconnectTestDb, clearCollections, withBypassTenant } from '../helpers/mongo.js';
import despesasRouter from '../../routes/despesas.js';
import Empresa from '../../models/Empresa.js';
import User from '../../models/User.js';
import Obra from '../../models/Obra.js';
import Lancamento from '../../models/Lancamento.js';

process.env.JWT_SECRET = process.env.JWT_SECRET || 'segredo-teste-despesas';

let app;
let server;
let baseUrl;
let empresaId;
let token;
let obraId;

before(async () => {
  await connectTestDb();
  app = express();
  app.use(express.json());
  app.use('/api/despesas', despesasRouter);
  app.use((err, req, res, next) => res.status(err.status || 500).json({ error: err.message }));
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await disconnectTestDb();
});

beforeEach(async () => {
  await clearCollections();
  const empresa = await Empresa.create({ nome: 'Construtora Teste', slug: 'construtora-teste' });
  empresaId = empresa._id;
  await withBypassTenant(empresaId, null, async () => {
    const admin = await User.create({
      nome: 'Admin Teste',
      email: 'admin@teste.com',
      senha: 'MimoTeste123',
      role: 'admin',
      empresa: empresaId
    });
    token = jwt.sign({ id: String(admin._id), tokenVersion: 0 }, process.env.JWT_SECRET);
    const obra = await Obra.create({
      codigo: 'OBR-001',
      nome: 'Reforma Escola Municipal',
      status: 'em_andamento',
      empresa: empresaId
    });
    obraId = obra._id;
  });
});

async function postDespesa(corpo) {
  const res = await fetch(`${baseUrl}/api/despesas`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify(corpo)
  });
  return { status: res.status, corpo: await res.json() };
}

describe('POST /api/despesas', () => {
  it('cria despesa com descricao e persiste placa/litros', async () => {
    const { status, corpo } = await postDespesa({
      obraId: String(obraId),
      categoria: 'combustivel',
      valor: 280.5,
      dataVencimento: '2026-12-10',
      observacao: 'abastecimento caminhão',
      fornecedor: 'Auto Posto Teste',
      placa: 'ABC1D23',
      litros: 42
    });
    assert.equal(status, 201, JSON.stringify(corpo));
    assert.ok(corpo._id);

    const lancamento = await withBypassTenant(empresaId, null, () =>
      Lancamento.findById(corpo._id)
    );
    assert.ok(lancamento, 'Lancamento deve existir');
    assert.match(lancamento.descricao, /Combustível/);
    assert.match(lancamento.descricao, /Auto Posto Teste/);
    assert.equal(lancamento.categoria, 'combustivel');
    assert.equal(lancamento.placa, 'ABC1D23');
    assert.equal(lancamento.litros, 42);
    assert.equal(lancamento.fornecedor, 'Auto Posto Teste');
    assert.equal(lancamento.observacoes, 'abastecimento caminhão');
    assert.equal(lancamento.status, 'pendente');
    assert.equal(lancamento.tipo, 'pagar');
  });

  it('usa categoria default e monta descricao com o nome da obra sem fornecedor', async () => {
    const { status, corpo } = await postDespesa({
      obraId: String(obraId),
      valor: 150,
      dataVencimento: '2026-12-10'
    });
    assert.equal(status, 201, JSON.stringify(corpo));
    const lancamento = await withBypassTenant(empresaId, null, () =>
      Lancamento.findById(corpo._id)
    );
    assert.equal(lancamento.categoria, 'combustivel');
    assert.match(lancamento.descricao, /Reforma Escola Municipal/);
    assert.equal(lancamento.placa, undefined);
    assert.equal(lancamento.litros, undefined);
  });

  it('rejeita sem obraId e com valor inválido', async () => {
    const semObra = await postDespesa({ valor: 100 });
    assert.equal(semObra.status, 400);
    const valorInvalido = await postDespesa({ obraId: String(obraId), valor: 0 });
    assert.equal(valorInvalido.status, 400);
  });
});
