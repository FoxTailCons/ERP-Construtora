# ConstruERP - Assistente Operacional do Dono

## Visão Geral
Este projeto evolui o ConstruERP para uma plataforma de **Operação Enxuta**, permitindo que o proprietário opere com equipe mínima (ou sozinho) usando principalmente o **Assistente + WhatsApp**, com o painel web como visão consolidada.

## Funcionalidades Principais

### 1. Assistente Operacional (Web)
- **Consultas em Linguagem Natural**: Pergunte sobre contas, obras, documentos, etc.
- **Processamento de Comprovantes**: Envie fotos de documentos para extração automática de dados
- **Integração WhatsApp**: Use o mesmo assistente via WhatsApp
- **Briefing Diário**: Resumo executivo da operação

### 2. Princípio Fundamental
**IA sugere → Humano confirma → Sistema registra**

A IA **nunca** grava sozinha:
- Lançamentos financeiros
- Baixas de pagamento / recebimento
- Alterações de status críticos
- Exclusões
- Mudanças em documentos oficiais

Sempre preparar a ação, mostrar o resumo e pedir confirmação explícita (WhatsApp ou interface).

## Estrutura do Projeto

```
backend/
├── routes/
│   ├── assistente.js     # Rotas do assistente (chat, OCR, WhatsApp, webhook)
│   ├── lancamentoFoto.js # Rotas para upload e confirmacao de comprovantes
│   ├── arquivoDocumento.js # Rotas para gerenciamento de arquivos
│   └── ...               # Outras rotas existentes
├── services/
│   ├── ContextService.js         # Serviço para obter contexto operacional
│   ├── BriefingService.js        # Serviço para gerar briefing diário
│   ├── assistente/
│   │   ├── LlmService.js         # Interface com LLMs (OpenAI/Gemini)
│   │   ├── OpenAIAssistente.js   # Implementação OpenAI
│   │   ├── GeminiAssistente.js   # Implementação Gemini
│   │   ├── MockAssistente.js     # Implementação de demonstração
│   │   ├── index.js              # Factory para criar assistentes
│   │   ├── extratorFoto.js       # OCR e extração de documentos
│   │   ├── whatsappProcessor.js  # Processamento de mensagens WhatsApp
│   │   └── ferramentas.js        # Funções de ferramentas disponíveis para o LLM
│   └── index.js                  # Export dos serviços
├── models/
│   ├── MensagemAssistente.js     # Modelo de mensagens do assistente
│   ├── Lancamento.js             # Modelo de lançamentos financeiros
│   ├── Obra.js                   # Modelo de obras
│   ├── ArquivoDocumento.js       # Modelo de arquivos (com hash, versionamento, acesso seguro)
│   ├── LancamentoFoto.js         # Modelo de fotos de lancamento (referencia ArquivoDocumento)
│   └── ...                       # Outros modelos existentes
└── server.js                     # Entrada da aplicação

frontend/
└── src/
    ├── pages/
    │   ├── Assistente.jsx                 # Página principal (abas)
    │   ├── pages/
    │   │   ├── Dashboard/Assistente.jsx   # Aba "Consultas e alertas"
    │   │   ├── WhatsApp.jsx               # Página de lançamentos e WhatsApp
    │   │   └── UsuarioWhatsApp.jsx        # Configuração do WhatsApp
    │
    ├── components/
    │   └── DocumentoWidget.jsx            # Widget genérico para processamento de documentos (NOVO)
    │
    ├── context/                           # Contextos React (Auth, etc.)
    ├── utils/                             # Utilitários (api.js, fmtMoeda, etc.)
    ├── App.jsx                            # Componente principal
    └── main.jsx                           # Ponto de entrada
```

## Stack Tecnológico (Confirmado)

- **Frontend**: React 18.3.1 + Vite
- **Backend**: Node.js + Express
- **Banco de Dados**: MongoDB via Mongoose
- **Autenticação**: JWT + roles
- **Assistente de IA**: Integração com OpenAI e/ou Google Gemini (ambos instalados)
- **WhatsApp**: Evolution API ou Meta Cloud API (webhook implementado)
- **Storage de Arquivos**: Local (via multer, preparado para S3/R2)
- **Indexação/Vetorização**: Ollama local com nomic-embed-text e LanceDB (conforme configuração global do Kilo)

## Estado da Implementação

### ✅ Concluído
- Mapeamento do código existente
- Configuração de LLM (pacotes instalados: openai, @google/generative-ai)
- Endpoint de consulta funcionando (`/assistente/chat`)
- UI do Assistente conectada (chat, upload de imagem, configuração de API)
- Extração de comprovante básica (rotas `/ocr/*` e widget de foto)
- Fluxo de sugestão e confirmação de pagamento (em `lancamentoFoto.js` e `MensagemAssistente.js`)
- Integração WhatsApp mínima (rotas `/assistente/whatsapp/*` e pagina `UsuarioWhatsApp.jsx`)
- **Novas implementações para atender aos requisitos de auditoria:**
  - Modelo `ArquivoDocumento` com hash para deteccao de duplicidade
  - Modelo `ArquivoDocumento` com versionamento append-only e campo vigente identificavel
  - Modelo `ArquivoDocumento` com tokens de acesso temporario para URLs seguras
  - Webhook do WhatsApp com validacao de assinatura
  - Endpoints para acesso temporario seguro a arquivos
  - Servico de contexto operacional pronto para integracao com LLM
  - Servico de briefing diario pronto para integracao com LLM

### 🚧 Em Progresso / Próximos Passos
1. **Implementar testes de fluxo crítico** - Validar fluxos completos de operacao
2. **Aprimorar a UI** para usar o DocumentoWidget generico em vez do FotoWidget especifico
3. **Integrar finalmente com LLM** na etapa de testes finais (ja preparado nos rotas)
4. **Verificar acesso real aos dados** dos 5 módulos especifico nos PDFs (Financeiro, Engenharia, Jurídico, RH, Licitações)
5. **Implementar armazenamento de arquivos** em S3/R2 para producao
6. **Configurar webhook do WhatsApp** em producao com numeros oficiais

## Variáveis de Environment Necessarias

Configure estas variáveis no arquivo `.env` do backend:

```
MONGODB_URI=sua_connection_string_mongodb
JWT_SECRET=sua_chave_secreta_jwt
LLM_PROVIDER=openai  # ou gemini
LLM_API_KEY=sua_chave_api_openai_ou_gemini
WHATSAPP_PROVIDER=evolution  # ou meta
WHATSAPP_TOKEN=seu_token_whatsapp
WHATSAPP_VERIFY_TOKEN=seu_token_de_verificacao_se_aplicavel
WHATSAPP_WEBHOOK_URL=sua_url_do_webhook
DEFAULT_WHATSAPP_EMPRESA_ID=id_da_empresa_padrao_para_whatsapp
OLLAMA_URL=http://127.0.0.1:11434  # padrao, conforme configurado globalmente
```

## Como Executar

1. Instale dependencias:
   ```bash
   npm run install:all
   ```

2. Inicie o backend:
   ```bash
   npm run dev:backend
   ```

3. Inicie o frontend:
   ```bash
   npm run dev:frontend
   ```

4. Acesse em http://localhost:5173 (ou outra porta indicada pelo Vite)

## Principios de Design

- **TypeScript preferencial** (manter consistencia com codigo existente JS)
- **Nomes em ingles no codigo**; portugues apenas em UI e mensagens
- **Validacao de entrada obrigatoria**
- **Nao usar `any` sem justificativa**
- **Erros tratados de forma centralizada**
- **Logs estruturados em acoes importantes**
- **Preservar o design system e pads visuais ja existentes**

## Consideracoes de Seguranca e Protecao de Dados (LGPD)

1. **Arquivos**: 
   - Todos os arquivos recebem hash SHA-256 para deteccao de duplicidade
   - URLs de acesso sao temporarios e exigem token de autorizacao
   - Nenhum link publico permanente eh gerado para arquivos sensibles

2. **WhatsApp**:
   - Webhook valida assinatura para garantir autenticidade
   - Numeros de telefone sao tratados como dados pessoais sensiveis
   - Mensagens sao armazenadas com associacao ao usuario, mas dados do contatos sao minimizados

3. **Dados Sensiveis**:
   - Informacoes medicas, financeiras e societarias recebem tratamento especial
   - Acesso restrito com base em perfis de usuario
   - Auditorias completas de todas as acoes criticas

4. **Retencao e Exclusao**:
   - Nenhuma exclusao fisica de registros oficiais - apenas inativacao
   - Historico completo eh preservado para auditoria
   - Versionamento de documentos permite rastreamento de alteracoes

## Integração Mimo — POST /api/integrations/mimo/despesa

A Mimo (assistente no celular do cliente) extrai os dados da foto do documento e posta a despesa aqui; o ERP registra e vincula à obra.

- **Auth:** header `X-Api-Key` (uma chave por empresa, via env `MIMO_API_KEY` + `MIMO_EMPRESA_ID` ou `MIMO_API_KEYS=empresaId:segredo,...`). Comparação em tempo constante. O `empresaId` do corpo da requisição é ignorado — o tenant vem da chave.
- **Corpo:** `tipoDocumento` (abastecimento|servico|alimentacao|boleto|outro), `valor`, `data`, `dataVencimento`, `fornecedorNome`, `fornecedorDocumento`, `obraTexto` e/ou `obraCodigo`, `categoria`, `descricao`, `fotoBase64` ou `arquivoUrl`, `confidence`, `placa`, `litros`.
- **Casamento da obra:** código exato (OBR-001) → nome exato normalizado → nome difuso entre obras ativas/em andamento. 1 obra → vincula e cria o `Lancamento` como `pendente` (nunca pago direto — a baixa é via conciliação bancária). 0 obras → `422 aguardando_obra`; mais de 1 → `409 pendente_gestor`, com a lista de candidatas — o gestor resolve no painel, a IA não adivinha.
- **Idempotência:** pelo hash SHA-256 da foto (`ArquivoDocumento`). A mesma foto duas vezes devolve o registro existente com `idempotente: true`.
- **Auditoria:** `auditAction` com `origem: 'mimo'`.

## LLM sem provedor configurado — falha explícita, nunca inventa dados

Sem `OPENAI_API_KEY`/`GEMINI_API_KEY` (e sem Ollama), a extração de foto (`services/assistente/extratorFoto.js`) e o assistente padrão (`services/assistente/index.js`) **falham com erro `llm_unavailable` (503)** em vez de retornar dados fictícios de demonstração. O modo mock/demo só existe atrás da flag explícita `ALLOW_MOCK_LLM=true`, desligada por padrão, apenas para desenvolvimento/teste — o mock retorna dados fictícios (ex.: R$ 280,50, "Auto Posto XYZ (demo)"). A extração real é coberta pela Mimo externamente, via o endpoint de integração — o repo não precisa de chave OpenAI/Gemini para funcionar.

## Storage — onde o provedor entra

O ponto único de troca do provedor é `backend/services/storage/index.js` (`getStorageService()`), sobre a abstração que já existia no repo (`StorageService` + `MongoGridFSAdapter`). Padrão: **GridFS** (bytes no próprio MongoDB, sem bucket/credencial externa). A referência fica em `ArquivoDocumento` (hash SHA-256, `provedor: 'gridfs'`).

**Recomendação para o futuro:** Cloudflare R2 (free tier, 10 GB, sem custo de saída). Para ligar R2/S3 falta: criar o bucket + credenciais no env (`R2_ACCOUNT_ID`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_PUBLIC_URL`) e implementar o adapter correspondente em `services/storage/` — nenhuma rota precisa mudar. Hoje `STORAGE_PROVIDER=r2|s3` falha fechado (503 `storage_nao_configurado`). Alternativa: Supabase Storage (free tier 1 GB). **Fora desta leva:** migração de storage, NF-e e `render.yaml`.

## Testes

```bash
npm test      # suíte completa (node --test)
npm run test:ci  # subconjunto do CI (smoke + llm + whatsapp)
```

Os testes novos (`tests/integracao/mimo-despesa.test.js`, `tests/integracao/despesas.test.js`, `tests/assistente/sem-llm.test.js`) rodam no `npm test`. Eles importam models/Mongoose e por isso **não** entram no `test:ci` — o CI foi desenhado para não carregar models (ver comentário em `.github/workflows/ci.yml`).

## Regras para Desenvolvimento

- Sempre ler este arquivo e a Spec da feature antes de comecar
- Trabalhar em fatias pequenas (1 tarefa por vez)
- Explicar o que vai fazer antes de editar arquivos
- Nao fazer commit nem push sozinha
- Nao quebrar telas ou fluxos que ja funcionam
- Ao final da sessao: atualizar a Spec com o que realmente foi implementado
- Prefere estender o que existe a reescrever do zero