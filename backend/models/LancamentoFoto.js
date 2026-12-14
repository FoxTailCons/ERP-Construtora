import mongoose from 'mongoose';
import tenantPlugin from './plugins/tenant.js';
import ArquivoDocumento from './ArquivoDocumento.js';

const lancamentoFotoSchema = new mongoose.Schema({
  empresa: { type: mongoose.Schema.Types.ObjectId, ref: 'Empresa', required: true, index: true },
  // Origem do envio: 'web' (painel), 'whatsapp' ou 'mimo' (integração via API key).
  // Quando a origem é 'mimo' não há usuário autenticado por JWT, por isso
  // enviadoPor só é obrigatório nas outras origens.
  origem: { type: String, enum: ['web', 'whatsapp', 'mimo'], default: 'web' },
  enviadoPor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: function () { return this.origem !== 'mimo'; } },
  // Reference to ArquivoDocumento instead of storing base64 directly
  arquivo: { type: mongoose.Schema.Types.ObjectId, ref: 'ArquivoDocumento', required: true },

  dataNota: { type: Date },
  nomePosto: { type: String },
  cnpjPosto: { type: String },
  valor: { type: Number, required: true },

  nomeObraInformado: { type: String, required: true },
  obraSugerida: { type: mongoose.Schema.Types.ObjectId, ref: 'Obra' },
  obraConfirmada: { type: mongoose.Schema.Types.ObjectId, ref: 'Obra' },

  // Campos da integração Mimo (POST /api/integrations/mimo/despesa).
  tipoDocumento: { type: String, enum: ['abastecimento', 'servico', 'alimentacao', 'boleto', 'outro'] },
  fornecedorNome: String,
  fornecedorDocumento: String,
  categoria: String,
  descricao: String,
  confidence: { type: Number, min: 0, max: 1 },
  // Como a obra foi casada com o texto informado: 'codigo' | 'nome_exato' | 'nome_difuso'.
  metodoCasamento: String,
  // Obras candidatas quando o casamento é ambíguo (status pendente_gestor)
  // ou quando nenhuma obra foi encontrada (status aguardando_obra).
  candidatas: [{
    obra: { type: mongoose.Schema.Types.ObjectId, ref: 'Obra' },
    nome: String,
    codigo: String,
    metodo: String
  }],

  status: {
    type: String,
    enum: ['extraindo', 'aguardando_obra', 'pendente_gestor', 'confirmado', 'rejeitado'],
    default: 'extraindo',
    index: true
  },
  lancamentoFinanceiroId: { type: mongoose.Schema.Types.ObjectId, ref: 'Lancamento' },
  observacaoGestor: String,
  isDemo: { type: Boolean, default: false }
}, { timestamps: true });

lancamentoFotoSchema.plugin(tenantPlugin);

export default mongoose.model('LancamentoFoto', lancamentoFotoSchema);