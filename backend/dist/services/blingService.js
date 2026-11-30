"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.validarPreRequisitosFiscais = validarPreRequisitosFiscais;
exports.isErroTransitorioBling = isErroTransitorioBling;
exports.trocarCodePorToken = trocarCodePorToken;
exports.getValidBlingToken = getValidBlingToken;
exports.sincronizarNfeNoPedido = sincronizarNfeNoPedido;
exports.resetarNfeParaNovaEmissao = resetarNfeParaNovaEmissao;
exports.enfileirarNfeDoPedido = enfileirarNfeDoPedido;
exports.enfileirarNfeEmLote = enfileirarNfeEmLote;
exports.emitirNfeDoPedido = emitirNfeDoPedido;
const axios_1 = __importDefault(require("axios"));
const prisma_1 = require("../lib/prisma");
const socket_1 = require("../socket");
const documento_1 = require("../utils/documento");
const nfeFilaWorker_1 = require("../jobs/nfeFilaWorker");
const BLING_API_URL = 'https://api.bling.com.br/Api/v3';
const BLING_CLIENT_ID = process.env.BLING_CLIENT_ID || '';
const BLING_CLIENT_SECRET = process.env.BLING_CLIENT_SECRET || '';
const BLING_NATUREZA_NAO_CONTRIBUINTE_ID = process.env
    .BLING_NATUREZA_NAO_CONTRIBUINTE_ID
    ? Number(process.env.BLING_NATUREZA_NAO_CONTRIBUINTE_ID)
    : process.env.BLING_NATUREZA_OPERACAO_ID
        ? Number(process.env.BLING_NATUREZA_OPERACAO_ID)
        : undefined;
const BLING_NATUREZA_PJ_CONTRIBUINTE_ID = process.env
    .BLING_NATUREZA_PJ_CONTRIBUINTE_ID
    ? Number(process.env.BLING_NATUREZA_PJ_CONTRIBUINTE_ID)
    : BLING_NATUREZA_NAO_CONTRIBUINTE_ID;
const BLING_NATUREZA_PJ_ISENTO_ID = process.env.BLING_NATUREZA_PJ_ISENTO_ID
    ? Number(process.env.BLING_NATUREZA_PJ_ISENTO_ID)
    : BLING_NATUREZA_NAO_CONTRIBUINTE_ID;
let refreshPromise = null;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function validarCpf(cpf) {
    const limpo = cpf.replace(/\D/g, '');
    if (limpo.length !== 11 || /^(\d)\1{10}$/.test(limpo))
        return false;
    let soma = 0;
    for (let i = 1; i <= 9; i++) {
        soma += parseInt(limpo.substring(i - 1, i), 10) * (11 - i);
    }
    let resto = (soma * 10) % 11;
    if (resto === 10 || resto === 11)
        resto = 0;
    if (resto !== parseInt(limpo.substring(9, 10), 10))
        return false;
    soma = 0;
    for (let i = 1; i <= 10; i++) {
        soma += parseInt(limpo.substring(i - 1, i), 10) * (12 - i);
    }
    resto = (soma * 10) % 11;
    if (resto === 10 || resto === 11)
        resto = 0;
    return resto === parseInt(limpo.substring(10, 11), 10);
}
function validarPreRequisitosFiscais(pedido) {
    if (!pedido)
        return 'Pedido não encontrado para emissão de NF-e.';
    const statusAptos = ['PAGO', 'ESTORNO_PARCIAL', 'PAGO_APOS_EXPIRACAO'];
    if (!statusAptos.includes(String(pedido.status || ''))) {
        return `Pedido com status "${pedido.status}" não está apto para emissão de NF-e (exige PAGO ou ESTORNO_PARCIAL com itens restantes).`;
    }
    const documento = (0, documento_1.limparDocumento)(pedido.clienteCpf || '');
    const isPJ = pedido.tipoFaturamento === 'PJ' || documento.length === 14;
    const docValido = isPJ
        ? (0, documento_1.validarCnpjAlfanumerico)(documento)
        : validarCpf(documento);
    if (!docValido) {
        return `Documento fiscal (${isPJ ? 'CNPJ' : 'CPF'}) inválido ou ausente no pedido.`;
    }
    const end = pedido.enderecoFiscal || pedido.endereco;
    const cepLimpo = end?.cep ? (0, documento_1.limparDocumento)(end.cep) : '';
    const rua = end?.rua || end?.logradouro ? String(end.rua || end.logradouro).trim() : '';
    const numero = end?.numero ? String(end.numero).trim() : '';
    const bairro = end?.bairro ? String(end.bairro).trim() : '';
    const cidade = end?.cidade ? String(end.cidade).trim() : '';
    const uf = end?.estado || end?.uf ? String(end.estado || end.uf).trim().toUpperCase() : '';
    if (!end ||
        cepLimpo.length !== 8 ||
        !rua ||
        !numero ||
        !bairro ||
        !cidade ||
        uf.length !== 2) {
        return 'Endereço completo (CEP, logradouro, número, bairro, cidade e UF) é obrigatório para emitir NF-e.';
    }
    const itens = Array.isArray(pedido.itens) ? pedido.itens : [];
    if (itens.length === 0) {
        return 'Pedido sem itens para emissão de NF-e.';
    }
    const temItemInvalido = itens.some((item) => Number(item.quantidade || 0) <= 0 ||
        Number(item.precoUnitario ?? item.preco ?? 0) <= 0);
    if (temItemInvalido) {
        return 'Um ou mais itens do pedido possuem quantidade ou valor unitário inválido.';
    }
    return null;
}
function emitirEventoSocketNotaFiscal(pedido) {
    if (!pedido)
        return;
    const io = (0, socket_1.getIO)();
    if (!io)
        return;
    const payload = {
        pedidoId: pedido.id,
        blingNfeId: pedido.blingNfeId ? String(pedido.blingNfeId) : null,
        nfeNumero: pedido.nfeNumero || null,
        nfeSerie: pedido.nfeSerie || null,
        chaveAcessoNfe: pedido.chaveAcessoNfe || null,
        nfeStatus: pedido.nfeStatus || null,
        nfeLinkDanfe: pedido.nfeLinkDanfe || null,
        nfeLinkXml: pedido.nfeLinkXml || null,
        nfeErroMensagem: pedido.nfeErroMensagem || null,
        temNfeAutorizada: Boolean(pedido.nfeStatus === 'AUTORIZADA' && pedido.chaveAcessoNfe),
    };
    if (pedido.userId) {
        io.to(`usuario_${pedido.userId}`).emit('notaFiscalAtualizada', payload);
    }
    io.emit('notaFiscalAtualizada', payload);
}
function isErroTransitorioBling(error) {
    const status = error?.response?.status;
    const code = error?.code;
    return (status === 429 ||
        status === 502 ||
        status === 503 ||
        status === 504 ||
        code === 'ECONNRESET' ||
        code === 'ETIMEDOUT' ||
        code === 'ECONNABORTED');
}
async function executarComRetryBling(fn, tentativas = 4) {
    let atrasoMs = 2000;
    for (let tentativa = 1; tentativa <= tentativas; tentativa++) {
        try {
            return await fn();
        }
        catch (error) {
            if (!isErroTransitorioBling(error) || tentativa === tentativas) {
                throw error;
            }
            const retryAfterHeader = Number(error?.response?.headers?.['retry-after']);
            const espera = !Number.isNaN(retryAfterHeader) && retryAfterHeader > 0
                ? retryAfterHeader * 1000
                : atrasoMs;
            console.warn(`[Bling NF-e] Limite/instabilidade temporária (tentativa ${tentativa}/${tentativas}). Aguardando ${espera}ms...`);
            await sleep(espera);
            atrasoMs *= 2;
        }
    }
    throw new Error('Falha após tentativas no Bling.');
}
function getBasicAuthHeader() {
    if (!BLING_CLIENT_ID || !BLING_CLIENT_SECRET) {
        throw new Error('BLING_CLIENT_ID ou BLING_CLIENT_SECRET não configurados nas variáveis de ambiente.');
    }
    const credentials = Buffer.from(`${BLING_CLIENT_ID}:${BLING_CLIENT_SECRET}`).toString('base64');
    return `Basic ${credentials}`;
}
function mapIndicadorIE(indicador) {
    if (indicador === 'CONTRIBUINTE')
        return 1;
    if (indicador === 'ISENTO')
        return 2;
    return 9;
}
async function trocarCodePorToken(code) {
    const params = new URLSearchParams();
    params.append('grant_type', 'authorization_code');
    params.append('code', code);
    const response = await axios_1.default.post(`${BLING_API_URL}/oauth/token`, params, {
        headers: {
            Authorization: getBasicAuthHeader(),
            'Content-Type': 'application/x-www-form-urlencoded',
            Accept: 'application/json',
        },
    });
    const { access_token, refresh_token, expires_in } = response.data;
    const expiresAt = new Date(Date.now() + (Number(expires_in || 21600) - 300) * 1000);
    await prisma_1.prisma.blingToken.upsert({
        where: { id: 1 },
        update: {
            accessToken: access_token,
            refreshToken: refresh_token,
            expiresAt,
        },
        create: {
            id: 1,
            accessToken: access_token,
            refreshToken: refresh_token,
            expiresAt,
        },
    });
    return { access_token, expiresAt };
}
async function getValidBlingToken() {
    const tokenRecord = await prisma_1.prisma.blingToken.findUnique({
        where: { id: 1 },
    });
    if (!tokenRecord) {
        throw new Error('Bling não autorizado. Acesse o link de convite do app para gerar o token inicial.');
    }
    if (new Date() < tokenRecord.expiresAt) {
        return tokenRecord.accessToken;
    }
    if (refreshPromise) {
        return refreshPromise;
    }
    refreshPromise = (async () => {
        try {
            const params = new URLSearchParams();
            params.append('grant_type', 'refresh_token');
            params.append('refresh_token', tokenRecord.refreshToken);
            const response = await axios_1.default.post(`${BLING_API_URL}/oauth/token`, params, {
                headers: {
                    Authorization: getBasicAuthHeader(),
                    'Content-Type': 'application/x-www-form-urlencoded',
                    Accept: 'application/json',
                },
            });
            const { access_token, refresh_token, expires_in } = response.data;
            const expiresAt = new Date(Date.now() + (Number(expires_in || 21600) - 300) * 1000);
            await prisma_1.prisma.blingToken.update({
                where: { id: 1 },
                data: {
                    accessToken: access_token,
                    refreshToken: refresh_token,
                    expiresAt,
                },
            });
            return access_token;
        }
        finally {
            refreshPromise = null;
        }
    })();
    return refreshPromise;
}
async function sincronizarNfeNoPedido(pedidoId, blingNfeId) {
    const token = await getValidBlingToken();
    const headers = {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
    };
    const detailRes = await executarComRetryBling(() => axios_1.default.get(`${BLING_API_URL}/nfe/${blingNfeId}`, { headers }));
    const nfeData = detailRes.data?.data;
    const xmlUrl = nfeData?.linkXml || nfeData?.xml || null;
    let nfeStatus = 'PROCESSANDO';
    if (nfeData?.situacao === 6 || nfeData?.situacao === 'CANCELADA') {
        nfeStatus = 'CANCELADA';
    }
    else if (nfeData?.chaveAcesso) {
        nfeStatus = 'AUTORIZADA';
    }
    else if (nfeData?.situacao === 7 || nfeData?.situacao === 'REJEITADA') {
        nfeStatus = 'REJEITADA';
    }
    const atualizado = await prisma_1.prisma.pedido.update({
        where: { id: pedidoId },
        data: {
            blingNfeId: BigInt(blingNfeId),
            nfeNumero: nfeData?.numero ? String(nfeData.numero) : null,
            nfeSerie: nfeData?.serie ? String(nfeData.serie) : null,
            chaveAcessoNfe: nfeStatus === 'CANCELADA' ? null : (nfeData?.chaveAcesso || null),
            nfeLinkDanfe: nfeStatus === 'CANCELADA' ? null : (nfeData?.linkDanfe || null),
            nfeLinkXml: nfeStatus === 'CANCELADA' ? null : xmlUrl,
            nfeStatus,
            nfeErroMensagem: nfeStatus === 'AUTORIZADA' || nfeStatus === 'CANCELADA'
                ? null
                : nfeData?.motivoRejeicao || nfeData?.mensagem || null,
        },
    });
    emitirEventoSocketNotaFiscal(atualizado);
    return atualizado;
}
/**
 * Limpa referência de NF-e anterior (ex.: quando cancelada dentro de 24h na Bling)
 * para permitir emitir uma nova NF-e com os itens restantes do pedido.
 */
async function resetarNfeParaNovaEmissao(pedidoId) {
    const atualizado = await prisma_1.prisma.pedido.update({
        where: { id: pedidoId },
        data: {
            blingNfeId: null,
            nfeNumero: null,
            nfeSerie: null,
            chaveAcessoNfe: null,
            nfeLinkDanfe: null,
            nfeLinkXml: null,
            nfeStatus: null,
            nfeErroMensagem: null,
        },
    });
    emitirEventoSocketNotaFiscal(atualizado);
    return atualizado;
}
async function enfileirarNfeDoPedido(pedidoId) {
    const pedido = await prisma_1.prisma.pedido.findUnique({
        where: { id: pedidoId },
        select: {
            id: true,
            userId: true,
            numeroPedido: true,
            nfeStatus: true,
            chaveAcessoNfe: true,
            blingNfeId: true,
            nfeNumero: true,
            nfeSerie: true,
            nfeLinkDanfe: true,
            nfeLinkXml: true,
            nfeErroMensagem: true,
        },
    });
    if (!pedido) {
        throw new Error(`Pedido ${pedidoId} não encontrado.`);
    }
    if (pedido.nfeStatus === 'AUTORIZADA' && pedido.chaveAcessoNfe) {
        return { jaEmitida: true, enfileirada: false, pedido };
    }
    if (pedido.nfeStatus === 'FILA' || pedido.nfeStatus === 'PROCESSANDO') {
        return { jaEmitida: false, enfileirada: false, pedido };
    }
    // Se a nota anterior foi cancelada na Bling, zera blingNfeId para gerar uma nova NF-e
    const limparIdAntigo = pedido.nfeStatus === 'CANCELADA';
    const atualizado = await prisma_1.prisma.pedido.update({
        where: { id: pedidoId },
        data: {
            ...(limparIdAntigo
                ? {
                    blingNfeId: null,
                    nfeNumero: null,
                    nfeSerie: null,
                    chaveAcessoNfe: null,
                    nfeLinkDanfe: null,
                    nfeLinkXml: null,
                }
                : {}),
            nfeStatus: 'FILA',
            nfeErroMensagem: null,
        },
    });
    emitirEventoSocketNotaFiscal(atualizado);
    void (0, nfeFilaWorker_1.processarFilaNfe)();
    return { jaEmitida: false, enfileirada: true, pedido: atualizado };
}
async function enfileirarNfeEmLote(pedidoIds) {
    const unicos = Array.from(new Set(pedidoIds.filter(Boolean)));
    if (unicos.length === 0)
        return { totalEnfileirados: 0 };
    const result = await prisma_1.prisma.pedido.updateMany({
        where: {
            id: { in: unicos },
            AND: [
                {
                    NOT: {
                        AND: [
                            { nfeStatus: 'AUTORIZADA' },
                            { chaveAcessoNfe: { not: null } },
                        ],
                    },
                },
                {
                    nfeStatus: {
                        notIn: ['FILA', 'PROCESSANDO'],
                    },
                },
            ],
        },
        data: {
            nfeStatus: 'FILA',
            nfeErroMensagem: null,
        },
    });
    const pedidosNaFila = await prisma_1.prisma.pedido.findMany({
        where: {
            id: { in: unicos },
            nfeStatus: 'FILA',
        },
    });
    for (const p of pedidosNaFila) {
        emitirEventoSocketNotaFiscal(p);
    }
    if (result.count > 0) {
        void (0, nfeFilaWorker_1.processarFilaNfe)();
    }
    return { totalEnfileirados: result.count };
}
async function emitirNfeDoPedido(pedidoId) {
    const pedido = await prisma_1.prisma.pedido.findUnique({
        where: { id: pedidoId },
        include: {
            endereco: true,
            enderecoFiscal: true,
            itens: {
                include: {
                    produto: true,
                    tamanho: true,
                    cor: true,
                },
            },
        },
    });
    if (!pedido) {
        throw new Error(`Pedido ${pedidoId} não encontrado.`);
    }
    if (pedido.nfeStatus === 'AUTORIZADA' && pedido.chaveAcessoNfe) {
        return {
            jaEmitida: true,
            pedido,
        };
    }
    const erroPreRequisito = validarPreRequisitosFiscais(pedido);
    if (erroPreRequisito) {
        throw new Error(erroPreRequisito);
    }
    const token = await getValidBlingToken();
    const headers = {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
    };
    let blingNfeId = pedido.nfeStatus === 'CANCELADA' ? null : pedido.blingNfeId;
    if (!blingNfeId) {
        const end = (pedido.enderecoFiscal || pedido.endereco);
        const documento = (0, documento_1.limparDocumento)(pedido.clienteCpf);
        const ieLimpa = (0, documento_1.limparDocumento)(pedido.clienteInscricaoEstadual);
        const isPJ = pedido.tipoFaturamento === 'PJ' || documento.length === 14;
        const indicadorIE = isPJ ? mapIndicadorIE(pedido.clienteIndicadorIE) : 9;
        const isPjContribuinte = isPJ && indicadorIE === 1 && Boolean(ieLimpa);
        let naturezaOperacaoId = BLING_NATUREZA_NAO_CONTRIBUINTE_ID;
        if (isPjContribuinte) {
            naturezaOperacaoId = BLING_NATUREZA_PJ_CONTRIBUINTE_ID;
        }
        else if (isPJ && indicadorIE === 2) {
            naturezaOperacaoId = BLING_NATUREZA_PJ_ISENTO_ID;
        }
        const ibgeLimpo = end.codigoIbge ? (0, documento_1.limparDocumento)(end.codigoIbge) : '';
        const contatoPayload = {
            nome: pedido.clienteNome,
            tipoPessoa: isPJ ? 'J' : 'F',
            numeroDocumento: documento,
            indicadorInscricaoEstadual: isPjContribuinte ? 1 : indicadorIE === 2 ? 2 : 9,
            email: pedido.clienteEmail,
            telefone: (0, documento_1.limparDocumento)(pedido.clienteFone),
            endereco: {
                endereco: end.rua,
                numero: end.numero || 'S/N',
                complemento: end.complemento || '',
                bairro: end.bairro,
                cep: (0, documento_1.limparDocumento)(end.cep),
                municipio: end.cidade,
                uf: String(end.estado || '').trim().toUpperCase(),
                ...(ibgeLimpo.length === 7 ? { codigoMunicipio: ibgeLimpo } : {}),
            },
        };
        if (isPjContribuinte) {
            contatoPayload.ie = ieLimpa;
        }
        const itensPayload = pedido.itens.map((item) => {
            const partesVariacao = [];
            if (item.cor?.nome)
                partesVariacao.push(`Cor: ${item.cor.nome}`);
            if (item.tamanho?.nome)
                partesVariacao.push(`Tam: ${item.tamanho.nome}`);
            const detalhesTexto = partesVariacao.join(' | ');
            const descricaoItem = detalhesTexto
                ? `${item.nomeProduto} - ${detalhesTexto}`
                : item.nomeProduto;
            const ncmItem = (0, documento_1.limparDocumento)(item.produto?.ncm);
            return {
                codigo: item.produtoId.slice(0, 20),
                descricao: descricaoItem.slice(0, 120),
                unidade: 'UN',
                quantidade: Number(item.quantidade),
                valor: Number(item.precoUnitario),
                tipo: 'P',
                origem: Number(item.produto?.origem ?? 0),
                classificacaoFiscal: ncmItem.length === 8 ? ncmItem : '61112000',
                ...(detalhesTexto ? { informacoesAdicionais: detalhesTexto } : {}),
            };
        });
        const subtotalNum = Number(pedido.subtotal || 0);
        const freteNum = Number(pedido.valorFrete || 0);
        const totalNum = Number(pedido.valorTotal || 0);
        const descontoCalculado = Math.max(0, Number((subtotalNum + freteNum - totalNum).toFixed(2)));
        const nfePayload = {
            tipo: 1,
            numeroPedidoLoja: String(pedido.numeroPedido),
            dataOperacao: new Date().toISOString().replace('T', ' ').slice(0, 19),
            finalidade: 1,
            ...(naturezaOperacaoId
                ? { naturezaOperacao: { id: naturezaOperacaoId } }
                : {}),
            contato: contatoPayload,
            itens: itensPayload,
            transporte: {
                fretePorConta: 0,
                frete: freteNum,
                volumes: [
                    {
                        quantidade: 1,
                        especie: 'CAIXA',
                        pesoBruto: Number(pedido.pesoTotal ?? 0.3),
                        pesoLiquido: Number(pedido.pesoTotal ?? 0.3),
                    },
                ],
            },
            ...(descontoCalculado > 0 ? { desconto: descontoCalculado } : {}),
        };
        const createRes = await executarComRetryBling(() => axios_1.default.post(`${BLING_API_URL}/nfe`, nfePayload, { headers }));
        const novoId = createRes.data?.data?.id;
        if (!novoId) {
            throw new Error('Bling não retornou o ID da NF-e criada.');
        }
        blingNfeId = BigInt(novoId);
        const emProcessamento = await prisma_1.prisma.pedido.update({
            where: { id: pedido.id },
            data: {
                blingNfeId,
                nfeStatus: 'PROCESSANDO',
                nfeErroMensagem: null,
            },
        });
        emitirEventoSocketNotaFiscal(emProcessamento);
    }
    await sleep(400);
    await executarComRetryBling(() => axios_1.default.post(`${BLING_API_URL}/nfe/${blingNfeId}/enviar`, {}, { headers }));
    await sleep(600);
    const pedidoAtualizado = await sincronizarNfeNoPedido(pedido.id, blingNfeId);
    return {
        jaEmitida: false,
        pedido: pedidoAtualizado,
    };
}
