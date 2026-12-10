// Fábrica do provedor de storage — PONTO ÚNICO DE TROCA DO PROVEDOR.
// O repo já tem a abstração em services/storage/: StorageService (interface
// salvar/obter/obterMetadados/remover) + MongoGridFSAdapter (implementação
// real, bytes no próprio MongoDB via GridFS, com hash SHA-256 e escopo por
// empresa em metadata.empresa). Este arquivo só escolhe QUAL adapter usar.
//   STORAGE_PROVIDER=gridfs (padrão) — GridFS, sem bucket nem credencial externa.
//   STORAGE_PROVIDER=r2|s3 — ainda NÃO implementado: falha fechada (503) até
//     alguém implementar o adapter e registrar aqui. Para ligar o storage
//     real externo falta: criar o bucket + credenciais no env (ver
//     .env.example) e implementar o adapter. Recomendação: Cloudflare R2
//     (free tier, 10 GB, sem custo de saída). Nenhuma rota precisa mudar
//     quando o provedor trocar — só este arquivo.
import crypto from 'node:crypto';
import { MongoGridFSAdapter } from './MongoGridFSAdapter.js';

export function getStorageService(env = process.env) {
  // STORAGE_PROVIDER tem precedência; STORAGE_ADAPTER (var já existente no
  // .env.example, valor 'mongo') equivale a 'gridfs'.
  const raw = String(env.STORAGE_PROVIDER || env.STORAGE_ADAPTER || 'gridfs').toLowerCase();
  const provedor = raw === 'mongo' ? 'gridfs' : raw;
  if (provedor === 'gridfs') {
    return new MongoGridFSAdapter();
  }
  if (provedor === 'r2' || provedor === 's3') {
    const err = new Error(
      `Storage real (${provedor}) ainda não implementado: crie o bucket e configure as credenciais no env (ver .env.example), ` +
      'depois implemente o adapter correspondente em services/storage/ e registre-o em services/storage/index.js.'
    );
    err.code = 'storage_nao_configurado';
    err.status = 503;
    throw err;
  }
  const err = new Error(`STORAGE_PROVIDER desconhecido: ${provedor}`);
  err.code = 'storage_nao_configurado';
  err.status = 503;
  throw err;
}

export function calcularHashTexto(texto) {
  return crypto.createHash('sha256').update(String(texto)).digest('hex');
}

export function calcularHashBuffer(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

export default getStorageService;
