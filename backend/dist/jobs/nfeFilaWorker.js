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
    const io = (0, socket_1.getIO)();
    if (io) {
        if (pedido.userId) {
            io.to(`usuario_${pedido.userId}`).emit('notaFiscalAtualizada', payload);
        }
        io.emit('notaFiscalAtualizada', payload);
    }
}
async function processarFilaNfe() {
    if (filaEmExecucao)
        return;
    filaEmExecucao = true;
    try {
        while (true) {
            const proximo = await prisma_1.prisma.pedido.findFirst({
                where: { nfeStatus: 'FILA' },
                orderBy: { updatedAt: 'asc' },
                include: {
                    itens: true,
                    endereco: true,
                    enderecoFiscal: true,
                },
            });
            if (!proximo)
                break;
            if (proximo.nfeStatus === 'AUTORIZADA' && proximo.chaveAcessoNfe) {
                tentativasPorPedido.delete(proximo.id);
                continue;
            }
            const erroPreRequisito = (0, blingService_1.validarPreRequisitosFiscais)(proximo);
            if (erroPreRequisito) {
                tentativasPorPedido.delete(proximo.id);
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
            try {
                const resultado = await (0, blingService_1.emitirNfeDoPedido)(proximo.id);
                tentativasPorPedido.delete(proximo.id);
                notificarAtualizacaoFiscal(resultado.pedido);
            }
            catch (err) {
                const mensagemErro = extrairMensagemErro(err);
                const transitorio = (0, blingService_1.isErroTransitorioBling)(err);
                const tentativaAtual = (tentativasPorPedido.get(proximo.id) || 0) + 1;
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
                    const estadoAtual = await prisma_1.prisma.pedido.findUnique({
                        where: { id: proximo.id },
                    });
                    if (estadoAtual && !(estadoAtual.nfeStatus === 'AUTORIZADA' && estadoAtual.chaveAcessoNfe)) {
                        const rejeitado = await prisma_1.prisma.pedido.update({
                            where: { id: proximo.id },
                            data: {
                                nfeStatus: 'REJEITADA',
                                nfeErroMensagem: mensagemErro,
                            },
                        });
                        notificarAtualizacaoFiscal(rejeitado);
                    }
                    else {
                        notificarAtualizacaoFiscal(estadoAtual);
                    }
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
                },
                take: 5,
                orderBy: { updatedAt: 'asc' },
                select: { id: true, blingNfeId: true },
            });
            for (const item of pendentesSync) {
                if (item.blingNfeId) {
                    const sincronizado = await (0, blingService_1.sincronizarNfeNoPedido)(item.id, item.blingNfeId);
                    notificarAtualizacaoFiscal(sincronizado);
                    await sleep(800);
                }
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
