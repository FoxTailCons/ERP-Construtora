// Casamento de obra para a integração Mimo (POST /api/integrations/mimo/despesa).
// Módulo puro (sem import de models) para ser testável sem MongoDB.
// Regras:
//   1. código exato (OBR-001, sem diferenciar maiúsculas/minúsculas nem traço);
//   2. nome exato normalizado;
//   3. nome difuso (contém / contido) entre obras ativas ou em andamento.
// Nunca adivinha: 0 ou mais de 1 candidata → o chamador deixa pendente
// para o gestor, com a lista de candidatas.

export function normalizarTexto(texto) {
  return String(texto || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

export function normalizarCodigo(codigo) {
  return String(codigo || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function ehCodigoObra(texto) {
  // Formato OBR-001 (letras + traço + dígitos), com tolerância a variações.
  return /^[a-z]{2,5}[- ]?\d{1,6}$/i.test(String(texto || '').trim());
}

function paraCandidata(obra, metodo) {
  return { obra: obra._id, nome: obra.nome, codigo: obra.codigo || null, metodo };
}

/**
 * @param {Object} params
 * @param {string} [params.obraTexto] - texto dito pelo cliente ("Reforma Escola Municipal")
 * @param {string} [params.obraCodigo] - código informado ("OBR-001")
 * @param {Function} params.buscarObras - async (filtro) => obras [{ _id, nome, codigo, status }]
 *   Chamado com { codigo } na etapa 1 e sem filtro (ou { ativas: true }) nas demais.
 * @returns {Promise<{ obra: Object|null, metodo: string|null, candidatas: Array, ambigua: boolean }>}
 *   obra: obra única casada (ou null); metodo: 'codigo' | 'nome_exato' | 'nome_difuso' | null;
 *   candidatas: lista (vazia quando há casamento único); ambigua: true quando >1 candidata.
 */
export async function casarObra({ obraTexto, obraCodigo, buscarObras }) {
  const candidatas = [];

  // 1) Código primeiro — exato, sem diferenciar maiúsculas/minúsculas nem traço.
  const codigo = (obraCodigo || (obraTexto && ehCodigoObra(obraTexto) ? obraTexto : '') || '').trim();
  if (codigo) {
    const obras = await buscarObras({ codigo: normalizarCodigo(codigo) });
    if (obras.length === 1) {
      return { obra: obras[0], metodo: 'codigo', candidatas: [], ambigua: false };
    }
    if (obras.length > 1) {
      return { obra: null, metodo: null, candidatas: obras.map((o) => paraCandidata(o, 'codigo')), ambigua: true };
    }
    // Código informado mas não encontrado: continua para o nome (se houver),
    // senão devolve "nenhuma obra" com o código como pista.
    if (!obraTexto || normalizarCodigo(obraTexto) === normalizarCodigo(codigo)) {
      return { obra: null, metodo: null, candidatas: [], ambigua: false };
    }
  }

  const textoNorm = normalizarTexto(obraTexto);
  if (!textoNorm) {
    return { obra: null, metodo: null, candidatas: [], ambigua: false };
  }

  // Nome exato busca entre TODAS as obras da empresa; só a busca difusa
  // se restringe às ativas/em andamento (ver passo 3).
  const obras = await buscarObras({});

  // 2) Nome exato normalizado.
  const exatas = obras.filter((o) => normalizarTexto(o.nome) === textoNorm);
  if (exatas.length === 1) {
    return { obra: exatas[0], metodo: 'nome_exato', candidatas: [], ambigua: false };
  }
  if (exatas.length > 1) {
    return { obra: null, metodo: null, candidatas: exatas.map((o) => paraCandidata(o, 'nome_exato')), ambigua: true };
  }

  // 3) Nome difuso: um contém o outro (ex.: "Escola Municipal" casa
  // "Reforma Escola Municipal"). Exige pelo menos 4 caracteres no termo.
  // Só entre obras ativas/em andamento — obra encerrada não recebe despesa nova por palpite.
  const obrasAtivas = await buscarObras({ ativas: true });
  const difusas = obrasAtivas.filter((o) => {
    const nomeNorm = normalizarTexto(o.nome);
    if (textoNorm.length < 4 || nomeNorm.length < 4) return false;
    return nomeNorm.includes(textoNorm) || textoNorm.includes(nomeNorm);
  });
  if (difusas.length === 1) {
    return { obra: difusas[0], metodo: 'nome_difuso', candidatas: [], ambigua: false };
  }
  if (difusas.length > 1) {
    return { obra: null, metodo: null, candidatas: difusas.map((o) => paraCandidata(o, 'nome_difuso')), ambigua: true };
  }

  return { obra: null, metodo: null, candidatas: [], ambigua: false };
}

export default casarObra;
