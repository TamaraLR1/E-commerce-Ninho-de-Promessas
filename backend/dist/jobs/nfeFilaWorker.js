"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.processarFilaNfe = processarFilaNfe;
exports.iniciarWorkerFilaNfe = iniciarWorkerFilaNfe;
exports.pararWorkerFilaNfe = pararWorkerFilaNfe;
const prisma_1 = require("../lib/prisma");
const socket_1 = require("../socket");
const notaFiscalController_1 = require("../controllers/notaFiscalController");
const blingService_1 = require("../services/blingService");
let filaEmExecucao = false;
let workerIniciado = false;
let intervalId = null;
const MAX_TENTATIVAS_TRANSITORIAS = 3;
const tentativasPorPedido = new Map();
const STATUS_PAGOS_PARA_NFE = ['PAGO', 'ESTORNO_PARCIAL', 'PAGO_APOS_EXPIRACAO'];
const STATUS_TROCA_PARA_NFE = [
    'PAGO',
    'ESTORNO_PARCIAL',
    'PAGO_APOS_EXPIRACAO',
    'ENVIADO',
    'ENTREGUE',
    'EM_TROCA',
    'EM_SEPARACAO',
];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function extrairMensagemErro(error) {
    const apiDesc = error?.response?.data?.error?.description ||
        error?.response?.data?.error?.message ||
        error?.response?.data?.message;
    if (typeof apiDesc === 'string' && apiDesc.trim())
        return apiDesc.trim();
    if (typeof error?.message === 'string' && error.message.trim()) {
        return error.message.trim();
    }
    return 'Falha ao comunicar com o Bling/SEFAZ na emissão da NF-e.';
}
function notificarAtualizacaoFiscal(pedido) {
    if (!pedido)
        return;
    const fiscal = (0, notaFiscalController_1.formatarPedidoFiscal)(pedido);
    const payload = { pedidoId: pedido.id, ...fiscal };
    try {
        const io = (0, socket_1.getIO)();
        if (io) {
            if (pedido.userId) {
                io.to(`usuario_${pedido.userId}`).emit('notaFiscalAtualizada', payload);
            }
            io.emit('notaFiscalAtualizada', payload);
        }
    }
    catch (err) {
        console.warn('[Worker Fila NF-e] Falha ao notificar via Socket.IO:', err);
    }
}
async function processarFilaNfe() {
    if (filaEmExecucao)
        return;
    filaEmExecucao = true;
    try {
        while (true) {
            const proximo = await prisma_1.prisma.pedido.findFirst({
                where: {
                    nfeStatus: 'FILA',
                    OR: [
                        { status: { in: STATUS_PAGOS_PARA_NFE } },
                        {
                            AND: [
                                { status: { in: STATUS_TROCA_PARA_NFE } },
                                {
                                    OR: [
                                        { nfeStatus: 'PENDENTE_NOVA_EMISSAO_TROCA' },
                                        { historicoPedido: { some: { tipo: 'TROCA' } } },
                                    ],
                                },
                            ],
                        },
                    ],
                },
                orderBy: { updatedAt: 'asc' },
                include: {
                    itens: true,
                    endereco: true,
                    enderecoFiscal: true,
                    historicoPedido: {
                        where: { tipo: 'TROCA' },
                        take: 1,
                    },
                },
            });
            if (!proximo)
                break;
            if (proximo.nfeStatus === 'AUTORIZADA' && proximo.chaveAcessoNfe) {
                tentativasPorPedido.delete(proximo.id);
                continue;
            }
            const temTrocaNoHistorico = proximo.nfeStatus === 'PENDENTE_NOVA_EMISSAO_TROCA' ||
                (Array.isArray(proximo.historicoPedido) &&
                    proximo.historicoPedido.length > 0);
            const erroPreRequisito = (0, blingService_1.validarPreRequisitosFiscais)(proximo, {
                permitirPosEntregaTroca: temTrocaNoHistorico,
            });
            if (erroPreRequisito) {
                tentativasPorPedido.delete(proximo.id);
                console.warn(`[Worker Fila NF-e] Pedido #${proximo.numeroPedido} bloqueado na validação: ${erroPreRequisito}`);
                const bloqueado = await prisma_1.prisma.pedido.update({
                    where: { id: proximo.id },
                    data: {
                        nfeStatus: 'REJEITADA',
                        nfeErroMensagem: erroPreRequisito,
                    },
                });
                notificarAtualizacaoFiscal(bloqueado);
                await sleep(500);
                continue;
            }
            const reservou = await prisma_1.prisma.pedido.updateMany({
                where: {
                    id: proximo.id,
                    nfeStatus: 'FILA',
                },
                data: {
                    nfeStatus: 'PROCESSANDO',
                    nfeErroMensagem: null,
                },
            });
            if (reservou.count === 0) {
                continue;
            }
            const emProcessamento = await prisma_1.prisma.pedido.findUnique({
                where: { id: proximo.id },
            });
            notificarAtualizacaoFiscal(emProcessamento);
            console.log(`[Worker Fila NF-e] Processando emissão do pedido #${proximo.numeroPedido} (${proximo.id})...`);
            try {
                const resultado = await (0, blingService_1.emitirNfeDoPedido)(proximo.id);
                tentativasPorPedido.delete(proximo.id);
                notificarAtualizacaoFiscal(resultado.pedido);
                console.log(`[Worker Fila NF-e] Pedido #${proximo.numeroPedido} finalizado com status NF-e: ${resultado.pedido?.nfeStatus || 'OK'}`);
            }
            catch (err) {
                const mensagemErro = extrairMensagemErro(err);
                const transitorio = (0, blingService_1.isErroTransitorioBling)(err);
                const tentativaAtual = (tentativasPorPedido.get(proximo.id) || 0) + 1;
                console.error(`[Worker Fila NF-e] Falha no pedido #${proximo.numeroPedido} (tentativa ${tentativaAtual}): ${mensagemErro}`);
                const estadoAtual = await prisma_1.prisma.pedido.findUnique({
                    where: { id: proximo.id },
                });
                if (!estadoAtual) {
                    tentativasPorPedido.delete(proximo.id);
                    continue;
                }
                if (estadoAtual.nfeStatus === 'AUTORIZADA' && estadoAtual.chaveAcessoNfe) {
                    tentativasPorPedido.delete(proximo.id);
                    notificarAtualizacaoFiscal(estadoAtual);
                    continue;
                }
                if (transitorio && tentativaAtual < MAX_TENTATIVAS_TRANSITORIAS) {
                    tentativasPorPedido.set(proximo.id, tentativaAtual);
                    const recolocadoFila = await prisma_1.prisma.pedido.update({
                        where: { id: proximo.id },
                        data: {
                            nfeStatus: 'FILA',
                            nfeErroMensagem: `Tentativa ${tentativaAtual}/${MAX_TENTATIVAS_TRANSITORIAS} adiada por instabilidade temporária: ${mensagemErro}`,
                        },
                    });
                    notificarAtualizacaoFiscal(recolocadoFila);
                    await sleep(5000);
                }
                else {
                    tentativasPorPedido.delete(proximo.id);
                    const rejeitado = await prisma_1.prisma.pedido.update({
                        where: { id: proximo.id },
                        data: {
                            nfeStatus: 'REJEITADA',
                            nfeErroMensagem: mensagemErro,
                        },
                    });
                    notificarAtualizacaoFiscal(rejeitado);
                }
            }
            await sleep(1200);
        }
    }
    finally {
        filaEmExecucao = false;
    }
}
function iniciarWorkerFilaNfe() {
    if (workerIniciado)
        return;
    workerIniciado = true;
    console.log('[Worker Fila NF-e] Iniciado.');
    void processarFilaNfe();
    intervalId = setInterval(async () => {
        try {
            await processarFilaNfe();
            const pendentesSync = await prisma_1.prisma.pedido.findMany({
                where: {
                    nfeStatus: 'PROCESSANDO',
                    blingNfeId: { not: null },
                    OR: [
                        { status: { in: STATUS_PAGOS_PARA_NFE } },
                        { status: { in: STATUS_TROCA_PARA_NFE } },
                    ],
                },
                take: 5,
                orderBy: { updatedAt: 'asc' },
                select: { id: true, numeroPedido: true, blingNfeId: true },
            });
            for (const item of pendentesSync) {
                if (!item.blingNfeId)
                    continue;
                try {
                    const sincronizado = await (0, blingService_1.sincronizarNfeNoPedido)(item.id, item.blingNfeId);
                    notificarAtualizacaoFiscal(sincronizado);
                }
                catch (syncErr) {
                    console.warn(`[Worker Fila NF-e] Falha ao sincronizar pedido #${item.numeroPedido}:`, syncErr?.message || syncErr);
                }
                await sleep(800);
            }
        }
        catch (error) {
            console.error('[Worker Fila NF-e] Erro no ciclo periódico:', error);
        }
    }, 15000);
}
function pararWorkerFilaNfe() {
    if (intervalId) {
        clearInterval(intervalId);
        intervalId = null;
    }
    workerIniciado = false;
}
