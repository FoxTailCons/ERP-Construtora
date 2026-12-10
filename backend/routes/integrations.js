// Integração externa — POST /api/integrations/mimo/despesa.
// A Mimo (assistente no celular do cliente) extrai os dados da foto do
// documento e posta aqui; o ERP registra a despesa vinculada à obra.
// Mesmo padrão do POST /api/integrations/mimo/boleto da Marcenaria Coli.
//
// Auth: header X-Api-Key (middleware/apiKey.js, comparação em tempo
// constante). A chave resolve o tenant — o endpoint NUNCA confia em
// empresaId/obraId vindos do corpo da requisição.
// Tenant: tudo roda dentro de runWithTenant({ empresaId }) — as queries
// são escopadas por empresa pelo tenantPlugin.
// Obra: casamento por código exato → nome exato normalizado → nome difuso
// entre obras ativas/em andamento (ver services/integracao/casarObra.js).
// 0 ou mais de 1 candidata → NÃO adivinha: registra LancamentoFoto
// pendente (aguardando_obra / pendente_gestor) com as candidatas e
// devolve 422/409 para o gestor resolver no painel.
// Lancamento: sempre 'pendente', nunca pago direto — a baixa paga é via
// conciliação bancária (routes/financeiro.js).
// Storage: a foto é persistida pelo provedor configurado em
// services/storage/index.js (padrão: GridFS no próprio MongoDB) e a
// referência fica em ArquivoDocumento (hash SHA-256, idempotência).
// Idempotência: mesma foto (mesmo hash) duas vezes → devolve o registro
// existente com idempotente: true, sem criar duplicata.
import express from 'express';
import mongoose from 'mongoose';
import { apiKeyAuth } from '../middleware/apiKey.js';
import { runWithTenant } from '../middleware/tenantContext.js';
import { casarObra, normalizarCodigo } from '../services/integracao/casarObra.js';
import { getStorageService, calcularHashTexto, calcularHashBuffer } from '../services/storage/index.js';
import Obra from '../models/Obra.js';
import Lancamento from '../models/Lancamento.js';
import LancamentoFoto from '../models/LancamentoFoto.js';
import ArquivoDocumento from '../models/ArquivoDocumento.js';
import { auditAction } from '../services/auditService.js';

const router = express.Router();

const TIPOS_DOCUMENTO = ['abastecimento', 'servico', 'alimentacao', 'boleto', 'outro'];
const ROTULO_TIPO = {
  abastecimento: 'Abastecimento',
  servico: 'Serviço',
  alimentacao: 'Alimentação',
  boleto: 'Boleto',
  outro: 'Despesa'
};
const CATEGORIA_POR_TIPO = {
  abastecimento: 'combustivel',
  alimentacao: 'alimentacao',
  servico: 'servico',
  boleto: 'boleto',
  outro: 'outros'
};
// Obras consideradas "ativas" na busca difusa. 'planejamento' entra porque
// a obra ainda não começou a executar, mas já pode receber despesas.
const STATUS_ATIVOS = ['em_andamento', 'planejamento'];

function parseBase64Foto(fotoBase64) {
  if (typeof fotoBase64 !== 'string' || !fotoBase64.trim()) return null;
  const dataUrl = fotoBase64.match(/^data:([^;]+);base64,(.*)$/s);
  if (dataUrl) {
    return { buffer: Buffer.from(dataUrl[2], 'base64'), tipoMime: dataUrl[1] };
  }
  return { buffer: Buffer.from(fotoBase64, 'base64'), tipoMime: 'image/jpeg' };
}

function resumoObra(obra) {
  if (!obra) return null;
  return { _id: obra._id, nome: obra.nome, codigo: obra.codigo || null };
}

router.post('/mimo/despesa', apiKeyAuth, async (req, res, next) => {
  try {
    const empresaId = req.empresaId;
    const body = req.body || {};
    const {
      tipoDocumento = 'outro',
      valor,
      data,
      dataVencimento,
      fornecedorNome,
      fornecedorDocumento,
      obraTexto,
      obraCodigo,
      categoria,
      descricao,
      fotoBase64,
      arquivoUrl,
      confidence,
      placa,
      litros
    } = body;

    if (!TIPOS_DOCUMENTO.includes(tipoDocumento)) {
      return res.status(400).json({ error: `tipoDocumento inválido: ${tipoDocumento}` });
    }
    if (valor == null || Number(valor) <= 0) {
      return res.status(400).json({ error: 'valor inválido' });
    }
    if (!fotoBase64 && !arquivoUrl) {
      return res.status(400).json({ error: 'fotoBase64 ou arquivoUrl é obrigatório' });
    }

    const resultado = await runWithTenant({ empresaId }, async () => {
      const warnings = [];
      const confianca = confidence != null ? Math.max(0, Math.min(1, Number(confidence) || 0)) : null;
      if (confianca != null && confianca < 0.7) {
        warnings.push('baixa_confianca: confidence abaixo de 0.7 — recomenda-se revisão do gestor.');
      }

      // 1) Hash da foto primeiro: a idempotência é verificada ANTES de
      // persistir qualquer byte, para a mesma foto não duplicar no storage.
      let foto = null;
      let hash;
      let tamanho = 0;
      let nomeOriginal = 'documento-externo';
      let tipoMime = 'application/octet-stream';
      if (fotoBase64) {
        foto = parseBase64Foto(fotoBase64);
        if (!foto || foto.buffer.length === 0) {
          const err = new Error('fotoBase64 inválida');
          err.status = 400;
          throw err;
        }
        hash = calcularHashBuffer(foto.buffer);
        tamanho = foto.buffer.length;
        tipoMime = foto.tipoMime;
        nomeOriginal = `despesa-mimo-${hash.slice(0, 12)}.${tipoMime.includes('png') ? 'png' : 'jpg'}`;
      } else {
        hash = calcularHashTexto(arquivoUrl);
        warnings.push('arquivo_externo: a foto foi referenciada por URL e os bytes não foram armazenados; envie fotoBase64 para persistir o arquivo.');
      }

      const arquivoExistente = await ArquivoDocumento.findOne({ hash });
      if (arquivoExistente) {
        const fotoExistente = await LancamentoFoto.findOne({ arquivo: arquivoExistente._id });
        let obraExistente = null;
        const obraIdExistente = fotoExistente?.obraConfirmada || fotoExistente?.obraSugerida;
        if (obraIdExistente) {
          obraExistente = await Obra.findById(obraIdExistente);
        }
        return {
          httpStatus: 200,
          corpo: {
            lancamentoFotoId: fotoExistente?._id || null,
            lancamentoId: fotoExistente?.lancamentoFinanceiroId || null,
            obra: resumoObra(obraExistente),
            status: fotoExistente?.status || null,
            metodoCasamento: fotoExistente?.metodoCasamento || null,
            candidatas: fotoExistente?.candidatas || [],
            idempotente: true,
            warnings: ['foto_duplicada: já existe um registro com esta foto (mesmo hash SHA-256); nada foi criado.']
          }
        };
      }

      // 2) Persistir os bytes no provedor de storage configurado
      // (services/storage/index.js — padrão GridFS; R2/S3 é só trocar o provedor).
      let arquivoRef;
      if (foto) {
        const storage = getStorageService();
        const salvo = await storage.salvar(foto.buffer, {
          nome: nomeOriginal,
          mimeType: tipoMime,
          empresa: String(empresaId)
        });
        arquivoRef = {
          url: `gridfs://arquivos/${salvo.arquivoId}`,
          provedor: 'gridfs',
          caminho: salvo.arquivoId,
          hash: salvo.hashSha256,
          tamanho
        };
      } else {
        arquivoRef = { url: arquivoUrl, provedor: 'externo', caminho: null, hash, tamanho: 0 };
      }

      // 3) Casar a obra (código → nome exato → nome difuso, só entre obras da empresa).
      const buscarObras = async ({ codigo, ativas } = {}) => {
        const obras = await Obra.find().lean();
        if (codigo) return obras.filter((o) => normalizarCodigo(o.codigo) === codigo);
        if (ativas) return obras.filter((o) => STATUS_ATIVOS.includes(o.status));
        return obras;
      };
      const casamento = await casarObra({ obraTexto, obraCodigo, buscarObras });

      // 4) ArquivoDocumento — entidadeId é o _id pré-gerado da LancamentoFoto.
      const fotoId = new mongoose.Types.ObjectId();
      const arquivo = await ArquivoDocumento.create({
        empresa: empresaId,
        nomeOriginal,
        tipoMime,
        tamanho: arquivoRef.tamanho,
        url: arquivoRef.url,
        provedor: arquivoRef.provedor,
        caminho: arquivoRef.caminho,
        hash: arquivoRef.hash,
        entidadeTipo: 'LancamentoFoto',
        entidadeId: fotoId
      });

      const dataVenc = dataVencimento ? new Date(dataVencimento) : (data ? new Date(data) : new Date());
      const nomeObraInformado =
        (obraTexto && String(obraTexto).trim()) ||
        (obraCodigo && String(obraCodigo).trim()) ||
        '(não informada)';

      const baseFoto = {
        _id: fotoId,
        empresa: empresaId,
        origem: 'mimo',
        arquivo: arquivo._id,
        dataNota: data ? new Date(data) : undefined,
        nomePosto: tipoDocumento === 'abastecimento' ? (fornecedorNome || undefined) : undefined,
        cnpjPosto: tipoDocumento === 'abastecimento' ? (fornecedorDocumento || undefined) : undefined,
        valor: Number(valor),
        nomeObraInformado,
        tipoDocumento,
        fornecedorNome: fornecedorNome || undefined,
        fornecedorDocumento: fornecedorDocumento || undefined,
        categoria: categoria || CATEGORIA_POR_TIPO[tipoDocumento],
        descricao: descricao || undefined,
        confidence: confianca,
        metodoCasamento: casamento.metodo
      };

      // 5a) Obra única → cria o Lancamento como 'pendente' e confirma a foto.
      if (casamento.obra) {
        const descricaoLancamento =
          descricao ||
          `${ROTULO_TIPO[tipoDocumento]} — ${fornecedorNome || 'sem fornecedor'} ${dataVenc.toISOString().slice(0, 10)}`;
        const lancamento = await Lancamento.create({
          empresa: empresaId,
          tipo: 'pagar',
          descricao: descricaoLancamento,
          categoria: categoria || CATEGORIA_POR_TIPO[tipoDocumento],
          valor: Number(valor),
          dataVencimento: dataVenc,
          status: 'pendente',
          obra: casamento.obra._id,
          fornecedor: fornecedorNome || '',
          observacoes: descricao || '',
          placa: placa || undefined,
          litros: litros != null && Number(litros) > 0 ? Number(litros) : undefined
        });
        const fotoDoc = await LancamentoFoto.create({
          ...baseFoto,
          obraSugerida: casamento.obra._id,
          obraConfirmada: casamento.obra._id,
          status: 'confirmado',
          lancamentoFinanceiroId: lancamento._id
        });
        await auditAction({
          empresaId,
          usuarioId: null,
          acao: 'create',
          modelo: 'Lancamento',
          documentoId: lancamento._id,
          depois: { valor: lancamento.valor, obra: String(casamento.obra._id), status: 'pendente' },
          origem: 'mimo'
        });
        await auditAction({
          empresaId,
          usuarioId: null,
          acao: 'create',
          modelo: 'LancamentoFoto',
          documentoId: fotoDoc._id,
          depois: { status: 'confirmado', obraConfirmada: String(casamento.obra._id) },
          origem: 'mimo'
        });
        return {
          httpStatus: 201,
          corpo: {
            lancamentoFotoId: fotoDoc._id,
            lancamentoId: lancamento._id,
            obra: resumoObra(casamento.obra),
            status: 'confirmado',
            metodoCasamento: casamento.metodo,
            candidatas: [],
            idempotente: false,
            warnings
          }
        };
      }

      // 5b) 0 ou mais de 1 obra → NÃO adivinha: fica pendente para o gestor,
      // com a lista de candidatas. Nenhum Lancamento é criado.
      const status = casamento.ambigua ? 'pendente_gestor' : 'aguardando_obra';
      const fotoDoc = await LancamentoFoto.create({
        ...baseFoto,
        status,
        candidatas: casamento.candidatas
      });
      await auditAction({
        empresaId,
        usuarioId: null,
        acao: 'create',
        modelo: 'LancamentoFoto',
        documentoId: fotoDoc._id,
        depois: { status, candidatas: casamento.candidatas.length },
        origem: 'mimo'
      });
      return {
        httpStatus: casamento.ambigua ? 409 : 422,
        corpo: {
          lancamentoFotoId: fotoDoc._id,
          lancamentoId: null,
          obra: null,
          status,
          metodoCasamento: null,
          candidatas: casamento.candidatas,
          idempotente: false,
          warnings
        }
      };
    });

    return res.status(resultado.httpStatus).json(resultado.corpo);
  } catch (err) {
    return next(err);
  }
});

export default router;
