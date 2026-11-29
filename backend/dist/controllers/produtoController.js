"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.produtoController = void 0;
exports.formatarProduto = formatarProduto;
const promises_1 = __importDefault(require("fs/promises"));
const path_1 = __importDefault(require("path"));
const prisma_1 = require("../lib/prisma");
const socket_1 = require("../socket"); // Ajuste o caminho relativo para onde está o seu arquivo socket.ts
const NCM_PADRAO = '61112000';
const ADMIN_PUBLIC_SELECT = {
    id: true,
    nome: true,
};
function normalizarNcm(rawNcm, fallback = NCM_PADRAO) {
    if (rawNcm === undefined || rawNcm === null || String(rawNcm).trim() === '') {
        return { valido: true, valor: fallback };
    }
    const limpo = String(rawNcm).replace(/\D/g, '').slice(0, 8);
    if (limpo.length !== 8) {
        return { valido: false, valor: limpo };
    }
    return { valido: true, valor: limpo };
}
function obterBaseUrl(req) {
    const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
    const isHttps = forwardedProto === 'https' || req.protocol === 'https' || process.env.NODE_ENV === 'production';
    const protocol = isHttps ? 'https' : req.protocol;
    return `${protocol}://${req.get('host')}`;
}
function obterSocketServer(req) {
    try {
        return req.io || (0, socket_1.getIO)();
    }
    catch {
        return req.io || null;
    }
}
async function removerArquivosUploads(urls) {
    const uploadsDir = path_1.default.resolve(process.cwd(), 'uploads');
    for (const url of urls) {
        if (!url)
            continue;
        try {
            const pathname = url.startsWith('http://') || url.startsWith('https://')
                ? new URL(url).pathname
                : url;
            const matchUpload = pathname.match(/\/uploads\/(.+)$/);
            if (!matchUpload)
                continue;
            const nomeArquivoSeguro = path_1.default.basename(matchUpload[1]);
            const caminhoArquivo = path_1.default.resolve(uploadsDir, nomeArquivoSeguro);
            if (!caminhoArquivo.startsWith(uploadsDir + path_1.default.sep))
                continue;
            await promises_1.default.unlink(caminhoArquivo);
        }
        catch (fileErr) {
            if (fileErr?.code !== 'ENOENT') {
                console.error('Erro ao remover arquivo de imagem:', url, fileErr);
            }
        }
    }
}
// Função auxiliar para calcular estoque ativo, percentual de desconto e vendas de forma padronizada
function formatarProduto(produto) {
    if (!produto)
        return null;
    const estoques = produto.estoques || [];
    const temEstoqueAtivo = estoques.length > 0 ? estoques.some((est) => est.ativo === true) : true;
    let percentualDesconto = 0;
    if (produto.temOferta && produto.precoPromocional && Number(produto.precoPromocional) > 0 && Number(produto.preco) > 0) {
        const precoNormal = Number(produto.preco);
        const precoPromo = Number(produto.precoPromocional);
        if (precoPromo < precoNormal) {
            percentualDesconto = Math.round(((precoNormal - precoPromo) / precoNormal) * 100);
        }
    }
    // Contagem padronizada das unidades vendidas em pedidos PAGO
    const itens = Array.isArray(produto.itemPedidos) ? produto.itemPedidos : [];
    const vendas = itens.reduce((acc, item) => acc + (Number(item.quantidade) || 0), 0);
    const { itemPedidos, ...produtoSemItens } = produto;
    return {
        ...produtoSemItens,
        ativoGeral: temEstoqueAtivo,
        percentualDesconto,
        vendas, // Propriedade enviada diretamente para o frontend
    };
}
exports.produtoController = {
    async criar(req, res) {
        try {
            const { nome, preco, descricao, categoryId, genero, ncm, tamanhos, coresMapeamentoImagens, isNovidade } = req.body;
            const arquivos = req.files || [];
            const rawAdminId = req.admin?.id ||
                req.admin?.adminId ||
                req.user?.id ||
                req.user?.adminId;
            const adminId = rawAdminId ? Number(rawAdminId) : null;
            if (!nome || preco === undefined || !categoryId) {
                return res.status(400).json({ message: 'Nome, preço e categoria são obrigatórios.' });
            }
            if (nome.length > 100) {
                return res.status(400).json({ message: 'O nome do produto não pode exceder 100 caracteres.' });
            }
            const precoNumerico = Number(preco);
            if (isNaN(precoNumerico) || precoNumerico <= 0) {
                return res.status(400).json({ message: 'O preço do produto deve ser maior que zero.' });
            }
            const ncmResultado = normalizarNcm(ncm, NCM_PADRAO);
            if (!ncmResultado.valido) {
                return res.status(400).json({ message: 'O código NCM deve conter exatamente 8 dígitos numéricos.' });
            }
            const categoriaExiste = await prisma_1.prisma.categoria.findUnique({
                where: { id: String(categoryId) },
            });
            if (!categoriaExiste) {
                return res.status(400).json({ message: 'A categoria informada não existe.' });
            }
            const tamanhosParsed = typeof tamanhos === 'string' ? JSON.parse(tamanhos) : tamanhos;
            if (!tamanhosParsed || !Array.isArray(tamanhosParsed) || tamanhosParsed.length === 0) {
                return res.status(400).json({ message: 'O produto deve conter pelo menos uma variação de cor e tamanho.' });
            }
            const isNovidadeBoolean = isNovidade === 'true' || isNovidade === true;
            const coresUnicasSet = new Set();
            tamanhosParsed.forEach((item) => {
                if (item.corId)
                    coresUnicasSet.add(String(item.corId));
            });
            const coresIdsArray = Array.from(coresUnicasSet);
            const baseUrl = obterBaseUrl(req);
            const imagensCreatePayload = [];
            for (const corId of coresIdsArray) {
                const keyFiles = `imagens_${corId}`;
                const arquivosDaCor = arquivos.filter((file) => file.fieldname === keyFiles);
                if (arquivosDaCor.length === 0) {
                    return res.status(400).json({ message: 'A cor selecionada precisa ter pelo menos 1 imagem obrigatória.' });
                }
                if (arquivosDaCor.length > 6) {
                    return res.status(400).json({ message: 'Cada cor pode ter no máximo 6 imagens.' });
                }
                arquivosDaCor.forEach((file, index) => {
                    imagensCreatePayload.push({
                        url: `${baseUrl}/uploads/${file.filename}`,
                        corId,
                        ordem: index,
                    });
                });
            }
            const novoProduto = await prisma_1.prisma.produto.create({
                data: {
                    nome,
                    preco: precoNumerico,
                    descricao: descricao || null,
                    categoryId: String(categoryId),
                    genero: genero || 'Unissex',
                    ncm: ncmResultado.valor,
                    isVisible: false,
                    isNovidade: isNovidadeBoolean,
                    criadoPorId: adminId,
                    atualizadoPorId: adminId,
                    estoques: {
                        create: tamanhosParsed.map((item) => ({
                            tamanhoId: String(item.tamanhoId),
                            corId: item.corId ? String(item.corId) : null,
                            estoque: Number(item.estoque || item.quantidade || 0),
                        })),
                    },
                    imagens: {
                        create: imagensCreatePayload,
                    },
                },
                include: {
                    categoria: true,
                    estoques: { include: { tamanho: true, cor: true } },
                    imagens: { include: { cor: true }, orderBy: { ordem: 'asc' } },
                    criadoPor: { select: ADMIN_PUBLIC_SELECT },
                    atualizadoPor: { select: ADMIN_PUBLIC_SELECT },
                },
            });
            if (adminId) {
                await prisma_1.prisma.logAtividade.create({
                    data: {
                        adminId,
                        acao: `Cadastrou o produto "${nome}" com imagens separadas por cor`,
                    },
                });
            }
            const produtoFormatado = formatarProduto(novoProduto);
            const io = obterSocketServer(req);
            if (io) {
                io.emit('produtoAtualizado', produtoFormatado);
                io.emit('produto-atualizado', produtoFormatado);
            }
            return res.status(201).json(produtoFormatado);
        }
        catch (error) {
            console.error('Erro ao criar produto:', error);
            return res.status(500).json({ message: 'Erro interno ao cadastrar produto.' });
        }
    },
    async listar(req, res) {
        try {
            const produtos = await prisma_1.prisma.produto.findMany({
                include: {
                    categoria: true,
                    imagens: {
                        include: { cor: true },
                    },
                    estoques: {
                        include: {
                            tamanho: true,
                            cor: true,
                        },
                    },
                    criadoPor: { select: ADMIN_PUBLIC_SELECT },
                    atualizadoPor: { select: ADMIN_PUBLIC_SELECT },
                    itemPedidos: {
                        where: {
                            pedido: {
                                status: 'PAGO',
                            },
                        },
                        select: {
                            quantidade: true,
                        },
                    },
                },
                orderBy: {
                    createdAt: 'desc',
                },
            });
            const produtosComStatus = produtos.map(formatarProduto);
            return res.status(200).json(produtosComStatus);
        }
        catch (error) {
            console.error('Erro ao listar produtos:', error);
            return res.status(500).json({ message: 'Erro interno ao buscar produtos.' });
        }
    },
    async buscarPorId(req, res) {
        try {
            const id = Array.isArray(req.params.id) ? req.params.id[0] : String(req.params.id);
            if (!id) {
                return res.status(400).json({ message: 'ID do produto não informado.' });
            }
            const produto = await prisma_1.prisma.produto.findUnique({
                where: { id },
                include: {
                    categoria: true,
                    imagens: {
                        include: { cor: true },
                    },
                    estoques: {
                        include: {
                            tamanho: true,
                            cor: true,
                        },
                    },
                    criadoPor: { select: ADMIN_PUBLIC_SELECT },
                    atualizadoPor: { select: ADMIN_PUBLIC_SELECT },
                    itemPedidos: {
                        where: {
                            pedido: {
                                status: 'PAGO',
                            },
                        },
                        select: {
                            quantidade: true,
                        },
                    },
                },
            });
            if (!produto) {
                return res.status(404).json({ message: 'Produto não encontrado.' });
            }
            const produtoComStatus = formatarProduto(produto);
            return res.status(200).json(produtoComStatus);
        }
        catch (error) {
            console.error('Erro ao buscar produto por ID:', error);
            return res.status(500).json({ message: 'Erro interno ao buscar produto.' });
        }
    },
    async atualizar(req, res) {
        try {
            const id = Array.isArray(req.params.id) ? req.params.id[0] : String(req.params.id);
            const { nome, preco, descricao, categoryId, genero, ncm, tamanhos, coresMapeamentoImagens, isVisible, isNovidade } = req.body;
            const arquivos = req.files || [];
            const rawAdminId = req.admin?.id ||
                req.admin?.adminId ||
                req.user?.id ||
                req.user?.adminId;
            const adminId = rawAdminId ? Number(rawAdminId) : null;
            if (!id) {
                return res.status(400).json({ message: 'ID do produto não informado.' });
            }
            const produtoExistente = await prisma_1.prisma.produto.findUnique({
                where: { id },
                include: { imagens: true, estoques: true, categoria: true },
            });
            if (!produtoExistente) {
                return res.status(404).json({ message: 'Produto não encontrado.' });
            }
            if (!nome || preco === undefined || !categoryId) {
                return res.status(400).json({ message: 'Nome, preço e categoria são obrigatórios.' });
            }
            const precoNumerico = Number(preco);
            if (isNaN(precoNumerico) || precoNumerico <= 0) {
                return res.status(400).json({ message: 'O preço do produto deve ser maior que zero.' });
            }
            const ncmResultado = normalizarNcm(ncm, produtoExistente.ncm || NCM_PADRAO);
            if (!ncmResultado.valido) {
                return res.status(400).json({ message: 'O código NCM deve conter exatamente 8 dígitos numéricos.' });
            }
            const tamanhosParsed = typeof tamanhos === 'string' ? JSON.parse(tamanhos) : tamanhos;
            if (!tamanhosParsed || !Array.isArray(tamanhosParsed) || tamanhosParsed.length === 0) {
                return res.status(400).json({ message: 'O produto deve conter pelo menos uma variação válida.' });
            }
            const coresUnicasSet = new Set();
            tamanhosParsed.forEach((item) => {
                if (item.corId)
                    coresUnicasSet.add(String(item.corId));
            });
            const coresIdsArray = Array.from(coresUnicasSet);
            const imagensMantidasParsed = typeof coresMapeamentoImagens === 'string'
                ? JSON.parse(coresMapeamentoImagens)
                : coresMapeamentoImagens || {};
            const baseUrl = obterBaseUrl(req);
            const novasImagensCreatePayload = [];
            for (const corId of coresIdsArray) {
                const keyFiles = `imagens_${corId}`;
                const arquivosDaCor = arquivos.filter((file) => file.fieldname === keyFiles);
                const mantidasDaCor = imagensMantidasParsed[corId] || [];
                let ordemGlobalCor = 0;
                mantidasDaCor.forEach((urlMantida) => {
                    novasImagensCreatePayload.push({
                        url: urlMantida,
                        corId,
                        ordem: ordemGlobalCor++,
                    });
                });
                arquivosDaCor.forEach((file) => {
                    novasImagensCreatePayload.push({
                        url: `${baseUrl}/uploads/${file.filename}`,
                        corId,
                        ordem: ordemGlobalCor++,
                    });
                });
                const totalImagensCor = novasImagensCreatePayload.filter((img) => img.corId === corId).length;
                if (totalImagensCor === 0) {
                    return res.status(400).json({ message: 'A cor selecionada precisa ter pelo menos 1 imagem obrigatória.' });
                }
                if (totalImagensCor > 6) {
                    return res.status(400).json({ message: 'Cada cor pode ter no máximo 6 imagens.' });
                }
            }
            const isVisibleParsed = isVisible !== undefined ? isVisible === 'true' || isVisible === true : produtoExistente.isVisible;
            const isNovidadeParsed = isNovidade !== undefined ? isNovidade === 'true' || isNovidade === true : produtoExistente.isNovidade;
            const produtoAtualizado = await prisma_1.prisma.$transaction(async (tx) => {
                await tx.produtoImagem.deleteMany({
                    where: { produtoId: id },
                });
                await tx.produtoEstoque.deleteMany({
                    where: { produtoId: id },
                });
                return await tx.produto.update({
                    where: { id },
                    data: {
                        nome,
                        preco: precoNumerico,
                        descricao: descricao || null,
                        categoryId: String(categoryId),
                        genero: genero || produtoExistente.genero || 'Unissex',
                        ncm: ncmResultado.valor,
                        isVisible: isVisibleParsed,
                        isNovidade: isNovidadeParsed,
                        atualizadoPorId: adminId,
                        estoques: {
                            create: tamanhosParsed.map((item) => ({
                                tamanhoId: String(item.tamanhoId),
                                corId: item.corId ? String(item.corId) : null,
                                estoque: Number(item.estoque || item.quantidade || 0),
                            })),
                        },
                        imagens: {
                            create: novasImagensCreatePayload,
                        },
                    },
                    include: {
                        categoria: true,
                        estoques: { include: { tamanho: true, cor: true } },
                        imagens: { include: { cor: true }, orderBy: { ordem: 'asc' } },
                        criadoPor: { select: ADMIN_PUBLIC_SELECT },
                        atualizadoPor: { select: ADMIN_PUBLIC_SELECT },
                        itemPedidos: {
                            where: {
                                pedido: { status: 'PAGO' },
                            },
                            select: { quantidade: true },
                        },
                    },
                });
            });
            if (adminId) {
                await prisma_1.prisma.logAtividade.create({
                    data: {
                        adminId,
                        acao: `Atualizou o produto "${nome}" com novas cores/estoques e ordenação de imagens`,
                    },
                });
            }
            const produtoFormatado = formatarProduto(produtoAtualizado);
            const io = obterSocketServer(req);
            if (io) {
                io.emit('produtoAtualizado', produtoFormatado);
                io.emit('produto-atualizado', produtoFormatado);
            }
            return res.status(200).json(produtoFormatado);
        }
        catch (error) {
            console.error('Erro ao atualizar produto:', error);
            return res.status(500).json({ message: 'Erro interno ao atualizar produto.' });
        }
    },
    async configurarOferta(req, res) {
        try {
            const id = String(req.params.id);
            const { discountType, promoValue } = req.body;
            const produto = await prisma_1.prisma.produto.findUnique({
                where: { id },
            });
            if (!produto) {
                return res.status(404).json({ message: 'Produto não encontrado.' });
            }
            const precoOriginal = Number(produto.preco);
            let precoPromocional = 0;
            if (discountType === 'percentual') {
                const percentual = Number(promoValue);
                if (isNaN(percentual) || percentual < 0 || percentual > 100) {
                    return res.status(400).json({ message: 'Percentual de desconto inválido.' });
                }
                precoPromocional = precoOriginal * (1 - percentual / 100);
            }
            else if (discountType === 'fixo') {
                precoPromocional = Number(promoValue);
                if (isNaN(precoPromocional) || precoPromocional < 0 || precoPromocional >= precoOriginal) {
                    return res.status(400).json({ message: 'Preço promocional fixo inválido.' });
                }
            }
            else {
                return res.status(400).json({ message: 'Tipo de desconto inválido.' });
            }
            const produtoAtualizado = await prisma_1.prisma.produto.update({
                where: { id },
                data: {
                    temOferta: true,
                    precoPromocional: precoPromocional.toFixed(2),
                },
                include: {
                    categoria: true,
                    imagens: true,
                    estoques: {
                        include: {
                            tamanho: true,
                            cor: true,
                        },
                    },
                    itemPedidos: {
                        where: {
                            pedido: { status: 'PAGO' },
                        },
                        select: { quantidade: true },
                    },
                },
            });
            const produtoComDesconto = formatarProduto(produtoAtualizado);
            const io = obterSocketServer(req);
            if (io) {
                io.emit('produtoAtualizado', produtoComDesconto);
                io.emit('produto-atualizado', produtoComDesconto);
            }
            return res.status(200).json({
                message: 'Oferta configurada com sucesso!',
                produto: produtoComDesconto,
            });
        }
        catch (error) {
            console.error('Erro ao configurar oferta:', error);
            return res.status(500).json({ message: 'Erro interno ao salvar oferta.' });
        }
    },
    async atualizarVisibilidade(req, res) {
        try {
            const id = Array.isArray(req.params.id) ? req.params.id[0] : String(req.params.id);
            const { isVisible } = req.body;
            if (!id) {
                return res.status(400).json({ message: 'ID do produto não informado.' });
            }
            const produtoAtualizado = await prisma_1.prisma.produto.update({
                where: { id },
                data: {
                    isVisible: Boolean(isVisible),
                },
                include: {
                    categoria: true,
                    estoques: { include: { tamanho: true, cor: true } },
                    imagens: { include: { cor: true } },
                    criadoPor: { select: ADMIN_PUBLIC_SELECT },
                    atualizadoPor: { select: ADMIN_PUBLIC_SELECT },
                    itemPedidos: {
                        where: {
                            pedido: { status: 'PAGO' },
                        },
                        select: { quantidade: true },
                    },
                },
            });
            const produtoFormatado = formatarProduto(produtoAtualizado);
            const io = obterSocketServer(req);
            if (io) {
                io.emit('produtoAtualizado', produtoFormatado);
                io.emit('produto-atualizado', produtoFormatado);
            }
            return res.status(200).json({
                message: 'Visibilidade atualizada com sucesso!',
                produto: produtoFormatado,
            });
        }
        catch (error) {
            console.error('Erro ao atualizar visibilidade:', error);
            return res.status(500).json({ message: 'Erro interno ao atualizar visibilidade.' });
        }
    },
    async excluir(req, res) {
        try {
            const id = Array.isArray(req.params.id) ? req.params.id[0] : String(req.params.id);
            if (!id) {
                return res.status(400).json({ message: 'ID do produto não informado.' });
            }
            const produtoExiste = await prisma_1.prisma.produto.findUnique({
                where: { id },
                include: {
                    estoques: true,
                    imagens: true,
                },
            });
            if (!produtoExiste) {
                return res.status(404).json({ message: 'Produto não encontrado.' });
            }
            const movimentacoesCount = await prisma_1.prisma.movimentacaoEstoque.count({
                where: { produtoId: id },
            });
            const io = obterSocketServer(req);
            if (movimentacoesCount === 0) {
                await prisma_1.prisma.produto.delete({
                    where: { id },
                });
                await removerArquivosUploads((produtoExiste.imagens || []).map((img) => img.url));
                if (io) {
                    io.emit('produtoExcluido', { id });
                    io.emit('produto-excluido', { id });
                }
                return res.status(200).json({ message: 'Produto excluído permanentemente com sucesso.' });
            }
            else {
                const produtoInativado = await prisma_1.prisma.produto.update({
                    where: { id },
                    data: {
                        ativo: false,
                        isVisible: false,
                    },
                    include: {
                        categoria: true,
                        imagens: { include: { cor: true } },
                        estoques: { include: { tamanho: true, cor: true } },
                        criadoPor: { select: ADMIN_PUBLIC_SELECT },
                        atualizadoPor: { select: ADMIN_PUBLIC_SELECT },
                        itemPedidos: {
                            where: {
                                pedido: { status: 'PAGO' },
                            },
                            select: { quantidade: true },
                        },
                    },
                });
                const produtoFormatado = formatarProduto(produtoInativado);
                if (io) {
                    io.emit('produtoAtualizado', produtoFormatado);
                    io.emit('produto-atualizado', produtoFormatado);
                }
                return res.status(200).json({
                    message: 'O produto possui histórico de movimentações e foi desativado com sucesso.',
                    produto: produtoFormatado,
                });
            }
        }
        catch (error) {
            console.error('Erro ao excluir produto:', error);
            return res.status(500).json({ message: 'Erro interno ao processar a exclusão do produto.' });
        }
    },
    async reativar(req, res) {
        try {
            const id = Array.isArray(req.params.id) ? req.params.id[0] : String(req.params.id);
            if (!id) {
                return res.status(400).json({ message: 'ID do produto não informado.' });
            }
            const produtoReativado = await prisma_1.prisma.produto.update({
                where: { id },
                data: {
                    ativo: true,
                    isVisible: true,
                },
                include: {
                    categoria: true,
                    imagens: { include: { cor: true } },
                    estoques: { include: { tamanho: true, cor: true } },
                    criadoPor: { select: ADMIN_PUBLIC_SELECT },
                    atualizadoPor: { select: ADMIN_PUBLIC_SELECT },
                    itemPedidos: {
                        where: {
                            pedido: { status: 'PAGO' },
                        },
                        select: { quantidade: true },
                    },
                },
            });
            const produtoFormatado = formatarProduto(produtoReativado);
            const io = obterSocketServer(req);
            if (io) {
                io.emit('produtoAtualizado', produtoFormatado);
                io.emit('produto-atualizado', produtoFormatado);
            }
            return res.status(200).json({
                message: 'Produto reativado com sucesso!',
                produto: produtoFormatado,
            });
        }
        catch (error) {
            console.error('Erro ao reativar produto:', error);
            return res.status(500).json({ message: 'Erro interno ao reativar produto.' });
        }
    },
};
