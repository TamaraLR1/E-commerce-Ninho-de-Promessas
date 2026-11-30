import React, { useState, useEffect, useMemo } from 'react';
import ioClient from 'socket.io-client';
import styles from './AdminDashboard.module.css';
import { BarChart, Bar, LineChart, Line, PieChart, Pie, Cell, XAxis, YAxis, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import { CupomManager } from './cupons/CupomManager';
import { RelatorioVendas } from './components/relatorios/RelatorioVendas';
import { ClienteFichaModal, type ClienteResumoCrm } from './components/ClienteFichaModal/ClienteFichaModal';
import { VendaBalcaoModal } from './components/VendaBalcaoModal/VendaBalcaoModal';
import { PosVendaPedidoBox } from './components/PosVendaPedidoBox/PosVendaPedidoBox';
import { triggerAdminSessionExpired } from '../../App';

const NCM_PADRAO = '61112000';

const OPCOES_NCM: Array<{ codigo: string; descricao: string; quandoUsar: string }> = [
  {
    codigo: '61112000',
    descricao: 'Vestuário de bebê em malha de algodão (bodies, macacões, conjuntos)',
    quandoUsar: 'Padrão principal: Bodies, macacões, mijões/culotes, camisetas, shorts, calças e vestidos para bebês em meia malha, canelado ou cotton de algodão.',
  },
  {
    codigo: '61113000',
    descricao: 'Vestuário de bebê em malha de fibras sintéticas (poliéster/outros)',
    quandoUsar: 'Peças de bebê em que predominar poliéster ou outra fibra sintética em vez de algodão.',
  },
  {
    codigo: '62092000',
    descricao: 'Vestuário de bebê em tecido plano de algodão (não malha)',
    quandoUsar: 'Peças de bebê em tecido plano (ex.: tricoline, cambraia, sarja, jeans de algodão — que não estica como malha).',
  },
  {
    codigo: '61091000',
    descricao: 'Camisetas (T-shirts) de malha de algodão (infantil maior)',
    quandoUsar: 'Camisetas ou regatas em malha de algodão em tamanhos maiores (acima de bebê).',
  },
  {
    codigo: '61046200',
    descricao: 'Calças, bermudas e shorts de malha de algodão (infantil maior)',
    quandoUsar: 'Calças, shorts ou bermudas em malha de algodão em tamanhos maiores (acima de bebê).',
  },
  {
    codigo: '61044200',
    descricao: 'Vestidos de malha de algodão (infantil maior)',
    quandoUsar: 'Vestidos em malha de algodão em tamanhos maiores (acima de bebê).',
  },
  {
    codigo: '61142000',
    descricao: 'Outros vestuários de malha de algodão (ex.: macacões/conjuntos)',
    quandoUsar: 'Outras peças de vestuário de malha de algodão que não se encaixam nos itens específicos anteriores.',
  },
  {
    codigo: '64059000',
    descricao: 'Outros calçados (ex.: sapatinhos/pantufas infantis)',
    quandoUsar: 'Sapatinhos, pantufas ou calçados infantis fora das demais posições de calçados.',
  },
  {
    codigo: '42022220',
    descricao: 'Bolsas / mochilas de matéria têxtil (ex.: bolsas maternidade)',
    quandoUsar: 'Bolsas maternidade, mochilas ou necessaires de matéria têxtil.',
  },
];

interface ProductMaster {
  id: string;
  name: string;
  category: string;
  gender?: string;
  ncm?: string;
  description: string;
  images: string[];
  rawImages?: any[];
  originalPrice: number;
  isVisible: boolean;
  hasOffer: boolean;
  offerPrice: number;
  sizes: string[];
  colors: any[];
  rawSizes?: {
    id?: string;
    tamanhoId: string;
    corId?: string;
    estoque?: number;
    ativo?: boolean;
    tamanho?: { id?: string; nome: string; ativo?: boolean; ordem?: number };
    cor?: { id?: string; nome: string; hex?: string; ativo?: boolean };
  }[];
  rawColors?: { corId: string; id?: string; cor?: { nome: string }; nome?: string }[];
  ativo?: boolean | number;
  criadoPor?: { nome: string };
  atualizadoPor?: { nome: string };
  isNovidade?: boolean;
}

interface StockMovement {
  id: string;
  productId: string;
  colorName: string;
  size: string;
  type: 'ENTRADA' | 'SAIDA';
  quantity: number;
  reason: string;
  date: string;
  admin?: { nome: string };
}

interface Categoria {
  id: string;
  nome: string;
  slug: string;
  ativo?: boolean;
}

interface Tamanho {
  id: string;
  nome: string;
  slug: string;
  ordem?: number;
  ativo?: boolean;
}

interface Cor {
  id: string;
  nome: string;
  slug: string;
  hex?: string;
  ativo?: boolean;
}

interface MotivoEstoque {
  id: string;
  nome: string;
  tipo: 'ENTRADA' | 'SAIDA';
  ativo?: boolean;
}

interface LogAtividade {
  id: string;
  acao: string;
  data: string;
  admin: { nome: string };
}

interface ItemPedido {
  id: string;
  produtoId?: string;
  corId?: string;
  tamanhoId?: string;
  nomeProduto?: string;
  produtoNome?: string;
  corNome?: string;
  tamanho?: string;
  tamanhoNome?: string;
  quantidade: number;
  precoUnitario: number;
  imagemUrl?: string;
}

interface EnderecoEntrega {
  id?: string;
  logradouro?: string;
  rua?: string;
  numero?: string;
  complemento?: string;
  bairro?: string;
  cidade?: string;
  uf?: string;
  estado?: string;
  cep?: string;
}

interface Pedido {
  id: string;
  userId?: string | null;
  codigoPedido?: string;
  tipoFaturamento?: 'PF' | 'PJ' | null;
  clienteNome: string;
  clienteNomeFantasia?: string | null;
  clienteEmail: string;
  clienteTelefone?: string;
  clienteFone?: string;
  cpf?: string;
  clienteCpf?: string;
  clienteIndicadorIE?: string | null;
  clienteInscricaoEstadual?: string | null;
  status:
    | 'PENDENTE'
    | 'PAGO'
    | 'ESTORNO_PARCIAL'
    | 'EM_SEPARACAO'
    | 'ENVIADO'
    | 'ENTREGUE'
    | 'CANCELADO'
    | 'PAGO_APOS_EXPIRACAO';
  total?: number;
  valorTotal?: number;
  freteValor?: number;
  valorFrete?: number;
  metodoPagamento?: string;
  mpPaymentId?: string | null;
  pagamentoId?: string | null;
  valorEstornado?: number | null;
  motivoCancelamento?: string | null;
  servicoFrete?: string;
  rastreioCodigo?: string;
  codigoRastreio?: string;
  dataCriacao?: string;
  createdAt?: string;
  pesoTotal?: number;
  alturaCaixa?: number;
  larguraCaixa?: number;
  comprimentoCaixa?: number;

  // Dados fiscais / NF-e (Bling)
  blingNfeId?: string | number | null;
  nfeNumero?: string | null;
  nfeSerie?: string | null;
  chaveAcessoNfe?: string | null;
  nfeStatus?: string | null;
  nfeLinkDanfe?: string | null;
  nfeLinkXml?: string | null;
  nfeErroMensagem?: string | null;
  temNfeAutorizada?: boolean;

  enderecoEntrega?: EnderecoEntrega;
  endereco?: EnderecoEntrega;
  enderecoFiscal?: EnderecoEntrega | null;
  itens: ItemPedido[];
  isEditingRastreio?: boolean;
  historicoStatus?: Array<{
    id?: string;
    status: string;
    data: string;
    observacao?: string;
  }>;
}

interface VerificacaoMpResultado {
  paymentId: string;
  status: string;
  statusDetail?: string;
  transactionAmount: number;
  dateApproved?: string | null;
  paymentMethodId?: string;
  installments?: number;
  confirmado: boolean;
}

interface ItemChecagemEstoque {
  itemId?: string;
  produtoId?: string;
  nomeProduto: string;
  corNome?: string;
  tamanho?: string;
  quantidadePedida: number;
  estoqueAtual: number;
  disponivel: boolean;
  faltante: number;
}

interface ChecagemEstoqueResultado {
  estoqueCompleto: boolean;
  itens: ItemChecagemEstoque[];
}

interface ColorSizeConfig {
  corId: string;
  tamanhosIds: string[];
  estoques?: { [tamanhoId: string]: string };
}

interface DashboardData {
  cards: {
    totalProdutosAtivos: number;
    quantidadeFisicaTotal: number;
    entradasNoMes: number;
    saidasNoMes: number;
  };
  historicoMensal: Array<{
    dia: string;
    entradas: number;
    saidas: number;
  }>;
  volumePorMes: Array<{
    mes: string;
    entradas: number;
    saidas: number;
  }>;
  distribuicaoCategorias: Array<{
    name: string;
    value: number;
  }>;
  produtosCriticos: Array<{
    nome: string;
    estoque: number;
  }>;
  saidasPorMotivo: Array<{
    motivo: string;
    quantidade: number;
  }>;
  ultimasMovimentacoes: Array<{
    id: string;
    corNome: string;
    tamanho: string;
    tipo: 'ENTRADA' | 'SAIDA';
    quantidade: number;
    data: string;
    produto?: { nome: string; name?: string };
    motivo?: { nome: string };
    admin?: { nome: string };
  }>;
}

class AdminSessionExpiredError extends Error {
  constructor() {
    super('Sessão administrativa expirada.');
    this.name = 'AdminSessionExpiredError';
  }
}

async function adminFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const response = await fetch(input, {
    ...init,
    credentials: 'include',
  });

  if (response.status === 401) {
    triggerAdminSessionExpired();
    throw new AdminSessionExpiredError();
  }

  return response;
}

export const AdminDashboard: React.FC = () => {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<
    | 'dashboard'
    | 'relatorio-vendas'
    | 'clientes'
    | 'cadastro'
    | 'lista'
    | 'oferta'
    | 'estoque'
    | 'historico-estoque'
    | 'pedidos'
    | 'categorias'
    | 'tamanhos'
    | 'cores'
    | 'motivos'
    | 'logs'
    | 'cupons'
  >('dashboard');

  const [products, setProducts] = useState<ProductMaster[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [motivosEstoqueList, setMotivosEstoqueList] = useState<MotivoEstoque[]>([]);
  const [dashboardData, setDashboardData] = useState<DashboardData | null>(null);
  const [dashboardLoading, setDashboardLoading] = useState(false);

  // Estado Clientes CRM e Ficha do Cliente
  const [clientesCrmList, setClientesCrmList] = useState<ClienteResumoCrm[]>([]);
  const [clientesLoading, setClientesLoading] = useState(false);
  const [clienteSearchQuery, setClienteSearchQuery] = useState('');
  const [clienteTipoFilter, setClienteTipoFilter] = useState<'todos' | 'PF' | 'PJ'>('todos');
  const [clienteStatusFilter, setClienteStatusFilter] = useState<'todos' | 'ativos' | 'inativos'>('todos');
  const [fichaClienteId, setFichaClienteId] = useState<number | null>(null);
  const [fichaModalOpen, setFichaModalOpen] = useState(false);

  // Estado Modal Venda Balcão / WhatsApp
  const [vendaBalcaoOpen, setVendaBalcaoOpen] = useState(false);

  const [pedidosList, setPedidosList] = useState<Pedido[]>([]);
  const [pedidosLoading, setPedidosLoading] = useState(false);
  const [pedidoSearchQuery, setPedidoSearchQuery] = useState('');
  const [pedidoStatusFilter, setPedidoStatusFilter] = useState<string>('todos');
  const [selectedOrderDetails, setSelectedOrderDetails] = useState<Pedido | null>(null);
  const [emitindoNfeId, setEmitindoNfeId] = useState<string | null>(null);
  const [sincronizandoNfeId, setSincronizandoNfeId] = useState<string | null>(null);
  const [pedidosSelecionados, setPedidosSelecionados] = useState<string[]>([]);
  const [emitindoLote, setEmitindoLote] = useState(false);
  const [socketInstance, setSocketInstance] = useState<ReturnType<typeof ioClient> | null>(null);
  const [logsList, setLogsList] = useState<LogAtividade[]>([]);
  const [logSearchQuery, setLogSearchQuery] = useState('');

  // Estados Bloco 3 — Tarefa 5 (Cancelamento com Estorno no Mercado Pago)
  const [cancelRefundModalOpen, setCancelRefundModalOpen] = useState(false);
  const [pedidoParaCancelar, setPedidoParaCancelar] = useState<Pedido | null>(null);
  const [tipoEstorno, setTipoEstorno] = useState<'TOTAL' | 'PARCIAL'>('TOTAL');
  const [valorEstornoParcial, setValorEstornoParcial] = useState<string>('');
  const [motivoCancelamentoInput, setMotivoCancelamentoInput] = useState<string>('');
  const [devolverAoEstoque, setDevolverAoEstoque] = useState<boolean>(false);
  const [processandoEstorno, setProcessandoEstorno] = useState<boolean>(false);

  // Estados Bloco 3 — Tarefa 7 (Pagamento Aprovado Após 48h)
  const [verificandoMpLoading, setVerificandoMpLoading] = useState<boolean>(false);
  const [resultadoVerificacaoMp, setResultadoVerificacaoMp] = useState<VerificacaoMpResultado | null>(null);
  const [checandoEstoqueLoading, setChecandoEstoqueLoading] = useState<boolean>(false);
  const [resultadoChecagemEstoque, setResultadoChecagemEstoque] = useState<ChecagemEstoqueResultado | null>(null);
  const [confirmandoLiberacaoLoading, setConfirmandoLiberacaoLoading] = useState<boolean>(false);
  const [modoAjusteItensPedido, setModoAjusteItensPedido] = useState<boolean>(false);
  const [quantidadesAjustadas, setQuantidadesAjustadas] = useState<{ [itemId: string]: number }>({});
  const [motivoAjustePedido, setMotivoAjustePedido] = useState<string>('');
  const [salvandoAjustePedido, setSalvandoAjustePedido] = useState<boolean>(false);

  const [adminUser, setAdminUser] = useState<{ nome: string; email: string } | null>(null);

  const [searchTerm, setSearchTerm] = useState('');
  const [stockSearchQuery, setStockSearchQuery] = useState('');
  const [historySearchQuery, setHistorySearchQuery] = useState('');
  const [stockFilter, setStockFilter] = useState<'todos' | 'esgotado' | 'baixo'>('todos');
  const [statusFilter, setStatusFilter] = useState<'todos' | 'ativos' | 'desativados'>('todos');
  const [genderFilter, setGenderFilter] = useState<string>('todos');
  const [novidadeFilter, setNovidadeFilter] = useState<string>('todos');
  const [sortBy, setSortBy] = useState<'nome-asc' | 'nome-desc' | 'preco-asc' | 'preco-desc' | 'estoque-desc' | 'estoque-asc'>('nome-asc');

  const [selectedProductDetails, setSelectedProductDetails] = useState<ProductMaster | null>(null);
  const [selectedColorForDetails, setSelectedColorForDetails] = useState<string | null>(null);
  const [activeImageIndex, setActiveImageIndex] = useState<number>(0);

  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [newCategoryId, setNewCategoryId] = useState('');
  const [newGender, setNewGender] = useState<string>('Unissex');
  const [newNcm, setNewNcm] = useState<string>(NCM_PADRAO);
  const [showNcmInfoModal, setShowNcmInfoModal] = useState<boolean>(false);
  const [newDesc, setNewDesc] = useState('');
  const [newPrice, setNewPrice] = useState('');
  const [newIsNovidade, setNewIsNovidade] = useState<boolean>(false);

  const [colorImages, setColorImages] = useState<{ [corId: string]: Array<{ type: 'file' | 'url'; file?: File; url: string }> }>({});

  const [selectedColors, setSelectedColors] = useState<string[]>([]);
  const [colorSizeConfigs, setColorSizeConfigs] = useState<ColorSizeConfig[]>([]);

  const [categoriasList, setCategoriasList] = useState<Categoria[]>([]);
  const [novaCategoriaNome, setNovaCategoriaNome] = useState('');
  const [categoriaLoading, setCategoriaLoading] = useState(false);
  const [categoriaError, setCategoriaError] = useState('');
  const [editingCategoriaId, setEditingCategoriaId] = useState<string | null>(null);

  const [tamanhosList, setTamanhosList] = useState<Tamanho[]>([]);
  const [novoTamanhoNome, setNovoTamanhoNome] = useState('');
  const [novoTamanhoOrdem, setNovoTamanhoOrdem] = useState('0');
  const [tamanhoLoading, setTamanhoLoading] = useState(false);
  const [tamanhoError, setTamanhoError] = useState('');
  const [editingTamanhoId, setEditingTamanhoId] = useState<string | null>(null);

  const [coresList, setCoresList] = useState<Cor[]>([]);
  const [novaCorNome, setNovaCorNome] = useState('');
  const [novaCorHex, setNovaCorHex] = useState('#000000');
  const [corLoading, setCorLoading] = useState(false);
  const [corError, setCorError] = useState('');
  const [editingCorId, setEditingCorId] = useState<string | null>(null);

  const [novoMotivoNome, setNovoMotivoNome] = useState('');
  const [novoMotivoTipo, setNovoMotivoTipo] = useState<'ENTRADA' | 'SAIDA'>('ENTRADA');
  const [motivoLoading, setMotivoLoading] = useState(false);
  const [motivoError, setMotivoError] = useState('');
  const [editingMotivoId, setEditingMotivoId] = useState<string | null>(null);

  const [searchOfferId, setSearchOfferId] = useState('');
  const [promoValue, setPromoValue] = useState<string>('');
  const [discountType, setDiscountType] = useState<'percentual' | 'fixo'>('percentual');

  const [stockInputValues, setStockInputValues] = useState<{ [key: string]: string }>({});
  const [loadingMovimentacao, setLoadingMovimentacao] = useState<{ [key: string]: boolean }>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Seleciona automaticamente entre DEV e PROD conforme VITE_APP_ENV no .env
  const API_URL = (() => {
    if (typeof import.meta !== 'undefined' && import.meta.env) {
      const envMode = import.meta.env.VITE_APP_ENV;
      if (envMode === 'development' && import.meta.env.VITE_API_URL_DEV) {
        return import.meta.env.VITE_API_URL_DEV;
      }
      if (import.meta.env.VITE_API_URL) {
        return import.meta.env.VITE_API_URL;
      }
    }
    if (typeof window !== 'undefined') {
      const isLocalhost = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
      return isLocalhost
        ? 'http://localhost:3333/api'
        : 'https://api.ninhodepromessas.com.br/api';
    }
    return 'https://api.ninhodepromessas.com.br/api';
  })();

  const SOCKET_URL = API_URL.replace(/\/api\/?$/, '');

  const resolveImageUrl = (url?: string): string => {
    if (!url) return '';
    if (url.startsWith('blob:') || url.startsWith('data:')) return url;

    if (url.includes('ninhoback.tamaralr.com.br') || url.includes('tamaralr.com.br')) {
      try {
        const parsed = new URL(url);
        return `${SOCKET_URL}${parsed.pathname}${parsed.search}`;
      } catch {
        const idx = url.indexOf('/uploads/');
        if (idx !== -1) {
          return `${SOCKET_URL}${url.slice(idx)}`;
        }
      }
    }

    if (url.startsWith('/')) {
      return `${SOCKET_URL}${url}`;
    }

    if (url.startsWith('uploads/')) {
      return `${SOCKET_URL}/${url}`;
    }

    return url;
  };

  const produtosParaVendaBalcao = useMemo(() => {
    return products
      .filter((prod) => prod.ativo !== false && prod.ativo !== 0)
      .map((prod) => {
        const rawList = prod.rawSizes || [];
        const tamanhosAdaptados = rawList
          .filter((item) => item.ativo !== false && item.cor?.ativo !== false && item.tamanho?.ativo !== false)
          .map((item, idx) => {
            const corIdSeguro = item.corId || item.cor?.id || `cor-${idx}`;
            const tamanhoIdSeguro = item.tamanhoId || item.tamanho?.id || `tam-${idx}`;
            const idSeguro = item.id || `${prod.id}-${corIdSeguro}-${tamanhoIdSeguro}-${idx}`;

            return {
              id: idSeguro,
              corId: corIdSeguro,
              tamanhoId: tamanhoIdSeguro,
              estoque: item.estoque ?? 0,
              ativo: item.ativo !== false,
              cor: item.cor
                ? {
                    id: item.cor.id || corIdSeguro,
                    nome: item.cor.nome,
                    hex: item.cor.hex,
                  }
                : undefined,
              tamanho: item.tamanho
                ? {
                    id: item.tamanho.id || tamanhoIdSeguro,
                    nome: item.tamanho.nome,
                  }
                : undefined,
            };
          });

        return {
          id: prod.id,
          nome: prod.name,
          preco: prod.originalPrice,
          temOferta: prod.hasOffer,
          precoPromocional: prod.offerPrice > 0 ? prod.offerPrice : null,
          ativo: prod.ativo !== false && prod.ativo !== 0,
          imagens: prod.images.map((url) => ({ url })),
          tamanhos: tamanhosAdaptados,
          estoques: tamanhosAdaptados,
        };
      });
  }, [products]);

  useEffect(() => {
    const newSocket = ioClient(SOCKET_URL, {
      withCredentials: true,
      transports: ['polling', 'websocket'],
    } as any);
    setSocketInstance(newSocket);

    return () => {
      newSocket.disconnect();
      setSocketInstance(null);
    };
  }, [SOCKET_URL]);

  useEffect(() => {
    if (!socketInstance) return;

    const handleNotaFiscalAtualizada = (dados: {
      pedidoId: string;
      blingNfeId?: string | null;
      nfeNumero?: string | null;
      nfeSerie?: string | null;
      chaveAcessoNfe?: string | null;
      nfeStatus?: string | null;
      nfeLinkDanfe?: string | null;
      nfeLinkXml?: string | null;
      nfeErroMensagem?: string | null;
      temNfeAutorizada?: boolean;
    }) => {
      if (!dados?.pedidoId) return;

      setPedidosList(prev =>
        prev.map(p => (p.id === dados.pedidoId ? { ...p, ...dados } : p))
      );
      setSelectedOrderDetails(prev =>
        prev && prev.id === dados.pedidoId ? { ...prev, ...dados } : prev
      );
    };

    const handlePedidoPagoAposExpiracao = (payload: {
      pedidoId?: string;
      codigoPedido?: string;
      clienteNome?: string;
      mensagem?: string;
      pedido?: Pedido;
    }) => {
      carregarPedidos();
      carregarLogsAtividade();
      const codigo = payload?.codigoPedido || payload?.pedidoId?.slice(0, 8) || '';
      alert(
        payload?.mensagem ||
          `🚨 ALERTA CRÍTICO: O pedido #${codigo} (${payload?.clienteNome || 'Cliente'}) teve pagamento aprovado no Mercado Pago APÓS expirar (> 48h). Verifique o estoque antes de liberar o envio!`
      );
    };

    const handlePedidoAtualizado = (dados: { pedido?: Pedido; pedidoId?: string }) => {
      if (dados?.pedido) {
        const pedidoAtualizado = dados.pedido;
        setPedidosList(prev =>
          prev.map(p => (p.id === pedidoAtualizado.id ? pedidoAtualizado : p))
        );
        setSelectedOrderDetails(prev =>
          prev && prev.id === pedidoAtualizado.id ? pedidoAtualizado : prev
        );
      } else if (dados?.pedidoId) {
        carregarPedidos();
      }
    };

    socketInstance.on('notaFiscalAtualizada', handleNotaFiscalAtualizada);
    socketInstance.on('pedidoPagoAposExpiracao', handlePedidoPagoAposExpiracao);
    socketInstance.on('pedidoAtualizado', handlePedidoAtualizado);

    return () => {
      socketInstance.off('notaFiscalAtualizada', handleNotaFiscalAtualizada);
      socketInstance.off('pedidoPagoAposExpiracao', handlePedidoPagoAposExpiracao);
      socketInstance.off('pedidoAtualizado', handlePedidoAtualizado);
    };
  }, [socketInstance]);

  useEffect(() => {
    carregarCategorias();
    carregarTamanhos();
    carregarCores();
    carregarProdutos();
    carregarMovimentacoes();
    carregarMotivosEstoque();
    carregarDashboard();
    carregarPerfilAdmin();
    carregarLogsAtividade();
    carregarPedidos();
    carregarClientesCrm();
  }, []);

  useEffect(() => {
    if (activeTab === 'dashboard' || activeTab === 'logs') {
      carregarDashboard();
      carregarLogsAtividade();
    }
    if (activeTab === 'pedidos') {
      carregarPedidos();
    }
    if (activeTab === 'clientes') {
      carregarClientesCrm();
    }
  }, [activeTab]);

  useEffect(() => {
    setColorSizeConfigs(prevConfigs => {
      return selectedColors.map(corId => {
        const configExistente = prevConfigs.find(c => c.corId === corId);
        if (configExistente) {
          return configExistente;
        }
        return {
          corId,
          tamanhosIds: [],
          estoques: {}
        };
      });
    });
  }, [selectedColors]);

  const carregarClientesCrm = async () => {
    setClientesLoading(true);
    try {
      const response = await adminFetch(`${API_URL}/clientes/crm`);
      if (response.ok) {
        const data = await response.json();
        const lista = Array.isArray(data) ? data : (data?.clientes || []);
        setClientesCrmList(lista);
      }
    } catch (err) {
      if (err instanceof AdminSessionExpiredError) return;
      console.error('Erro ao carregar clientes CRM', err);
    } finally {
      setClientesLoading(false);
    }
  };

  const abrirFichaCliente = (id: number) => {
    setFichaClienteId(id);
    setFichaModalOpen(true);
  };

  const fecharFichaCliente = () => {
    setFichaModalOpen(false);
  };

  const handleVendaBalcaoConcluida = async () => {
    await Promise.all([
      carregarPedidos(),
      carregarProdutos(),
      carregarDashboard(),
      carregarClientesCrm(),
      carregarMovimentacoes(),
      carregarLogsAtividade(),
    ]);
  };

  const carregarPerfilAdmin = async () => {
    try {
      const response = await adminFetch(`${API_URL}/admin/me`);
      if (response.ok) {
        const data = await response.json();
        setAdminUser(data);
      }
    } catch (err) {
      if (err instanceof AdminSessionExpiredError) return;
      console.error('Erro ao carregar perfil do admin', err);
    }
  };

  const carregarLogsAtividade = async () => {
    try {
      const response = await adminFetch(`${API_URL}/admin/logs`);
      if (response.ok) {
        const data = await response.json();
        setLogsList(data);
      }
    } catch (err) {
      if (err instanceof AdminSessionExpiredError) return;
      console.error('Erro ao carregar logs de atividade', err);
    }
  };

  const carregarPedidos = async () => {
    setPedidosLoading(true);
    try {
      const response = await adminFetch(`${API_URL}/pedidos`);
      if (response.ok) {
        const data = await response.json();
        setPedidosList(data);
        if (selectedOrderDetails) {
          const atualizado = data.find((p: Pedido) => p.id === selectedOrderDetails.id);
          if (atualizado) setSelectedOrderDetails(atualizado);
        }
      }
    } catch (err) {
      if (err instanceof AdminSessionExpiredError) return;
      console.error('Erro ao carregar lista de pedidos', err);
    } finally {
      setPedidosLoading(false);
    }
  };

  // ==========================================================================
  // BLOCO 3 — TAREFA 5: CANCELAMENTO COM ESTORNO NO MERCADO PAGO
  // ==========================================================================
  const abrirModalCancelamentoEstorno = (pedido: Pedido) => {
    const valorTotal = getValorTotalPedido(pedido);
    const jaEstornado = Number(pedido.valorEstornado || 0);
    const saldoDisponivel = Math.max(0, Number((valorTotal - jaEstornado).toFixed(2)));

    setPedidoParaCancelar(pedido);
    setTipoEstorno('TOTAL');
    setValorEstornoParcial(saldoDisponivel.toFixed(2));
    setMotivoCancelamentoInput('');
    setDevolverAoEstoque(false);
    setCancelRefundModalOpen(true);
  };

  const fecharModalCancelamentoEstorno = () => {
    setCancelRefundModalOpen(false);
    setPedidoParaCancelar(null);
    setMotivoCancelamentoInput('');
    setValorEstornoParcial('');
  };

  const handleConfirmarCancelamentoComEstorno = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pedidoParaCancelar) return;

    const motivoLimpo = motivoCancelamentoInput.trim();
    if (!motivoLimpo) {
      alert('Informe o motivo do cancelamento/estorno para registro na auditoria.');
      return;
    }

    const totalPedido = getValorTotalPedido(pedidoParaCancelar);
    const jaEstornado = Number(pedidoParaCancelar.valorEstornado || 0);
    const maxEstornavel = Math.max(0, Number((totalPedido - jaEstornado).toFixed(2)));

    let valorNumericoParcial: number | undefined = undefined;
    if (tipoEstorno === 'PARCIAL') {
      valorNumericoParcial = Number(String(valorEstornoParcial).replace(',', '.'));
      if (isNaN(valorNumericoParcial) || valorNumericoParcial <= 0 || valorNumericoParcial > maxEstornavel) {
        alert(`Informe um valor de estorno parcial válido entre R$ 0,01 e R$ ${maxEstornavel.toFixed(2)}.`);
        return;
      }
    }

    const confirmacao = window.confirm(
      tipoEstorno === 'TOTAL'
        ? `Confirma o CANCELAMENTO TOTAL do pedido #${pedidoParaCancelar.codigoPedido || pedidoParaCancelar.id.slice(0, 8)} com estorno de R$ ${maxEstornavel.toFixed(2)} no Mercado Pago?`
        : `Confirma o ESTORNO PARCIAL de R$ ${valorNumericoParcial?.toFixed(2)} no Mercado Pago para este pedido?`
    );
    if (!confirmacao) return;

    setProcessandoEstorno(true);
    try {
      const response = await adminFetch(`${API_URL}/pedidos/${pedidoParaCancelar.id}/cancelar-com-estorno`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tipoEstorno,
          valorEstorno: tipoEstorno === 'PARCIAL' ? valorNumericoParcial : undefined,
          motivo: motivoLimpo,
          devolverEstoque: devolverAoEstoque,
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.message || data?.error || 'Erro ao processar cancelamento/estorno.');
      }

      alert(data?.message || 'Estorno e cancelamento processados com sucesso!');
      fecharModalCancelamentoEstorno();

      await Promise.all([
        carregarPedidos(),
        carregarProdutos(),
        carregarMovimentacoes(),
        carregarDashboard(),
        carregarLogsAtividade(),
      ]);
    } catch (err: any) {
      if (err instanceof AdminSessionExpiredError) return;
      alert(err.message || 'Erro ao comunicar com o servidor para estorno.');
    } finally {
      setProcessandoEstorno(false);
    }
  };

  // ==========================================================================
  // BLOCO 3 — TAREFA 7: PAGAMENTO TARDIO (> 48H) — CONFERÊNCIA, ESTOQUE E AJUSTE
  // ==========================================================================
  const abrirDetalhesPedido = (pedido: Pedido) => {
    setSelectedOrderDetails(pedido);
    setResultadoVerificacaoMp(null);
    setResultadoChecagemEstoque(null);
    setModoAjusteItensPedido(false);
    setMotivoAjustePedido('');

    const mapaQtd: { [itemId: string]: number } = {};
    (pedido.itens || []).forEach(item => {
      mapaQtd[item.id] = Number(item.quantidade) || 1;
    });
    setQuantidadesAjustadas(mapaQtd);

    if (pedido.status === 'PAGO_APOS_EXPIRACAO') {
      handleChecarEstoquePedidoTardio(pedido.id);
    }
  };

  const handleConferirPagamentoMercadoPago = async (pedidoId: string) => {
    setVerificandoMpLoading(true);
    try {
      const response = await adminFetch(`${API_URL}/pedidos/${pedidoId}/conferir-mercadopago`);
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.message || data?.error || 'Erro ao consultar pagamento no Mercado Pago.');
      }
      setResultadoVerificacaoMp(data);
    } catch (err: any) {
      if (err instanceof AdminSessionExpiredError) return;
      alert(err.message || 'Erro ao verificar pagamento no Mercado Pago.');
    } finally {
      setVerificandoMpLoading(false);
    }
  };

  const handleChecarEstoquePedidoTardio = async (pedidoId: string) => {
    setChecandoEstoqueLoading(true);
    try {
      const response = await adminFetch(`${API_URL}/pedidos/${pedidoId}/checar-estoque`);
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.message || data?.error || 'Erro ao checar saldo de estoque.');
      }
      setResultadoChecagemEstoque(data);
    } catch (err: any) {
      if (err instanceof AdminSessionExpiredError) return;
      alert(err.message || 'Erro ao verificar estoque atual dos itens.');
    } finally {
      setChecandoEstoqueLoading(false);
    }
  };

  const handleConfirmarLiberarEnvioTardio = async (pedidoId: string) => {
    if (
      !window.confirm(
        'Confirma que o pagamento está aprovado no Mercado Pago e deseja abater o estoque atual para liberar este pedido como PAGO?'
      )
    ) {
      return;
    }

    setConfirmandoLiberacaoLoading(true);
    try {
      const response = await adminFetch(`${API_URL}/pedidos/${pedidoId}/confirmar-apos-expiracao`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.message || data?.error || 'Não foi possível confirmar e liberar o pedido.');
      }

      alert(data?.message || 'Estoque abatido e pedido liberado como PAGO!');
      setResultadoChecagemEstoque(null);
      setResultadoVerificacaoMp(null);

      await Promise.all([
        carregarPedidos(),
        carregarProdutos(),
        carregarMovimentacoes(),
        carregarDashboard(),
        carregarLogsAtividade(),
      ]);
    } catch (err: any) {
      if (err instanceof AdminSessionExpiredError) return;
      alert(err.message || 'Erro ao liberar pedido após expiração.');
    } finally {
      setConfirmandoLiberacaoLoading(false);
    }
  };

  const handleSalvarAjusteItensEEstornoParcial = async (pedido: Pedido) => {
    const itensAtualizados = (pedido.itens || []).map(item => ({
      itemId: item.id,
      produtoId: item.produtoId,
      corId: item.corId,
      tamanhoId: item.tamanhoId,
      novaQuantidade: Math.max(0, Number(quantidadesAjustadas[item.id] ?? item.quantidade)),
      precoUnitario: Number(item.precoUnitario),
    }));

    const totalItensMantidos = itensAtualizados.reduce(
      (acc, it) => acc + it.novaQuantidade * it.precoUnitario,
      0
    );

    if (totalItensMantidos <= 0) {
      alert('Se todos os itens forem zerados, utilize o botão "Cancelar e Estornar 100% no MP".');
      return;
    }

    const freteAtual = getFretePedido(pedido);
    const novoTotalPedido = Number((totalItensMantidos + freteAtual).toFixed(2));
    const totalOriginal = getValorTotalPedido(pedido);
    const diferencaEstorno = Math.max(0, Number((totalOriginal - novoTotalPedido).toFixed(2)));

    if (!motivoAjustePedido.trim()) {
      alert('Descreva o motivo do ajuste (ex.: item esgotado após expiração, acordado com cliente no WhatsApp).');
      return;
    }

    const msgConfirm =
      diferencaEstorno > 0
        ? `Confirma o ajuste do pedido para R$ ${novoTotalPedido.toFixed(2)}, abatendo o estoque dos itens mantidos e estornando R$ ${diferencaEstorno.toFixed(2)} no Mercado Pago?`
        : `Confirma o ajuste dos itens e liberação do pedido como PAGO?`;

    if (!window.confirm(msgConfirm)) return;

    setSalvandoAjustePedido(true);
    try {
      const response = await adminFetch(`${API_URL}/pedidos/${pedido.id}/ajustar-itens`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          itens: itensAtualizados,
          valorEstornoParcial: diferencaEstorno,
          motivo: motivoAjustePedido.trim(),
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.message || data?.error || 'Erro ao ajustar itens e estornar diferença.');
      }

      alert(data?.message || 'Pedido ajustado, diferença estornada no Mercado Pago e envio liberado!');
      setModoAjusteItensPedido(false);
      setMotivoAjustePedido('');

      await Promise.all([
        carregarPedidos(),
        carregarProdutos(),
        carregarMovimentacoes(),
        carregarDashboard(),
        carregarLogsAtividade(),
      ]);
    } catch (err: any) {
      if (err instanceof AdminSessionExpiredError) return;
      alert(err.message || 'Erro ao salvar ajuste do pedido.');
    } finally {
      setSalvandoAjustePedido(false);
    }
  };

  const gerarLinkWhatsappCliente = (pedido: Pedido) => {
    const foneBruto = pedido.clienteTelefone || pedido.clienteFone || '';
    const digits = foneBruto.replace(/\D/g, '');
    if (!digits) return null;
    const numeroComDdi = digits.startsWith('55') ? digits : `55${digits}`;
    const cod = pedido.codigoPedido || pedido.id.slice(0, 8);
    const texto = encodeURIComponent(
      `Olá, ${pedido.clienteNome || 'tudo bem'}! Aqui é da Ninho de Promessas. Recebemos a confirmação do pagamento do seu pedido #${cod} após o prazo de reserva de 48h e estamos entrando em contato para alinhar os itens do seu envio.`
    );
    return `https://wa.me/${numeroComDdi}?text=${texto}`;
  };

  const aplicarDadosFiscaisNoEstado = (pedidoId: string, fiscal: any) => {
    if (!fiscal) return;
    setPedidosList(prev =>
      prev.map(p => (p.id === pedidoId ? { ...p, ...fiscal } : p))
    );
    setSelectedOrderDetails(prev =>
      prev && prev.id === pedidoId ? { ...prev, ...fiscal } : prev
    );
  };

  const alternarSelecaoPedido = (pedidoId: string) => {
    setPedidosSelecionados(prev =>
      prev.includes(pedidoId) ? prev.filter(id => id !== pedidoId) : [...prev, pedidoId]
    );
  };

  const alternarSelecionarTodosFiltrados = (listaVisivel: Pedido[]) => {
    const idsVisiveis = listaVisivel.map(p => p.id);
    const todosMarcados =
      idsVisiveis.length > 0 && idsVisiveis.every(id => pedidosSelecionados.includes(id));

    if (todosMarcados) {
      setPedidosSelecionados(prev => prev.filter(id => !idsVisiveis.includes(id)));
    } else {
      setPedidosSelecionados(prev => Array.from(new Set([...prev, ...idsVisiveis])));
    }
  };

  const handleEmitirNfeEmLote = async () => {
    if (pedidosSelecionados.length === 0) return;

    try {
      setEmitindoLote(true);
      const response = await adminFetch(`${API_URL}/bling/pedidos/emitir-lote`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pedidoIds: pedidosSelecionados }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.message || data?.error || 'Erro ao enfileirar NF-e em lote.');
      }

      if (Array.isArray(data?.pedidosFiscais)) {
        const mapa = new Map<string, any>(
          data.pedidosFiscais.map((item: any) => [item.pedidoId, item])
        );
        setPedidosList(prev =>
          prev.map(p => (mapa.has(p.id) ? { ...p, ...mapa.get(p.id) } : p))
        );
      } else {
        await carregarPedidos();
      }

      alert(
        data?.message ||
          `${data?.totalEnfileirados ?? pedidosSelecionados.length} pedido(s) adicionado(s) à fila de NF-e!`
      );
      setPedidosSelecionados([]);
    } catch (err: any) {
      if (err instanceof AdminSessionExpiredError) return;
      alert(err.message || 'Erro ao enfileirar emissão em lote.');
    } finally {
      setEmitindoLote(false);
    }
  };

  const handleAbrirDanfesSelecionadas = () => {
    const selecionadosComDanfe = pedidosList.filter(
      p =>
        pedidosSelecionados.includes(p.id) &&
        p.nfeStatus === 'AUTORIZADA' &&
        p.nfeLinkDanfe
    );

    if (selecionadosComDanfe.length === 0) {
      alert('Nenhum dos pedidos selecionados possui DANFE autorizada disponível ainda.');
      return;
    }

    selecionadosComDanfe.forEach(p => {
      if (p.nfeLinkDanfe) {
        window.open(p.nfeLinkDanfe, '_blank', 'noopener,noreferrer');
      }
    });
  };

  const handleEmitirNfePedido = async (pedidoId: string) => {
    try {
      setEmitindoNfeId(pedidoId);
      const response = await adminFetch(`${API_URL}/bling/pedidos/${pedidoId}/emitir`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });

      const data = await response.json();
      if (!response.ok) {
        if (data?.fiscal) {
          aplicarDadosFiscaisNoEstado(pedidoId, data.fiscal);
        }
        throw new Error(data?.message || data?.error || 'Erro ao emitir NF-e no Bling.');
      }

      if (data?.fiscal) {
        aplicarDadosFiscaisNoEstado(pedidoId, data.fiscal);
      } else {
        await carregarPedidos();
      }

      alert(data?.message || 'Pedido adicionado à fila de emissão de NF-e.');
    } catch (err: any) {
      if (err instanceof AdminSessionExpiredError) return;
      alert(err.message || 'Erro ao emitir NF-e.');
    } finally {
      setEmitindoNfeId(null);
    }
  };

  const handleSincronizarNfePedido = async (pedidoId: string) => {
    try {
      setSincronizandoNfeId(pedidoId);
      const response = await adminFetch(`${API_URL}/bling/pedidos/${pedidoId}/status`);

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.message || 'Erro ao consultar status da NF-e.');
      }

      if (data?.fiscal) {
        aplicarDadosFiscaisNoEstado(pedidoId, data.fiscal);
      } else if (data?.nfeStatus !== undefined) {
        aplicarDadosFiscaisNoEstado(pedidoId, data);
      } else {
        await carregarPedidos();
      }
    } catch (err: any) {
      if (err instanceof AdminSessionExpiredError) return;
      alert(err.message || 'Erro ao sincronizar NF-e.');
    } finally {
      setSincronizandoNfeId(null);
    }
  };

  const handleUpdateStatusPedido = async (pedidoId: string, novoStatus: Pedido['status']) => {
    const pedidoAtual = pedidosList.find(p => p.id === pedidoId);

    // Se o pedido já está PAGO (ou superior) e o admin escolheu CANCELADO no select, abre o fluxo completo de estorno no Mercado Pago
    if (
      novoStatus === 'CANCELADO' &&
      pedidoAtual &&
      ['PAGO', 'ESTORNO_PARCIAL', 'EM_SEPARACAO', 'ENVIADO', 'PAGO_APOS_EXPIRACAO'].includes(pedidoAtual.status)
    ) {
      abrirModalCancelamentoEstorno(pedidoAtual);
      return;
    }

    try {
      const response = await adminFetch(`${API_URL}/pedidos/${pedidoId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: novoStatus }),
      });

      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Erro ao atualizar status do pedido.');

      if (data.pedido) {
        setPedidosList(prev => prev.map(p => p.id === pedidoId ? data.pedido : p));

        if (selectedOrderDetails && selectedOrderDetails.id === pedidoId) {
          setSelectedOrderDetails(data.pedido);
        }
      } else {
        setPedidosList(prev => prev.map(p => p.id === pedidoId ? { ...p, status: novoStatus } : p));
        if (selectedOrderDetails && selectedOrderDetails.id === pedidoId) {
          setSelectedOrderDetails(prev => prev ? { ...prev, status: novoStatus } : null);
        }
      }

      alert('Status do pedido atualizado com sucesso!');
    } catch (err: any) {
      if (err instanceof AdminSessionExpiredError) return;
      alert(err.message || 'Erro ao conectar com o servidor.');
    }
  };

  const handleLogout = async () => {
    try {
      const response = await fetch(`${API_URL}/admin/logout`, {
        method: 'POST',
        credentials: 'include',
      });

      if (response.ok || response.status === 401) {
        localStorage.removeItem('@EcommerceAdmin:logged');
        window.location.href = '/';
      } else {
        alert('Erro ao realizar logout.');
      }
    } catch (err) {
      console.error('Erro ao conectar com o servidor para logout', err);
    }
  };

  const carregarDashboard = async () => {
    setDashboardLoading(true);
    try {
      const response = await adminFetch(`${API_URL}/estoque/dashboard`);
      if (response.ok) {
        const data = await response.json();
        setDashboardData(data);
      }
    } catch (err) {
      if (err instanceof AdminSessionExpiredError) return;
      console.error('Erro ao carregar dados do dashboard', err);
    } finally {
      setDashboardLoading(false);
    }
  };

  const carregarCategorias = async () => {
    try {
      const response = await adminFetch(`${API_URL}/categorias`);
      if (response.ok) {
        const data = await response.json();
        setCategoriasList(data);
        if (data.length > 0 && !newCategoryId) {
          const primeiraAtiva = data.find((c: Categoria) => c.ativo !== false);
          if (primeiraAtiva) setNewCategoryId(primeiraAtiva.id);
        }
      }
    } catch (err) {
      if (err instanceof AdminSessionExpiredError) return;
      console.error('Erro ao carregar categorias', err);
    }
  };

  const carregarTamanhos = async () => {
    try {
      const response = await adminFetch(`${API_URL}/tamanhos`);
      if (response.ok) {
        const data = await response.json();
        data.sort((a: Tamanho, b: Tamanho) => (a.ordem ?? 0) - (b.ordem ?? 0));
        setTamanhosList(data);
      }
    } catch (err) {
      if (err instanceof AdminSessionExpiredError) return;
      console.error('Erro ao carregar tamanhos', err);
    }
  };

  const carregarCores = async () => {
    try {
      const response = await adminFetch(`${API_URL}/cores`);
      if (response.ok) {
        const data = await response.json();
        setCoresList(data);
      }
    } catch (err) {
      if (err instanceof AdminSessionExpiredError) return;
      console.error('Erro ao carregar cores', err);
    }
  };

  const carregarMotivosEstoque = async () => {
    try {
      const response = await adminFetch(`${API_URL}/motivos-estoque`);
      if (response.ok) {
        const data = await response.json();
        setMotivosEstoqueList(data);
      }
    } catch (err) {
      if (err instanceof AdminSessionExpiredError) return;
      console.error('Erro ao carregar motivos de estoque', err);
    }
  };

  const carregarProdutos = async () => {
    try {
      const response = await adminFetch(`${API_URL}/produtos`);
      if (response.ok) {
        const data = await response.json();
        const formattedProducts: ProductMaster[] = data.map((p: any) => {
          const estoqueList = p.estoques || p.tamanhos || [];
          const coresUnicasMap = new Map();

          estoqueList.forEach((item: any) => {
            if (item.cor) {
              coresUnicasMap.set(item.cor.id, {
                id: item.cor.id,
                nome: item.cor.nome,
                hex: item.cor.hex || '#000000',
                ativo: item.cor.ativo
              });
            }
          });

          const coresFormatadas = Array.from(coresUnicasMap.values());

          return {
            id: p.id,
            name: p.nome,
            category: p.categoria?.nome || 'Geral',
            gender: p.genero || 'Unissex',
            ncm: p.ncm || NCM_PADRAO,
            description: p.descricao || '',
            images: p.imagens && p.imagens.length > 0
              ? p.imagens.map((img: any) => resolveImageUrl(img.url))
              : ['https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?q=80&w=200'],
            rawImages: p.imagens || [],
            originalPrice: Number(p.preco),
            isVisible: p.isVisible !== undefined ? Boolean(p.isVisible) : true,
            hasOffer: Boolean(p.temOferta || p.hasOffer),
            offerPrice: Number(p.precoPromocional || p.offerPrice || 0),
            sizes: estoqueList.map((t: any) => t.tamanho?.nome || t.tamanhoId),
            colors: coresFormatadas.length > 0 ? coresFormatadas : (p.cores ? p.cores.map((c: any) => ({ nome: c.cor?.nome || c.nome, hex: c.cor?.hex || '#000000' })) : []),
            rawSizes: estoqueList,
            rawColors: p.cores || [],
            ativo: p.ativo,
            criadoPor: p.criadoPor,
            atualizadoPor: p.atualizadoPor,
            isNovidade: p.isNovidade !== undefined ? Boolean(p.isNovidade) : false
          };
        });
        setProducts(formattedProducts);
      }
    } catch (err) {
      if (err instanceof AdminSessionExpiredError) return;
      console.error('Erro ao carregar produtos', err);
    }
  };

  const carregarMovimentacoes = async () => {
    try {
      const response = await adminFetch(`${API_URL}/movimentacoes`);
      if (response.ok) {
        const data = await response.json();
        const formattedMovements: StockMovement[] = data.map((m: any) => ({
          id: m.id,
          productId: m.produtoId,
          colorName: m.corNome,
          size: m.tamanho,
          type: m.tipo,
          quantity: m.quantidade,
          reason: m.motivo?.nome || m.motivo || 'Manual',
          date: new Date(m.data).toLocaleDateString('pt-BR'),
          admin: m.admin
        }));
        setMovements(formattedMovements);
      }
    } catch (err) {
      if (err instanceof AdminSessionExpiredError) return;
      console.error('Erro ao carregar movimentações', err);
    }
  };

  const gerarSlug = (texto: string) => {
    return texto
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^\w\s-]/g, '')
      .trim()
      .replace(/\s+/g, '-');
  };

  const handleSaveCategoria = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!novaCategoriaNome) return;
    setCategoriaError('');
    setCategoriaLoading(true);

    const slug = gerarSlug(novaCategoriaNome);

    try {
      const url = editingCategoriaId ? `${API_URL}/categorias/${editingCategoriaId}` : `${API_URL}/categorias`;
      const method = editingCategoriaId ? 'PUT' : 'POST';

      const response = await adminFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nome: novaCategoriaNome, slug }),
      });

      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Erro ao salvar categoria.');

      setNovaCategoriaNome('');
      setEditingCategoriaId(null);
      carregarCategorias();
      alert(editingCategoriaId ? 'Categoria atualizada com sucesso!' : 'Categoria cadastrada com sucesso!');
    } catch (err: any) {
      if (err instanceof AdminSessionExpiredError) return;
      setCategoriaError(err.message || 'Erro ao conectar com o servidor.');
    } finally {
      setCategoriaLoading(false);
    }
  };

  const handleStartEditCategoria = (cat: Categoria) => {
    setEditingCategoriaId(cat.id);
    setNovaCategoriaNome(cat.nome);
  };

  const handleDesativarCategoria = async (cat: Categoria) => {
    const estaAtiva = cat.ativo !== false;

    if (estaAtiva) {
      const temVinculo = products.some(p => p.category === cat.nome);

      if (!temVinculo) {
        if (!window.confirm(`Esta categoria não possui vínculos com produtos. Deseja excluí-la permanentemente do banco de dados?`)) return;

        try {
          const response = await adminFetch(`${API_URL}/categorias/${cat.id}/inativar`, {
            method: 'PATCH',
          });
          const data = await response.json();
          if (!response.ok) throw new Error(data.message || 'Erro ao excluir a categoria.');

          alert('Categoria excluída permanentemente com sucesso!');
          carregarCategorias();
          return;
        } catch (err: any) {
          if (err instanceof AdminSessionExpiredError) return;
          alert(err.message || 'Erro ao conectar com o servidor.');
          return;
        }
      }
    }

    const acaoTexto = estaAtiva ? 'desativar' : 'ativar';

    if (!window.confirm(`Tem certeza que deseja ${acaoTexto} esta categoria?`)) return;

    try {
      const endpoint = estaAtiva ? 'inativar' : 'ativar';
      const response = await adminFetch(`${API_URL}/categorias/${cat.id}/${endpoint}`, {
        method: 'PATCH',
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || `Erro ao ${acaoTexto} a categoria.`);

      alert(data.message || `Categoria ${acaoTexto === 'desativar' ? 'desativada' : 'ativada'} com sucesso!`);
      carregarCategorias();
    } catch (err: any) {
      if (err instanceof AdminSessionExpiredError) return;
      alert(err.message || 'Erro ao conectar com o servidor.');
    }
  };

  const handleSaveTamanho = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!novoTamanhoNome) return;
    setTamanhoError('');
    setTamanhoLoading(true);

    const slug = gerarSlug(novoTamanhoNome);

    try {
      const url = editingTamanhoId ? `${API_URL}/tamanhos/${editingTamanhoId}` : `${API_URL}/tamanhos`;
      const method = editingTamanhoId ? 'PUT' : 'POST';

      const response = await adminFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nome: novoTamanhoNome,
          slug,
          ordem: novoTamanhoOrdem !== '' ? Number(novoTamanhoOrdem) : 0
        }),
      });

      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Erro ao salvar tamanho.');

      setNovoTamanhoNome('');
      setNovoTamanhoOrdem('0');
      setEditingTamanhoId(null);
      carregarTamanhos();
      alert(editingTamanhoId ? 'Tamanho atualizado com sucesso!' : 'Tamanho cadastrado com sucesso!');
    } catch (err: any) {
      if (err instanceof AdminSessionExpiredError) return;
      setTamanhoError(err.message || 'Erro ao conectar com o servidor.');
    } finally {
      setTamanhoLoading(false);
    }
  };

  const handleStartEditTamanho = (tam: Tamanho) => {
    setEditingTamanhoId(tam.id);
    setNovoTamanhoNome(tam.nome);
    setNovoTamanhoOrdem(tam.ordem !== undefined ? tam.ordem.toString() : '0');
  };

  const handleDesativarTamanho = async (parametro: Tamanho | string) => {
    const id = typeof parametro === 'string' ? parametro : parametro.id;
    const tamanhoObj = typeof parametro === 'object' ? parametro : tamanhosList.find(t => t.id === id);

    const estaAtivo = tamanhoObj ? tamanhoObj.ativo !== false : true;

    if (estaAtivo && tamanhoObj) {
      const temVinculo = products.some(p =>
        p.rawSizes?.some(s => s.tamanhoId === tamanhoObj.id)
      );

      if (!temVinculo) {
        if (!window.confirm(`Este tamanho não possui vínculos com produtos. Deseja excluí-lo permanentemente do banco de dados?`)) return;

        try {
          const response = await adminFetch(`${API_URL}/tamanhos/${id}/inativar`, {
            method: 'PATCH',
          });
          const data = await response.json();
          if (!response.ok) throw new Error(data.message || 'Erro ao excluir o tamanho.');

          alert('Tamanho excluído permanentemente com sucesso!');
          await Promise.all([
            carregarTamanhos(),
            carregarProdutos()
          ]);
          return;
        } catch (err: any) {
          if (err instanceof AdminSessionExpiredError) return;
          alert(err.message || 'Erro ao conectar com o servidor.');
          return;
        }
      }
    }

    const acaoTexto = estaAtivo ? 'desativar' : 'ativar';

    if (!window.confirm(`Tem certeza que deseja ${acaoTexto} este tamanho?`)) return;

    try {
      const endpoint = estaAtivo ? 'inativar' : 'ativar';
      const response = await adminFetch(`${API_URL}/tamanhos/${id}/${endpoint}`, {
        method: 'PATCH',
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || `Erro ao ${acaoTexto} o tamanho.`);

      alert(data.message || `Status do tamanho alterado com sucesso!`);

      await Promise.all([
        carregarTamanhos(),
        carregarProdutos()
      ]);
    } catch (err: any) {
      if (err instanceof AdminSessionExpiredError) return;
      alert(err.message || 'Erro ao conectar com o servidor.');
    }
  };

  const handleSaveCor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!novaCorNome) return;
    setCorError('');
    setCorLoading(true);

    const slug = gerarSlug(novaCorNome);

    try {
      const url = editingCorId ? `${API_URL}/cores/${editingCorId}` : `${API_URL}/cores`;
      const method = editingCorId ? 'PUT' : 'POST';

      const response = await adminFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nome: novaCorNome, slug, hex: novaCorHex }),
      });

      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Erro ao salvar cor.');

      setNovaCorNome('');
      setNovaCorHex('#000000');
      setEditingCorId(null);
      carregarCores();
      alert(editingCorId ? 'Cor atualizada com sucesso!' : 'Cor cadastrada com sucesso!');
    } catch (err: any) {
      if (err instanceof AdminSessionExpiredError) return;
      setCorError(err.message || 'Erro ao conectar com o servidor.');
    } finally {
      setCorLoading(false);
    }
  };

  const handleStartEditCor = (cor: Cor) => {
    setEditingCorId(cor.id);
    setNovaCorNome(cor.nome);
    setNovaCorHex(cor.hex || '#000000');
  };

  const handleDesativarCor = async (parametro: Cor | string) => {
    const id = typeof parametro === 'string' ? parametro : parametro.id;
    const corObj = typeof parametro === 'object' ? parametro : coresList.find(c => c.id === id);

    const estaAtivo = corObj ? corObj.ativo !== false : true;

    if (estaAtivo && corObj) {
      const temVinculo = products.some(p =>
        p.rawSizes?.some(s => s.corId === corObj.id)
      );

      if (!temVinculo) {
        if (!window.confirm(`Esta cor não possui vínculos com produtos. Deseja excluí-la permanentemente do banco de dados?`)) return;

        try {
          const response = await adminFetch(`${API_URL}/cores/${id}/inativar`, {
            method: 'PATCH',
          });
          const data = await response.json();
          if (!response.ok) throw new Error(data.message || 'Erro ao excluir a cor.');

          alert('Cor excluída permanentemente com sucesso!');
          await Promise.all([
            carregarCores(),
            carregarProdutos()
          ]);
          return;
        } catch (err: any) {
          if (err instanceof AdminSessionExpiredError) return;
          alert(err.message || 'Erro ao conectar com o servidor.');
          return;
        }
      }
    }

    const acaoTexto = estaAtivo ? 'desativar' : 'ativar';

    if (!window.confirm(`Tem certeza que deseja ${acaoTexto} esta cor?`)) return;

    try {
      const endpoint = estaAtivo ? 'inativar' : 'ativar';
      const response = await adminFetch(`${API_URL}/cores/${id}/${endpoint}`, {
        method: 'PATCH',
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || `Erro ao ${acaoTexto} a cor.`);

      alert(data.message || `Status da cor alterado com sucesso!`);

      await Promise.all([
        carregarCores(),
        carregarProdutos()
      ]);
    } catch (err: any) {
      if (err instanceof AdminSessionExpiredError) return;
      alert(err.message || 'Erro ao conectar com o servidor.');
    }
  };

  const handleSaveMotivo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!novoMotivoNome) return;
    setMotivoError('');
    setMotivoLoading(true);

    const isEditing = Boolean(editingMotivoId);

    try {
      const url = editingMotivoId ? `${API_URL}/motivos-estoque/${editingMotivoId}` : `${API_URL}/motivos-estoque`;
      const method = editingMotivoId ? 'PUT' : 'POST';

      const response = await adminFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nome: novoMotivoNome, tipo: novoMotivoTipo }),
      });

      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Erro ao salvar motivo de estoque.');

      setNovoMotivoNome('');
      setNovoMotivoTipo('ENTRADA');
      setEditingMotivoId(null);
      carregarMotivosEstoque();

      alert(isEditing ? 'Motivo atualizado com sucesso!' : 'Motivo cadastrado com sucesso!');
    } catch (err: any) {
      if (err instanceof AdminSessionExpiredError) return;
      setMotivoError(err.message || 'Erro ao conectar com o servidor.');
    } finally {
      setMotivoLoading(false);
    }
  };

  const handleStartEditMotivo = (motivo: any) => {
    const idToEdit = motivo.id || motivo._id;

    setEditingMotivoId(idToEdit);
    setNovoMotivoNome(motivo.nome);
    setNovoMotivoTipo(motivo.tipo);
  };

  const handleDesativarMotivo = async (id: string) => {
    const motivoObj = motivosEstoqueList.find(m => m.id === id);
    const estaAtivo = motivoObj ? motivoObj.ativo !== false : true;

    if (estaAtivo && motivoObj) {
      const temVinculo = movements.some(m => m.reason === motivoObj.nome);

      if (!temVinculo) {
        if (!window.confirm(`Este motivo de estoque não possui vínculos. Deseja excluí-lo permanentemente do banco de dados?`)) return;

        try {
          const response = await adminFetch(`${API_URL}/motivos-estoque/${id}/inativar`, {
            method: 'PATCH',
          });
          const data = await response.json();
          if (!response.ok) throw new Error(data.message || 'Erro ao excluir o motivo de estoque.');

          alert('Motivo de estoque excluído permanentemente com sucesso!');
          carregarMotivosEstoque();
          return;
        } catch (err: any) {
          if (err instanceof AdminSessionExpiredError) return;
          alert(err.message || 'Erro ao conectar com o servidor.');
          return;
        }
      }
    }

    const acaoTexto = estaAtivo ? 'desativar' : 'ativar';

    if (!window.confirm(`Tem certeza que deseja ${acaoTexto} este motivo de estoque?`)) return;

    try {
      const response = await adminFetch(`${API_URL}/motivos-estoque/${id}/inativar`, {
        method: 'PATCH',
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Erro ao alterar o status do motivo.');

      alert(data.message || 'Status do motivo alterado com sucesso!');
      carregarMotivosEstoque();
    } catch (err: any) {
      if (err instanceof AdminSessionExpiredError) return;
      alert(err.message || 'Erro ao conectar com o servidor.');
    }
  };

  const getAvailableStockByColorAndSize = (_productId: string, _colorName: string, _size: string, initialStock: number = 0) => {
    return initialStock;
  };

  const calcularEstoqueTotal = (prod: ProductMaster) => {
    if (!prod.rawSizes || prod.rawSizes.length === 0) return 0;
    return prod.rawSizes.reduce((total, item) => total + (item.estoque ?? 0), 0);
  };

  const handleColorFileChange = (corId: string, e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files) return;
    const filesArray = Array.from(e.target.files);

    const currentList = colorImages[corId] || [];

    if (currentList.length + filesArray.length > 6) {
      alert('Cada cor pode ter no máximo 6 imagens!');
      return;
    }

    const novosItens = filesArray.map(file => ({
      type: 'file' as const,
      file,
      url: URL.createObjectURL(file)
    }));

    setColorImages(prev => ({
      ...prev,
      [corId]: [...currentList, ...novosItens]
    }));
  };

  const removeColorImage = (corId: string, index: number) => {
    setColorImages(prev => {
      const corData = prev[corId] || [];
      const novaLista = corData.filter((_, i) => i !== index);
      return {
        ...prev,
        [corId]: novaLista
      };
    });
  };

  const handleImageDragStart = (e: React.DragEvent, index: number) => {
    e.dataTransfer.setData('text/plain', String(index));
  };

  const handleImageDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  const handleImageDrop = (e: React.DragEvent, targetIndex: number, corId: string) => {
    e.preventDefault();
    const sourceIndexStr = e.dataTransfer.getData('text/plain');
    const sourceIndex = parseInt(sourceIndexStr, 10);

    if (isNaN(sourceIndex) || sourceIndex === targetIndex) return;

    setColorImages(prev => {
      const listaAtual = [...(prev[corId] || [])];
      const [movido] = listaAtual.splice(sourceIndex, 1);
      listaAtual.splice(targetIndex, 0, movido);
      return {
        ...prev,
        [corId]: listaAtual
      };
    });
  };

  const handleColorToggle = (corId: string) => {
    if (selectedColors.includes(corId)) {
      setSelectedColors(selectedColors.filter(c => c !== corId));
      setColorImages(prev => {
        const copia = { ...prev };
        delete copia[corId];
        return copia;
      });
    } else {
      setSelectedColors([...selectedColors, corId]);
    }
  };

  const handleToggleSizeForColor = (corId: string, tamanhoId: string) => {
    setColorSizeConfigs(prev => prev.map(config => {
      if (config.corId === corId) {
        const tamanhosAtuais = [...config.tamanhosIds];
        const index = tamanhosAtuais.indexOf(tamanhoId);
        const novosEstoques = { ...(config.estoques || {}) };

        if (index > -1) {
          tamanhosAtuais.splice(index, 1);
          delete novosEstoques[tamanhoId];
        } else {
          tamanhosAtuais.push(tamanhoId);
          if (!novosEstoques[tamanhoId]) {
            novosEstoques[tamanhoId] = '';
          }
        }
        return { ...config, tamanhosIds: tamanhosAtuais, estoques: novosEstoques };
      }
      return config;
    }));
  };

  const handleStockChangeForSize = (corId: string, tamanhoId: string, valor: string) => {
    setColorSizeConfigs(prev => prev.map(config => {
      if (config.corId === corId) {
        return {
          ...config,
          estoques: {
            ...(config.estoques || {}),
            [tamanhoId]: valor
          }
        };
      }
      return config;
    }));
  };

  const handleSelectAllSizesForColor = (corId: string) => {
    setColorSizeConfigs(prev => prev.map(config => {
      if (config.corId === corId) {
        const todosIds = tamanhosList.filter(t => t.ativo !== false).map(t => t.id);
        const novosEstoques = { ...(config.estoques || {}) };
        todosIds.forEach(id => {
          if (!novosEstoques[id]) novosEstoques[id] = '';
        });
        return { ...config, tamanhosIds: todosIds, estoques: novosEstoques };
      }
      return config;
    }));
  };

  const handleClearAllSizesForColor = (corId: string) => {
    setColorSizeConfigs(prev => prev.map(config => {
      if (config.corId === corId) {
        return { ...config, tamanhosIds: [], estoques: {} };
      }
      return config;
    }));
  };

  const handleExcluirCorConfig = (corId: string) => {
    setSelectedColors(selectedColors.filter(cId => cId !== corId));
    setColorSizeConfigs(colorSizeConfigs.filter(cfg => cfg.corId !== corId));
    setColorImages(prev => {
      const copia = { ...prev };
      delete copia[corId];
      return copia;
    });
  };

  const handleStartEdit = (prod: ProductMaster) => {
    setEditingProductId(prod.id);
    setNewName(prod.name);
    setNewDesc(prod.description);
    setNewPrice(prod.originalPrice.toString());
    setNewGender(prod.gender || 'Unissex');
    setNewNcm((prod.ncm || NCM_PADRAO).replace(/\D/g, '').slice(0, 8) || NCM_PADRAO);
    setNewIsNovidade(prod.isNovidade || false);

    const catMatch = categoriasList.find(c => c.nome === prod.category);
    if (catMatch) {
      setNewCategoryId(catMatch.id);
    }

    const rawSizesAtivos = prod.rawSizes ? prod.rawSizes.filter((item: any) => item.ativo !== false) : [];

    const coresIds: string[] = rawSizesAtivos.length > 0
      ? rawSizesAtivos.map(t => t.corId).filter((id): id is string => Boolean(id))
      : (prod.colors || []).map((c: any) => c.id).filter((id): id is string => Boolean(id));
    const uniqueColors = Array.from(new Set(coresIds));
    setSelectedColors(uniqueColors);

    const initialColorImagesMap: { [corId: string]: Array<{ type: 'file' | 'url'; url: string }> } = {};
    uniqueColors.forEach(cId => {
      const imgsDaCor = (prod as any).rawImages
        ?.filter((img: any) => img.corId === cId || img.cor?.id === cId)
        ?.sort((a: any, b: any) => (a.ordem ?? 0) - (b.ordem ?? 0))
        ?.map((img: any) => ({
          type: 'url' as const,
          url: resolveImageUrl(img.url)
        })) || [];

      initialColorImagesMap[cId] = imgsDaCor;
    });
    setColorImages(initialColorImagesMap);

    if (rawSizesAtivos.length > 0) {
      const mapaConfig = new Map<string, string[]>();

      rawSizesAtivos.forEach((item: any) => {
        const cId = item.corId || item.cor?.id || '';
        const tId = item.tamanhoId;

        if (cId && tId) {
          if (!mapaConfig.has(cId)) {
            mapaConfig.set(cId, []);
          }
          const lista = mapaConfig.get(cId)!;
          if (!lista.includes(tId)) {
            lista.push(tId);
          }
        }
      });

      const configsCarregadas: ColorSizeConfig[] = [];
      mapaConfig.forEach((tamanhosIds, corId) => {
        configsCarregadas.push({ corId, tamanhosIds, estoques: {} });
      });
      setColorSizeConfigs(configsCarregadas);
    } else {
      setColorSizeConfigs([]);
    }

    setActiveTab('cadastro');
  };

  const handleCancelEdit = () => {
    setEditingProductId(null);
    setSelectedColors([]);
    setColorSizeConfigs([]);
    setColorImages({});
    setNewGender('Unissex');
    setNewNcm(NCM_PADRAO);
    setNewIsNovidade(false);
    setActiveTab('lista');
  };

  const handleCreateOrUpdateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName || !newPrice || !newCategoryId) {
      alert('Preencha o nome, preço e selecione uma categoria.');
      return;
    }

    const ncmLimpo = newNcm.replace(/\D/g, '').slice(0, 8);
    if (ncmLimpo.length !== 8) {
      alert('Selecione ou informe um código NCM válido com 8 dígitos numéricos.');
      return;
    }

    if (selectedColors.length === 0) {
      alert('Selecione pelo menos uma cor/estampa para o produto.');
      return;
    }

    const corSemTamanho = colorSizeConfigs.some(config => !config.tamanhosIds || config.tamanhosIds.length === 0);
    if (corSemTamanho) {
      alert('Todas as cores selecionadas devem ter pelo menos um tamanho marcado.');
      return;
    }

    for (const config of colorSizeConfigs) {
      const tamanhosIds = config.tamanhosIds || [];
      const estoquesMap = config.estoques || {};
      const corObj = coresList.find(c => c.id === config.corId);

      for (const tId of tamanhosIds) {
        const produtoOriginal = editingProductId ? products.find(p => p.id === editingProductId) : null;
        const itemJaExistia = produtoOriginal?.rawSizes?.some(
          s => s.corId === config.corId && s.tamanhoId === tId
        );

        if (!editingProductId || !itemJaExistia) {
          const val = estoquesMap[tId];
          const tamObj = tamanhosList.find(t => t.id === tId);
          const numVal = Number(val);

          if (val === undefined || val === '' || isNaN(numVal) || numVal <= 0) {
            alert(`Obrigatório pelo menos uma unidade na variação especifica! A cor "${corObj?.nome || 'Selecionada'}" no tamanho "${tamObj?.nome || tId}" precisa ter estoque inicial maior que zero.`);
            return;
          }
        }
      }
    }

    for (const cId of selectedColors) {
      const itensCor = colorImages[cId] || [];

      if (itensCor.length === 0) {
        const corObj = coresList.find(c => c.id === cId);
        alert(`A cor "${corObj?.nome || 'Selecionada'}" precisa ter pelo menos 1 imagem.`);
        return;
      }
      if (itensCor.length > 6) {
        const corObj = coresList.find(c => c.id === cId);
        alert(`A cor "${corObj?.nome || 'Selecionada'}" excede o limite de 6 imagens.`);
        return;
      }
    }

    const arrayPlanoTamanhos: { tamanhoId: string; corId?: string; estoque: number }[] = [];
    const produtoAntigo = editingProductId ? products.find(p => p.id === editingProductId) : null;

    colorSizeConfigs.forEach(config => {
      const tamanhosIds = config.tamanhosIds || [];
      const estoquesMap = config.estoques || {};

      if (tamanhosIds.length === 0) {
        const inputVal = estoquesMap[''] || '1';
        let qtdEstoque = parseInt(inputVal, 10);
        if (isNaN(qtdEstoque) || qtdEstoque <= 0) qtdEstoque = 1;

        if (editingProductId && produtoAntigo) {
          const itemExistente = produtoAntigo.rawSizes?.find(
            s => s.corId === config.corId && (!s.tamanhoId || s.tamanhoId === '')
          );
          if (itemExistente) {
            qtdEstoque = itemExistente.estoque ?? 1;
          }
        }

        arrayPlanoTamanhos.push({
          tamanhoId: '',
          corId: config.corId,
          estoque: qtdEstoque
        });
      } else {
        tamanhosIds.forEach(tamanhoId => {
          const inputVal = estoquesMap[tamanhoId] || '1';
          let qtdEstoque = parseInt(inputVal, 10);
          if (isNaN(qtdEstoque) || qtdEstoque <= 0) qtdEstoque = 1;

          if (editingProductId && produtoAntigo) {
            const itemExistente = produtoAntigo.rawSizes?.find(
              s => s.corId === config.corId && s.tamanhoId === tamanhoId
            );
            if (itemExistente) {
              qtdEstoque = itemExistente.estoque ?? 1;
            }
          }

          arrayPlanoTamanhos.push({
            tamanhoId: tamanhoId,
            corId: config.corId,
            estoque: qtdEstoque
          });
        });
      }
    });

    try {
      const formData = new FormData();
      formData.append('nome', newName);
      formData.append('preco', newPrice);
      formData.append('descricao', newDesc);
      formData.append('categoryId', newCategoryId);
      formData.append('genero', newGender);
      formData.append('ncm', ncmLimpo);
      formData.append('isNovidade', String(newIsNovidade));

      formData.append('tamanhos', JSON.stringify(arrayPlanoTamanhos));

      const mapeamentoImagensMantidas: { [corId: string]: string[] } = {};
      selectedColors.forEach(cId => {
        mapeamentoImagensMantidas[cId] = [];
        const itensCor = colorImages[cId] || [];

        itensCor.forEach(item => {
          if (item.type === 'url') {
            mapeamentoImagensMantidas[cId].push(item.url);
          } else if (item.type === 'file' && item.file) {
            formData.append(`imagens_${cId}`, item.file);
          }
        });
      });
      formData.append('coresMapeamentoImagens', JSON.stringify(mapeamentoImagensMantidas));

      const url = editingProductId ? `${API_URL}/produtos/${editingProductId}` : `${API_URL}/produtos`;
      const method = editingProductId ? 'PUT' : 'POST';

      const response = await adminFetch(url, {
        method: method,
        body: formData,
      });

      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Erro ao salvar produto no servidor.');

      alert(editingProductId ? 'Produto atualizado com sucesso!' : 'Produto cadastrado com sucesso!');

      handleCancelEdit();
      carregarProdutos();
      setActiveTab('lista');
    } catch (err: any) {
      if (err instanceof AdminSessionExpiredError) return;
      alert(err.message || 'Erro ao conectar com o servidor.');
    }
  };

  const matchedProductForOffer = products.find(p => p.id === searchOfferId);

  const filteredProducts = products.filter(prod => {
    const matchesSearch =
      prod.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      prod.category.toLowerCase().includes(searchTerm.toLowerCase()) ||
      prod.description.toLowerCase().includes(searchTerm.toLowerCase()) ||
      prod.id.toLowerCase().includes(searchTerm.toLowerCase());

    if (!matchesSearch) return false;

    if (genderFilter !== 'todos' && prod.gender !== genderFilter) {
      return false;
    }

    if (novidadeFilter === 'novidades' && !prod.isNovidade) {
      return false;
    }
    if (novidadeFilter === 'normais' && prod.isNovidade) {
      return false;
    }

    const categoriaEncontrada = categoriasList.find(c => c.nome === prod.category);
    const categoriaInativa = categoriaEncontrada?.ativo === false;
    const rawSizes = prod.rawSizes || [];
    const temEstoqueAtivoLocal = rawSizes.length > 0 ? rawSizes.some((item: any) => item.ativo !== false) : true;
    const isDesativado = categoriaInativa || prod.ativo === 0 || prod.ativo === false || (prod as any).ativoGeral === false || !temEstoqueAtivoLocal;

    if (statusFilter === 'ativos' && isDesativado) return false;
    if (statusFilter === 'desativados' && !isDesativado) return false;

    return true;
  });

  const sortedProducts = [...filteredProducts].sort((a, b) => {
    if (sortBy === 'nome-asc') {
      return a.name.localeCompare(b.name);
    }
    if (sortBy === 'nome-desc') {
      return b.name.localeCompare(a.name);
    }

    const precoA = a.hasOffer ? a.offerPrice : a.originalPrice;
    const precoB = b.hasOffer ? b.offerPrice : b.originalPrice;
    if (sortBy === 'preco-asc') {
      return precoA - precoB;
    }
    if (sortBy === 'preco-desc') {
      return precoB - precoA;
    }

    const estoqueA = calcularEstoqueTotal(a);
    const estoqueB = calcularEstoqueTotal(b);
    if (sortBy === 'estoque-desc') {
      return estoqueB - estoqueA;
    }
    if (sortBy === 'estoque-asc') {
      return estoqueA - estoqueB;
    }

    return 0;
  });

  const filteredStockProducts = products.filter(prod => {
    const matchesSearch = stockSearchQuery.trim() === '' ||
      prod.name.toLowerCase().includes(stockSearchQuery.toLowerCase()) ||
      prod.id.toLowerCase().includes(stockSearchQuery.toLowerCase());

    if (!matchesSearch) return false;
    if (stockFilter === 'todos') return true;

    const rawList = prod.rawSizes || [];
    let temEsgotado = false;
    let temBaixo = false;

    if (rawList.length > 0) {
      rawList.forEach((item: any) => {
        const cName = item.cor?.nome || 'Padrão';
        const sName = item.tamanho?.nome || item.tamanhoId || 'Único';
        const baseEstoque = item.estoque ?? 0;
        const currentStockVal = getAvailableStockByColorAndSize(prod.id, cName, sName, baseEstoque);

        if (currentStockVal === 0) temEsgotado = true;
        if (currentStockVal > 0 && currentStockVal <= 3) temBaixo = true;
      });
    } else {
      prod.sizes.forEach(sz => {
        const currentStockVal = getAvailableStockByColorAndSize(prod.id, 'Padrão', sz, 0);
        if (currentStockVal === 0) temEsgotado = true;
        if (currentStockVal > 0 && currentStockVal <= 3) temBaixo = true;
      });
    }

    if (stockFilter === 'esgotado') return temEsgotado;
    if (stockFilter === 'baixo') return temBaixo;

    return true;
  });

  const filteredMovements = movements.filter(mov => {
    if (!historySearchQuery.trim()) return true;
    const query = historySearchQuery.toLowerCase();
    const produtoEncontrado = products.find(p => p.id === mov.productId);
    const nomeProduto = produtoEncontrado ? produtoEncontrado.name.toLowerCase() : '';
    const idProduto = mov.productId.toLowerCase();

    return nomeProduto.includes(query) || idProduto.includes(query);
  });

  const filteredClientesCrm = clientesCrmList.filter(cli => {
    const isPj = Boolean(cli.empresa);
    const estaAtivo = cli.ativo !== false;

    if (clienteTipoFilter === 'PJ' && !isPj) return false;
    if (clienteTipoFilter === 'PF' && isPj) return false;

    if (clienteStatusFilter === 'ativos' && !estaAtivo) return false;
    if (clienteStatusFilter === 'inativos' && estaAtivo) return false;

    const q = clienteSearchQuery.trim().toLowerCase();
    if (!q) return true;

    const qLimpo = clienteSearchQuery.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    const cpfLimpo = (cli.cpf || '').replace(/\D/g, '');
    const cnpjLimpo = (cli.empresa?.cnpj || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    const nomeCompleto = `${cli.nome || ''} ${cli.sobrenome || ''}`.toLowerCase();

    return (
      nomeCompleto.includes(q) ||
      (cli.email || '').toLowerCase().includes(q) ||
      (cli.telefone || '').toLowerCase().includes(q) ||
      (cli.empresa?.razaoSocial || '').toLowerCase().includes(q) ||
      (cli.empresa?.nomeFantasia || '').toLowerCase().includes(q) ||
      (qLimpo.length > 0 && (cpfLimpo.includes(qLimpo) || cnpjLimpo.includes(qLimpo)))
    );
  });

  const filteredPedidos = pedidosList.filter(pedido => {
    const codPed = pedido.codigoPedido || pedido.id;
    const docRaw = pedido.cpf || pedido.clienteCpf || '';
    const termoBusca = pedidoSearchQuery.toLowerCase();
    const termoDocLimpo = pedidoSearchQuery.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    const docLimpo = docRaw.replace(/[^A-Za-z0-9]/g, '').toUpperCase();

    const matchesSearch =
      (pedido.clienteNome || '').toLowerCase().includes(termoBusca) ||
      (pedido.clienteEmail || '').toLowerCase().includes(termoBusca) ||
      docRaw.toLowerCase().includes(termoBusca) ||
      (termoDocLimpo.length > 0 && docLimpo.includes(termoDocLimpo)) ||
      codPed.toLowerCase().includes(termoBusca);

    if (!matchesSearch) return false;
    if (pedidoStatusFilter !== 'todos' && pedido.status !== pedidoStatusFilter) {
      return false;
    }
    return true;
  });

  const filteredLogs = logsList.filter(log => {
    if (!logSearchQuery.trim()) return true;
    const q = logSearchQuery.toLowerCase();
    return log.acao.toLowerCase().includes(q) || log.admin.nome.toLowerCase().includes(q);
  });

  const handleDeleteProductDirect = async (productId: string) => {
    const confirmacao = window.confirm('Tem certeza que deseja desativar ou excluir este produto?');
    if (!confirmacao) return;

    try {
      const response = await adminFetch(`${API_URL}/produtos/${productId}`, {
        method: 'DELETE',
      });

      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Erro ao processar a requisição do produto.');

      alert('Operação realizada com sucesso!');
      carregarProdutos();
    } catch (err: any) {
      if (err instanceof AdminSessionExpiredError) return;
      alert(err.message || 'Erro ao conectar com o servidor.');
    }
  };

  const handleCopyId = (id: string) => {
    navigator.clipboard.writeText(id);
    setCopiedId(id);
    setTimeout(() => {
      setCopiedId(null);
    }, 1500);
  };

  const renderBadgeStatusPedido = (status: Pedido['status']) => {
    switch (status) {
      case 'PENDENTE':
        return <span className={`${styles.orderStatusBadge} ${styles.statusPendente}`}>⏳ Pendente</span>;
      case 'PAGO':
        return <span className={`${styles.orderStatusBadge} ${styles.statusPago}`}>💳 Pago</span>;
      case 'ESTORNO_PARCIAL':
        return <span className={`${styles.orderStatusBadge} ${styles.statusEstornoParcial}`}>↩️ Estorno Parcial</span>;
      case 'EM_SEPARACAO':
        return <span className={`${styles.orderStatusBadge} ${styles.statusSeparacao}`}>📦 Em Separação</span>;
      case 'ENVIADO':
        return <span className={`${styles.orderStatusBadge} ${styles.statusEnviado}`}>🚚 Enviado</span>;
      case 'ENTREGUE':
        return <span className={`${styles.orderStatusBadge} ${styles.statusEntregue}`}>✅ Entregue</span>;
      case 'CANCELADO':
        return <span className={`${styles.orderStatusBadge} ${styles.statusCancelado}`}>❌ Cancelado</span>;
      case 'PAGO_APOS_EXPIRACAO':
        return (
          <span className={`${styles.orderStatusBadge} ${styles.statusPagoAposExpiracao}`}>
            🚨 Pago Após 48h
          </span>
        );
      default:
        return <span className={styles.orderStatusBadge}>{status}</span>;
    }
  };

  const renderBadgeStatusNfe = (pedido: Pedido) => {
    const autorizada = Boolean(
      pedido.temNfeAutorizada ||
      (pedido.nfeStatus === 'AUTORIZADA' && pedido.chaveAcessoNfe)
    );
    if (autorizada) {
      return (
        <span style={{ backgroundColor: '#dcfce7', color: '#166534', padding: '3px 8px', borderRadius: '999px', fontSize: '0.75rem', fontWeight: 700 }}>
          ✅ AUTORIZADA
        </span>
      );
    }
    if (pedido.nfeStatus === 'FILA') {
      return (
        <span style={{ backgroundColor: '#fef3c7', color: '#92400e', padding: '3px 8px', borderRadius: '999px', fontSize: '0.75rem', fontWeight: 700 }}>
          🕒 NA FILA
        </span>
      );
    }
    if (pedido.nfeStatus === 'PROCESSANDO') {
      return (
        <span style={{ backgroundColor: '#fef9c3', color: '#854d0e', padding: '3px 8px', borderRadius: '999px', fontSize: '0.75rem', fontWeight: 700 }}>
          ⏳ PROCESSANDO
        </span>
      );
    }
    if (pedido.nfeStatus === 'REJEITADA') {
      return (
        <span style={{ backgroundColor: '#fee2e2', color: '#991b1b', padding: '3px 8px', borderRadius: '999px', fontSize: '0.75rem', fontWeight: 700 }}>
          ❌ REJEITADA
        </span>
      );
    }
    return (
      <span style={{ backgroundColor: '#f1f5f9', color: '#475569', padding: '3px 8px', borderRadius: '999px', fontSize: '0.75rem', fontWeight: 700 }}>
        📄 NÃO EMITIDA
      </span>
    );
  };

  const formatarDocumentoAdmin = (doc?: string | null, tipo?: 'PF' | 'PJ' | null) => {
    if (!doc) return '';
    const clean = String(doc).replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    if (tipo === 'PJ' || clean.length === 14) {
      return clean.replace(/^(.{2})(.{3})(.{3})(.{4})(\d{2})$/, '$1.$2.$3/$4-$5');
    }
    const digits = clean.replace(/\D/g, '');
    if (digits.length === 11) {
      return digits.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
    }
    return doc;
  };

  const formatarIndicadorIE = (ind?: string | null) => {
    if (ind === 'CONTRIBUINTE') return 'Contribuinte ICMS';
    if (ind === 'ISENTO') return 'Isento';
    if (ind === 'NAO_CONTRIBUINTE') return 'Não contribuinte';
    return ind || 'Não informado';
  };

  const getValorTotalPedido = (p: Pedido): number => {
    const val = p.total ?? p.valorTotal ?? 0;
    const num = Number(val);
    return isNaN(num) ? 0 : num;
  };

  const getFretePedido = (p: Pedido): number => {
    const val = p.freteValor ?? p.valorFrete ?? 0;
    const num = Number(val);
    return isNaN(num) ? 0 : num;
  };

  const formatarDataPedido = (p: Pedido): string => {
    const dataString = p.dataCriacao || p.createdAt;
    if (!dataString) return 'Data não informada';
    const dataObj = new Date(dataString);
    if (isNaN(dataObj.getTime())) return 'Data inválida';
    return dataObj.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  };

  const totalVendasRealizadas = pedidosList
    .filter(p => p.status !== 'CANCELADO' && p.status !== 'PENDENTE' && p.status !== 'PAGO_APOS_EXPIRACAO')
    .reduce((acc, p) => acc + getValorTotalPedido(p), 0);

  const pedidosPagosAposExpiracaoCount = pedidosList.filter(
    p => p.status === 'PAGO_APOS_EXPIRACAO'
  ).length;

  const ltvTotalCrm = clientesCrmList.reduce((acc, c) => acc + Number(c.ltv || 0), 0);

  const todosFiltradosSelecionados =
    filteredPedidos.length > 0 &&
    filteredPedidos.every(p => pedidosSelecionados.includes(p.id));

  return (
    <div className={styles.adminContainer}>
      <div className={styles.mobileHeader}>
        <h2>Painel Admin</h2>
        <button className={styles.hamburgerBtn} onClick={() => setIsMenuOpen(true)}>☰</button>
      </div>

      {isMenuOpen && <div className={styles.sidebarOverlay} onClick={() => setIsMenuOpen(false)} />}

      <aside className={`${styles.sidebar} ${isMenuOpen ? styles.sidebarOpen : ''}`}>
        <div>
          <h2>Painel Admin</h2>

          <div className={styles.userInfoSection}>
            <p className={styles.userInfoLabel}>Logado como:</p>
            <p className={styles.userInfoValue}>
              {adminUser?.nome || 'Carregando...'}
            </p>
          </div>

          <nav>
            <div className={`${styles.navItem} ${activeTab === 'dashboard' ? styles.active : ''}`} onClick={() => { setActiveTab('dashboard'); setIsMenuOpen(false); }}>📊 Dashboard</div>
            <div className={`${styles.navItem} ${activeTab === 'relatorio-vendas' ? styles.active : ''}`} onClick={() => { setActiveTab('relatorio-vendas'); setIsMenuOpen(false); }}>📈 Relatório de Vendas</div>
            <div className={`${styles.navItem} ${activeTab === 'clientes' ? styles.active : ''}`} onClick={() => { setActiveTab('clientes'); setIsMenuOpen(false); }}>👥 Clientes (CRM) ({clientesCrmList.length})</div>
            <div className={`${styles.navItem} ${activeTab === 'pedidos' ? styles.active : ''}`} onClick={() => { setActiveTab('pedidos'); setIsMenuOpen(false); }}>
              🛍️ Gerenciador de Pedidos ({pedidosList.length})
              {pedidosPagosAposExpiracaoCount > 0 && (
                <span style={{ marginLeft: '6px', backgroundColor: '#dc2626', color: '#fff', borderRadius: '999px', padding: '1px 7px', fontSize: '0.72rem', fontWeight: 800 }}>
                  🚨 {pedidosPagosAposExpiracaoCount}
                </span>
              )}
            </div>
            <div
              className={`${styles.navItem} ${activeTab === 'cadastro' && !editingProductId ? styles.active : ''}`}
              onClick={() => {
                setEditingProductId(null);
                setSelectedColors([]);
                setColorSizeConfigs([]);
                setColorImages({});
                setNewName('');
                setNewDesc('');
                setNewPrice('');
                setNewGender('Unissex');
                setNewNcm(NCM_PADRAO);
                setNewIsNovidade(false);
                setActiveTab('cadastro');
                setIsMenuOpen(false);
              }}
            >
              ➕ Cadastrar Produto
            </div>
            <div className={`${styles.navItem} ${activeTab === 'categorias' ? styles.active : ''}`} onClick={() => { setActiveTab('categorias'); setIsMenuOpen(false); }}>📂 Gerenciar Categorias</div>
            <div className={`${styles.navItem} ${activeTab === 'tamanhos' ? styles.active : ''}`} onClick={() => { setActiveTab('tamanhos'); setIsMenuOpen(false); }}>📏 Gerenciar Tamanhos</div>
            <div className={`${styles.navItem} ${activeTab === 'cores' ? styles.active : ''}`} onClick={() => { setActiveTab('cores'); setIsMenuOpen(false); }}>🎨 Gerenciar Cores</div>
            <div className={`${styles.navItem} ${activeTab === 'motivos' ? styles.active : ''}`} onClick={() => { setActiveTab('motivos'); setIsMenuOpen(false); }}>📝 Gerenciar Motivos</div>
            <div className={`${styles.navItem} ${activeTab === 'cupons' ? styles.active : ''}`} onClick={() => { setActiveTab('cupons'); setIsMenuOpen(false); }}>🎟️ Gerenciar Cupons</div>
            <div className={`${styles.navItem} ${activeTab === 'oferta' ? styles.active : ''}`} onClick={() => { setActiveTab('oferta'); setIsMenuOpen(false); }}>🏷️ Configurar Oferta</div>
            <div className={`${styles.navItem} ${activeTab === 'lista' ? styles.active : ''}`} onClick={() => { setActiveTab('lista'); setIsMenuOpen(false); }}>📋 Lista & Vitrine ({products.length})</div>
            <div className={`${styles.navItem} ${activeTab === 'estoque' ? styles.active : ''}`} onClick={() => { setActiveTab('estoque'); setIsMenuOpen(false); }}>📦 Controle de Estoque</div>
            <div className={`${styles.navItem} ${activeTab === 'historico-estoque' ? styles.active : ''}`} onClick={() => { setActiveTab('historico-estoque'); setIsMenuOpen(false); }}>📜 Histórico de Estoque</div>
            <div className={`${styles.navItem} ${activeTab === 'logs' ? styles.active : ''}`} onClick={() => { setActiveTab('logs'); setIsMenuOpen(false); }}>🛡️ Logs de Atividade</div>
          </nav>
        </div>

        <div className={styles.logoutSection}>
          <button
            type="button"
            onClick={handleLogout}
            className={styles.logoutButton}
          >
            🚪 Sair (Logout)
          </button>
        </div>
      </aside>

      <main className={styles.mainContent}>

        {activeTab === 'clientes' && (
          <div className={styles.singleContainer}>
            <section className={styles.card}>
              <div className={styles.headerBetween}>
                <div>
                  <h3>👥 Clientes (CRM)</h3>
                  <p className={styles.infoText} style={{ margin: '4px 0 0 0' }}>
                    Consulte clientes PF e PJ, acompanhe LTV, histórico de compras, endereços e anotações internas na ficha completa.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={carregarClientesCrm}
                  className={styles.btnSecondary}
                  disabled={clientesLoading}
                >
                  {clientesLoading ? 'Atualizando...' : '🔄 Atualizar Clientes'}
                </button>
              </div>

              <div className={styles.orderSummaryCards} style={{ marginTop: '20px' }}>
                <div className={styles.orderSummaryCard}>
                  <span className={styles.orderSummaryLabel}>Total de Clientes</span>
                  <span className={styles.orderSummaryValue}>{clientesCrmList.length}</span>
                </div>
                <div className={styles.orderSummaryCard}>
                  <span className={styles.orderSummaryLabel}>Clientes Ativos</span>
                  <span className={styles.orderSummaryValue} style={{ color: '#059669' }}>
                    {clientesCrmList.filter(c => c.ativo !== false).length}
                  </span>
                </div>
                <div className={styles.orderSummaryCard}>
                  <span className={styles.orderSummaryLabel}>Cadastros PJ</span>
                  <span className={styles.orderSummaryValue} style={{ color: '#8f7254' }}>
                    {clientesCrmList.filter(c => Boolean(c.empresa)).length}
                  </span>
                </div>
                <div className={styles.orderSummaryCard}>
                  <span className={styles.orderSummaryLabel}>LTV Acumulado</span>
                  <span className={styles.orderSummaryValue} style={{ color: '#2563eb' }}>
                    {ltvTotalCrm.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                  </span>
                </div>
              </div>

              <div className={styles.crmFilterBar}>
                <input
                  type="text"
                  className={styles.crmSearchInput}
                  placeholder="🔍 Buscar por nome, razão social, e-mail, telefone, CPF ou CNPJ..."
                  value={clienteSearchQuery}
                  onChange={e => setClienteSearchQuery(e.target.value)}
                />

                <select
                  value={clienteTipoFilter}
                  onChange={e => setClienteTipoFilter(e.target.value as 'todos' | 'PF' | 'PJ')}
                  className={styles.listSelectDropdown}
                >
                  <option value="todos">👤 Todos (PF e PJ)</option>
                  <option value="PF">Pessoa Física (PF)</option>
                  <option value="PJ">Pessoa Jurídica (PJ)</option>
                </select>

                <select
                  value={clienteStatusFilter}
                  onChange={e => setClienteStatusFilter(e.target.value as 'todos' | 'ativos' | 'inativos')}
                  className={styles.listSelectDropdown}
                >
                  <option value="todos">👁️ Todos os Status</option>
                  <option value="ativos">🟢 Ativos</option>
                  <option value="inativos">🔴 Desativados</option>
                </select>
              </div>

              {filteredClientesCrm.length === 0 ? (
                <p className={styles.emptyNotice}>Nenhum cliente encontrado com os filtros informados.</p>
              ) : (
                <div className={styles.dashboardTableWrapper}>
                  <table className={styles.crmTable}>
                    <thead>
                      <tr>
                        <th>Cliente / Empresa</th>
                        <th>Contato</th>
                        <th>Pedidos Pagos</th>
                        <th>LTV</th>
                        <th>Última Compra</th>
                        <th>Status</th>
                        <th>Ações</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredClientesCrm.map(cli => {
                        const isPj = Boolean(cli.empresa);
                        const estaAtivo = cli.ativo !== false;
                        const docExibicao = isPj
                          ? formatarDocumentoAdmin(cli.empresa?.cnpj, 'PJ')
                          : formatarDocumentoAdmin(cli.cpf, 'PF');

                        return (
                          <tr key={cli.id} className={!estaAtivo ? styles.crmRowInactive : ''}>
                            <td>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                <strong>{cli.nome} {cli.sobrenome}</strong>
                                <span className={isPj ? styles.crmBadgePj : styles.crmBadgePf}>
                                  {isPj ? 'PJ' : 'PF'}
                                </span>
                              </div>
                              <span className={styles.crmSubMeta}>
                                {isPj && cli.empresa?.razaoSocial ? `${cli.empresa.razaoSocial} · ` : ''}
                                {docExibicao || 'Doc. não informado'}
                              </span>
                            </td>
                            <td>
                              <span className={styles.crmSubMeta} style={{ color: '#1e293b' }}>
                                {cli.email}
                              </span>
                              <span className={styles.crmSubMeta}>
                                {cli.telefone || 'Telefone não informado'}
                              </span>
                            </td>
                            <td>
                              <strong>{cli.totalPedidosPagos}</strong> / {cli.totalPedidos}
                            </td>
                            <td className={styles.crmLtvText}>
                              {Number(cli.ltv || 0).toLocaleString('pt-BR', {
                                style: 'currency',
                                currency: 'BRL',
                              })}
                            </td>
                            <td>
                              {cli.ultimoPedidoData
                                ? new Date(cli.ultimoPedidoData).toLocaleDateString('pt-BR')
                                : '—'}
                            </td>
                            <td>
                              <span className={estaAtivo ? styles.crmStatusAtivo : styles.crmStatusInativo}>
                                {estaAtivo ? 'Ativo' : 'Desativado'}
                              </span>
                            </td>
                            <td>
                              <button
                                type="button"
                                className={styles.btnEditTable}
                                onClick={() => abrirFichaCliente(cli.id)}
                              >
                                📂 Abrir Ficha
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        )}

        {activeTab === 'dashboard' && (
          <div className={styles.singleContainer}>
            <section className={styles.card}>
              <div className={styles.headerBetween}>
                <h3>Dashboard de Estoque</h3>
                <button type="button" onClick={() => { carregarDashboard(); carregarLogsAtividade(); }} className={styles.btnSecondary} disabled={dashboardLoading}>
                  {dashboardLoading ? 'Atualizando...' : '🔄 Atualizar Dados'}
                </button>
              </div>
              <p className={styles.infoText}>Visão geral dos indicadores e últimas movimentações do estoque.</p>

              {dashboardLoading && !dashboardData ? (
                <p className={styles.emptyNotice}>Carregando dados do dashboard...</p>
              ) : dashboardData ? (
                <>
                  <div className={styles.dashboardCardsGrid}>
                    <div className={styles.dashboardStatCard}>
                      <p className={styles.dashboardStatLabel}>Produtos Ativos</p>
                      <p className={styles.dashboardStatValuePrimary}>{dashboardData.cards.totalProdutosAtivos}</p>
                    </div>

                    <div className={styles.dashboardStatCard}>
                      <p className={styles.dashboardStatLabel}>Volume Total em Estoque</p>
                      <p className={styles.dashboardStatValueBlue}>{dashboardData.cards.quantidadeFisicaTotal}</p>
                    </div>

                    <div className={styles.dashboardStatCard}>
                      <p className={styles.dashboardStatLabel}>Entradas (Este Mês)</p>
                      <p className={styles.dashboardStatValueGreen}>+{dashboardData.cards.entradasNoMes}</p>
                    </div>

                    <div className={styles.dashboardStatCard}>
                      <p className={styles.dashboardStatLabel}>Saídas (Este Mês)</p>
                      <p className={styles.dashboardStatValueRed}>-{dashboardData.cards.saidasNoMes}</p>
                    </div>
                  </div>

                  <div className={styles.listSectionWrapper} style={{ marginTop: '30px', display: 'flex', flexDirection: 'column', gap: '20px' }}>

                    <div style={{ background: '#fff', padding: '20px', borderRadius: '8px', boxShadow: '0 1px 3px rgba(0,0,0,0.1)' }}>
                      <h4 className={styles.listSubheading}>📈 Evolução Diária de Entradas vs Saídas</h4>
                      <div style={{ width: '100%', height: 280 }}>
                        <ResponsiveContainer width="100%" height="100%">
                          <LineChart data={dashboardData.historicoMensal}>
                            <XAxis dataKey="dia" stroke="#64748b" />
                            <YAxis stroke="#64748b" />
                            <Tooltip contentStyle={{ background: '#1e293b', color: '#fff', borderRadius: '6px' }} />
                            <Legend />
                            <Line type="monotone" dataKey="entradas" name="Entradas" stroke="#10b981" strokeWidth={2} />
                            <Line type="monotone" dataKey="saidas" name="Saídas" stroke="#ef4444" strokeWidth={2} />
                          </LineChart>
                        </ResponsiveContainer>
                      </div>
                    </div>

                    <div style={{ background: '#fff', padding: '20px', borderRadius: '8px', boxShadow: '0 1px 3px rgba(0,0,0,0.1)' }}>
                      <h4 className={styles.listSubheading}>📅 Volume Total por Mês (Entradas vs Saídas)</h4>
                      <div style={{ width: '100%', height: 280 }}>
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={dashboardData.volumePorMes}>
                            <XAxis dataKey="mes" stroke="#64748b" />
                            <YAxis stroke="#64748b" />
                            <Tooltip contentStyle={{ background: '#1e293b', color: '#fff', borderRadius: '6px' }} />
                            <Legend />
                            <Bar dataKey="entradas" name="Entradas" fill="#10b981" radius={[4, 4, 0, 0]} />
                            <Bar dataKey="saidas" name="Saídas" fill="#ef4444" radius={[4, 4, 0, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>

                    <div className={styles.chartsGridRow} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '20px', width: '100%' }}>

                      <div style={{ background: '#fff', padding: '16px', borderRadius: '8px', boxShadow: '0 1px 3px rgba(0,0,0,0.1)', minWidth: 0 }}>
                        <h4 className={styles.listSubheading} style={{ marginBottom: '12px', fontSize: '1rem' }}>🥧 Estoque por Categoria</h4>
                        <div style={{ width: '100%', height: 260 }}>
                          <ResponsiveContainer width="100%" height="100%">
                            <PieChart>
                              <Pie
                                data={dashboardData.distribuicaoCategorias || []}
                                dataKey="value"
                                nameKey="name"
                                cx="50%"
                                cy="50%"
                                outerRadius={70}
                                fill="#6366f1"
                                label={({ name, percent }: { name?: string; percent?: number }) =>
                                  `${name || ''}: ${((percent || 0) * 100).toFixed(0)}%`
                                }
                              >
                                {dashboardData.distribuicaoCategorias?.map((_, index) => (
                                  <Cell key={`cell-${index}`} fill={['#3b82f6', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6'][index % 5]} />
                                ))}
                              </Pie>
                              <Tooltip formatter={(value: any) => [`${value} un`, 'Estoque']} />
                              <Legend />
                            </PieChart>
                          </ResponsiveContainer>
                        </div>
                      </div>

                      <div style={{ background: '#fff', padding: '16px', borderRadius: '8px', boxShadow: '0 1px 3px rgba(0,0,0,0.1)', minWidth: 0 }}>
                        <h4 className={styles.listSubheading} style={{ marginBottom: '12px', fontSize: '1rem' }}>⚠️ Top Produtos com Menor Estoque</h4>
                        <div style={{ width: '100%', height: 260 }}>
                          <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={dashboardData.produtosCriticos} layout="vertical" margin={{ top: 5, right: 10, left: 0, bottom: 5 }}>
                              <XAxis type="number" stroke="#64748b" />
                              <YAxis dataKey="nome" type="category" width={90} stroke="#64748b" tick={{ fontSize: 10 }} />
                              <Tooltip contentStyle={{ background: '#1e293b', color: '#fff', borderRadius: '6px' }} />
                              <Bar dataKey="estoque" name="Qtd Atual" fill="#f59e0b" radius={[0, 4, 4, 0]} />
                            </BarChart>
                          </ResponsiveContainer>
                        </div>
                      </div>

                    </div>

                    <div style={{ background: '#fff', padding: '20px', borderRadius: '8px', boxShadow: '0 1px 3px rgba(0,0,0,0.1)' }}>
                      <h4 className={styles.listSubheading}>📤 Volume de Saídas por Motivo (Mês Atual)</h4>
                      <div style={{ width: '100%', height: 260 }}>
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={dashboardData.saidasPorMotivo}>
                            <XAxis dataKey="motivo" stroke="#64748b" />
                            <YAxis stroke="#64748b" />
                            <Tooltip contentStyle={{ background: '#1e293b', color: '#fff', borderRadius: '6px' }} />
                            <Bar dataKey="quantidade" name="Qtd Saída" fill="#ef4444" radius={[4, 4, 0, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>

                  </div>

                  <div className={styles.dashboardLogsContainer}>
                    <div className={`${styles.headerBetween} ${styles.dashboardLogsHeader}`}>
                      <h4 className={`${styles.listSubheading} ${styles.dashboardLogsHeaderTitle}`}>🛡️ Últimas Ações do Sistema</h4>
                      <button
                        type="button"
                        onClick={() => setActiveTab('logs')}
                        className={styles.dashboardLogsLinkButton}
                      >
                        Ver todos os logs →
                      </button>
                    </div>
                    {logsList.length === 0 ? (
                      <p className={styles.emptyNotice}>Nenhuma ação recente registrada.</p>
                    ) : (
                      <div className={styles.form}>
                        {logsList.slice(0, 5).map((log) => (
                          <div key={log.id} className={styles.dashboardLogItem}>
                            <div>
                              <strong className={styles.dashboardLogTextBold}>{log.admin?.nome || 'Admin'}</strong>{' '}
                              <span className={styles.dashboardLogTextSpan}>{log.acao}</span>
                            </div>
                            <span className={styles.dashboardLogDateSpan}>
                              {new Date(log.data).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className={styles.listSectionWrapper}>
                    <h4 className={styles.listSubheading}>Últimas Movimentações</h4>
                    {dashboardData.ultimasMovimentacoes.length === 0 ? (
                      <p className={styles.emptyNotice}>Nenhuma movimentação registrada recentemente.</p>
                    ) : (
                      <div className={styles.dashboardTableWrapper}>
                        <table className={styles.dashboardTableElement}>
                          <thead>
                            <tr className={styles.dashboardTableHeaderRow}>
                              <th className={styles.dashboardTableCell}>Data</th>
                              <th className={styles.dashboardTableCell}>Produto</th>
                              <th className={styles.dashboardTableCell}>Variação (Cor / Tam)</th>
                              <th className={styles.dashboardTableCell}>Tipo</th>
                              <th className={styles.dashboardTableCell}>Qtd</th>
                              <th className={styles.dashboardTableCell}>Motivo</th>
                              <th className={styles.dashboardTableCell}>Responsável</th>
                            </tr>
                          </thead>
                          <tbody>
                            {dashboardData.ultimasMovimentacoes.map((item) => (
                              <tr key={item.id} style={{ borderBottom: '1px solid #e2e8f0' }}>
                                <td className={styles.dashboardTableDateCell}>
                                  {new Date(item.data).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                                </td>
                                <td className={styles.dashboardTableProductCell}>
                                  {item.produto?.nome || item.produto?.name || 'Produto'}
                                </td>
                                <td className={styles.dashboardTableVariationCell}>
                                  {item.corNome} / {item.tamanho}
                                </td>
                                <td className={styles.dashboardTableCell}>
                                  <span className={item.tipo === 'ENTRADA' ? styles.motivoTipoBadgeEntrada : styles.motivoTipoBadgeSaida}>
                                    {item.tipo}
                                  </span>
                                </td>
                                <td className={item.tipo === 'ENTRADA' ? styles.dashboardTableQuantityGreen : styles.dashboardTableQuantityRed}>
                                  {item.tipo === 'ENTRADA' ? `+${item.quantidade}` : `-${item.quantidade}`}
                                </td>
                                <td className={styles.dashboardTableReasonCell}>{item.motivo?.nome || '—'}</td>
                                <td className={styles.dashboardTableAdminCell}>
                                  {item.admin?.nome || 'Administrador'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <p className={`${styles.emptyNotice} ${styles.dashboardErrorNotice}`}>Erro ao carregar dados do dashboard.</p>
              )}
            </section>
          </div>
        )}

        {activeTab === 'relatorio-vendas' && (
          <div className={styles.singleContainer}>
            <RelatorioVendas apiUrl={API_URL} />
          </div>
        )}

        {activeTab === 'pedidos' && (
          <div className={styles.singleContainer}>
            <section className={styles.card}>
              <div className={styles.headerBetween}>
                <div>
                  <h3>🛍️ Gerenciador de Pedidos e Vendas</h3>
                  <p className={styles.infoText} style={{ margin: '4px 0 0 0' }}>Acompanhe as compras realizadas na e-commerce, registre vendas de balcão/WhatsApp, emita NF-e e gerencie a expedição.</p>
                </div>
                <div className={styles.headerActionsRow}>
                  <button
                    type="button"
                    onClick={() => setVendaBalcaoOpen(true)}
                    className={styles.btnVendaBalcao}
                  >
                    ➕ Nova Venda no Balcão / WhatsApp
                  </button>
                  <button type="button" onClick={carregarPedidos} className={styles.btnSecondary} disabled={pedidosLoading}>
                    {pedidosLoading ? 'Atualizando...' : '🔄 Atualizar Pedidos'}
                  </button>
                </div>
              </div>

              {pedidosPagosAposExpiracaoCount > 0 && (
                <div className={styles.latePaymentBanner}>
                  <div className={styles.latePaymentBannerContent}>
                    <span className={styles.latePaymentBannerTitle}>
                      🚨 ALERTA CRÍTICO: {pedidosPagosAposExpiracaoCount} pedido(s) pago(s) após expiração (&gt; 48h)
                    </span>
                    <span className={styles.latePaymentBannerText}>
                      O Mercado Pago aprovou o pagamento depois que a reserva de estoque expirou. Confira o pagamento e o saldo atual antes de liberar o envio.
                    </span>
                  </div>
                  <button
                    type="button"
                    className={styles.btnCriticalFilter}
                    onClick={() =>
                      setPedidoStatusFilter(prev =>
                        prev === 'PAGO_APOS_EXPIRACAO' ? 'todos' : 'PAGO_APOS_EXPIRACAO'
                      )
                    }
                  >
                    {pedidoStatusFilter === 'PAGO_APOS_EXPIRACAO'
                      ? 'Mostrar Todos os Pedidos'
                      : 'Filtrar Críticos Agora'}
                  </button>
                </div>
              )}

              <div className={styles.orderSummaryCards} style={{ marginTop: '20px' }}>
                <div className={styles.orderSummaryCard}>
                  <span className={styles.orderSummaryLabel}>Total de Pedidos</span>
                  <span className={styles.orderSummaryValue}>{pedidosList.length}</span>
                </div>
                <div className={styles.orderSummaryCard}>
                  <span className={styles.orderSummaryLabel}>Pagos / Confirmados</span>
                  <span className={styles.orderSummaryValue} style={{ color: '#2563eb' }}>
                    {pedidosList.filter(p => p.status === 'PAGO').length}
                  </span>
                </div>
                <div className={styles.orderSummaryCard}>
                  <span className={styles.orderSummaryLabel}>Em Separação</span>
                  <span className={styles.orderSummaryValue} style={{ color: '#d97706' }}>
                    {pedidosList.filter(p => p.status === 'EM_SEPARACAO').length}
                  </span>
                </div>
                <div className={styles.orderSummaryCard}>
                  <span className={styles.orderSummaryLabel}>Faturamento Vendas</span>
                  <span className={styles.orderSummaryValue} style={{ color: '#059669' }}>
                    R$ {totalVendasRealizadas.toFixed(2)}
                  </span>
                </div>
              </div>

              <div className={styles.orderFilterBar}>
                <input
                  type="text"
                  className={styles.orderSearchInput}
                  placeholder="🔍 Buscar por nome do cliente, CPF/CNPJ, e-mail ou código do pedido..."
                  value={pedidoSearchQuery}
                  onChange={e => setPedidoSearchQuery(e.target.value)}
                />

                <select
                  value={pedidoStatusFilter}
                  onChange={e => setPedidoStatusFilter(e.target.value)}
                  className={styles.listSelectDropdown}
                >
                  <option value="todos">👁️ Todos os Status</option>
                  <option value="PAGO_APOS_EXPIRACAO">🚨 Pago Após 48h (Crítico)</option>
                  <option value="PENDENTE">⏳ Pendentes</option>
                  <option value="PAGO">💳 Pagos</option>
                  <option value="ESTORNO_PARCIAL">↩️ Estorno Parcial</option>
                  <option value="EM_SEPARACAO">📦 Em Separação</option>
                  <option value="ENVIADO">🚚 Enviados</option>
                  <option value="ENTREGUE">✅ Entregues</option>
                  <option value="CANCELADO">❌ Cancelados</option>
                </select>
              </div>

              {pedidosSelecionados.length > 0 && (
                <div className={styles.orderBulkBar}>
                  <span className={styles.orderBulkInfo}>
                    {pedidosSelecionados.length} pedido(s) selecionado(s)
                  </span>
                  <div className={styles.orderBulkActions}>
                    <button
                      type="button"
                      className={styles.btnPrimary}
                      style={{ padding: '7px 14px', fontSize: '0.82rem' }}
                      disabled={emitindoLote}
                      onClick={handleEmitirNfeEmLote}
                    >
                      {emitindoLote ? '⏳ Enfileirando...' : '🧾 Emitir NF-e dos selecionados'}
                    </button>
                    <button
                      type="button"
                      className={styles.btnSecondary}
                      style={{ padding: '7px 12px', fontSize: '0.82rem' }}
                      onClick={handleAbrirDanfesSelecionadas}
                    >
                      📄 Abrir DANFEs autorizadas
                    </button>
                    <button
                      type="button"
                      className={styles.btnSecondary}
                      style={{ padding: '7px 12px', fontSize: '0.82rem' }}
                      onClick={() => setPedidosSelecionados([])}
                    >
                      ✕ Limpar seleção
                    </button>
                  </div>
                </div>
              )}

              {filteredPedidos.length === 0 ? (
                <p className={styles.emptyNotice}>Nenhum pedido encontrado com os filtros selecionados.</p>
              ) : (
                <div className={styles.dashboardTableWrapper}>
                  <table className={styles.orderTable}>
                    <thead>
                      <tr>
                        <th style={{ width: '36px' }}>
                          <input
                            type="checkbox"
                            checked={todosFiltradosSelecionados}
                            onChange={() => alternarSelecionarTodosFiltrados(filteredPedidos)}
                            title="Selecionar todos os pedidos filtrados"
                          />
                        </th>
                        <th>Cód. Pedido</th>
                        <th>Data</th>
                        <th>Cliente / Faturamento</th>
                        <th>Valor Total</th>
                        <th>Status Atual</th>
                        <th>NF-e</th>
                        <th>Alterar Status</th>
                        <th>Ações</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredPedidos.map(pedido => {
                        const valorTotal = getValorTotalPedido(pedido);
                        const dataFormatada = formatarDataPedido(pedido);
                        const codExibicao = pedido.codigoPedido || (pedido.id ? pedido.id.slice(0, 8) : '—');
                        const isPJ = pedido.tipoFaturamento === 'PJ';
                        const docFormatado = formatarDocumentoAdmin(pedido.cpf || pedido.clienteCpf, pedido.tipoFaturamento);
                        const estaSelecionado = pedidosSelecionados.includes(pedido.id);
                        const podeEstornar = ['PAGO', 'ESTORNO_PARCIAL', 'EM_SEPARACAO', 'ENVIADO', 'PAGO_APOS_EXPIRACAO'].includes(pedido.status);

                        return (
                          <tr
                            key={pedido.id}
                            style={pedido.status === 'PAGO_APOS_EXPIRACAO' ? { backgroundColor: '#fef2f2' } : undefined}
                          >
                            <td>
                              <input
                                type="checkbox"
                                checked={estaSelecionado}
                                onChange={() => alternarSelecaoPedido(pedido.id)}
                                aria-label={`Selecionar pedido ${codExibicao}`}
                              />
                            </td>
                            <td>
                              <strong>#{codExibicao}</strong>
                            </td>
                            <td>
                              {dataFormatada}
                            </td>
                            <td>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                <strong>{pedido.clienteNome || 'Cliente Não Identificado'}</strong>
                                {pedido.tipoFaturamento && (
                                  <span
                                    style={{
                                      fontSize: '0.7rem',
                                      fontWeight: 700,
                                      padding: '2px 6px',
                                      borderRadius: '4px',
                                      backgroundColor: isPJ ? '#faf6f1' : '#f1f5f9',
                                      color: isPJ ? '#8f7254' : '#475569',
                                      border: isPJ ? '1px solid #D7B796' : '1px solid #cbd5e1',
                                    }}
                                  >
                                    {isPJ ? 'PJ' : 'PF'}
                                  </span>
                                )}
                              </div>
                              <span style={{ display: 'block', fontSize: '0.78rem', color: '#64748b', overflowWrap: 'anywhere' }}>
                                {pedido.clienteEmail}
                                {docFormatado ? ` · ${isPJ ? 'CNPJ' : 'CPF'}: ${docFormatado}` : ''}
                              </span>
                            </td>
                            <td>
                              <strong style={{ color: '#0f172a', whiteSpace: 'nowrap' }}>R$ {valorTotal.toFixed(2)}</strong>
                              {Number(pedido.valorEstornado || 0) > 0 && (
                                <span style={{ display: 'block', fontSize: '0.72rem', color: '#b91c1c', fontWeight: 700 }}>
                                  Estornado: R$ {Number(pedido.valorEstornado).toFixed(2)}
                                </span>
                              )}
                            </td>
                            <td>
                              {renderBadgeStatusPedido(pedido.status)}
                            </td>
                            <td>
                              {renderBadgeStatusNfe(pedido)}
                            </td>
                            <td>
                              <select
                                value={pedido.status}
                                onChange={(e) => handleUpdateStatusPedido(pedido.id, e.target.value as Pedido['status'])}
                                className={styles.orderSelectStatus}
                              >
                                {pedido.status === 'PAGO_APOS_EXPIRACAO' && (
                                  <option value="PAGO_APOS_EXPIRACAO">🚨 Pago Após 48h</option>
                                )}
                                <option value="PENDENTE">Pendente</option>
                                <option value="PAGO">Pago</option>
                                <option value="ESTORNO_PARCIAL">Estorno Parcial</option>
                                <option value="EM_SEPARACAO">Em Separação</option>
                                <option value="ENVIADO">Enviado</option>
                                <option value="ENTREGUE">Entregue</option>
                                <option value="CANCELADO">Cancelado</option>
                              </select>
                            </td>
                            <td>
                              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                                <button
                                  type="button"
                                  className={styles.btnEditTable}
                                  onClick={() => abrirDetalhesPedido(pedido)}
                                >
                                  👁️ Ver Detalhes
                                </button>
                                {podeEstornar && (
                                  <button
                                    type="button"
                                    className={styles.btnDeleteTable}
                                    onClick={() => abrirModalCancelamentoEstorno(pedido)}
                                    title="Cancelar pedido e realizar estorno no Mercado Pago"
                                  >
                                    💸 Estornar
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {selectedOrderDetails && (
              <div className={styles.modalOverlay} onClick={() => setSelectedOrderDetails(null)}>
                <div className={styles.modalContentBox} onClick={e => e.stopPropagation()} style={{ maxWidth: '820px' }}>
                  <button className={styles.modalCloseButton} onClick={() => setSelectedOrderDetails(null)}>✕</button>

                  <div className={styles.orderModalHeader}>
                    <div style={{ minWidth: 0 }}>
                      <h3 style={{ fontSize: '1.25rem', color: '#0f172a', margin: 0, overflowWrap: 'anywhere' }}>
                        Detalhes do Pedido #{selectedOrderDetails.codigoPedido || selectedOrderDetails.id}
                      </h3>
                      <p className={styles.infoText} style={{ margin: '2px 0 0 0' }}>
                        Realizado em {formatarDataPedido(selectedOrderDetails)}
                      </p>
                    </div>
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexShrink: 0, flexWrap: 'wrap' }}>
                      {renderBadgeStatusPedido(selectedOrderDetails.status)}
                      {renderBadgeStatusNfe(selectedOrderDetails)}
                      {['PAGO', 'ESTORNO_PARCIAL', 'EM_SEPARACAO', 'ENVIADO', 'PAGO_APOS_EXPIRACAO'].includes(selectedOrderDetails.status) && (
                        <button
                          type="button"
                          className={styles.btnRefundDanger}
                          onClick={() => abrirModalCancelamentoEstorno(selectedOrderDetails)}
                        >
                          ❌ Cancelar / Estornar no MP
                        </button>
                      )}
                    </div>
                  </div>

                  <div className={styles.orderDetailsGrid}>

                    {/* ============================================================
                        TAREFA 7: RESOLUÇÃO DE PAGAMENTO APROVADO APÓS EXPIRAÇÃO (> 48H)
                       ============================================================ */}
                    {selectedOrderDetails.status === 'PAGO_APOS_EXPIRACAO' && (
                      <div className={styles.criticalResolutionBox}>
                        <div className={styles.criticalResolutionHeader}>
                          <h4 className={styles.criticalResolutionTitle}>
                            🚨 Pagamento Aprovado Após Expiração (&gt; 48h) — Conferência Obrigatória
                          </h4>
                          {(() => {
                            const linkWpp = gerarLinkWhatsappCliente(selectedOrderDetails);
                            return linkWpp ? (
                              <a
                                href={linkWpp}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={styles.btnWhatsappClient}
                              >
                                💬 Falar com Cliente no WhatsApp
                              </a>
                            ) : null;
                          })()}
                        </div>

                        <p style={{ fontSize: '0.84rem', color: '#7f1d1d', marginTop: 0, marginBottom: '12px' }}>
                          Este pedido havia sido cancelado automaticamente após 48h, mas o Mercado Pago notificou pagamento aprovado. Confira o pagamento na API do MP e o saldo atual de estoque antes de liberar o envio.
                        </p>

                        <div className={styles.criticalActionsToolbar}>
                          <button
                            type="button"
                            className={styles.btnSecondary}
                            disabled={verificandoMpLoading}
                            onClick={() => handleConferirPagamentoMercadoPago(selectedOrderDetails.id)}
                          >
                            {verificandoMpLoading ? '⏳ Consultando MP...' : '🔍 1. Conferir Pagamento no Mercado Pago'}
                          </button>

                          <button
                            type="button"
                            className={styles.btnSecondary}
                            disabled={checandoEstoqueLoading}
                            onClick={() => handleChecarEstoquePedidoTardio(selectedOrderDetails.id)}
                          >
                            {checandoEstoqueLoading ? '⏳ Checando Estoque...' : '📦 2. Checar Saldo no Estoque Atual'}
                          </button>

                          <button
                            type="button"
                            className={styles.btnSuccess}
                            style={{ padding: '8px 14px', fontSize: '0.82rem' }}
                            disabled={
                              confirmandoLiberacaoLoading ||
                              (resultadoChecagemEstoque !== null && !resultadoChecagemEstoque.estoqueCompleto)
                            }
                            onClick={() => handleConfirmarLiberarEnvioTardio(selectedOrderDetails.id)}
                          >
                            {confirmandoLiberacaoLoading
                              ? '⏳ Liberando...'
                              : '✅ 3. Confirmar e Liberar Envio'}
                          </button>

                          <button
                            type="button"
                            className={styles.btnEditTable}
                            style={{ flex: 'none', padding: '8px 14px', fontSize: '0.82rem' }}
                            onClick={() => setModoAjusteItensPedido(prev => !prev)}
                          >
                            {modoAjusteItensPedido ? 'Fechar Ajuste de Itens' : '✏️ Ajustar Itens + Estorno Parcial'}
                          </button>

                          <button
                            type="button"
                            className={styles.btnRefundDanger}
                            onClick={() => abrirModalCancelamentoEstorno(selectedOrderDetails)}
                          >
                            ❌ Cancelar e Estornar 100% no MP
                          </button>
                        </div>

                        {resultadoVerificacaoMp && (
                          <div className={styles.mpVerificationCard}>
                            <strong>💳 Retorno Real da API Mercado Pago:</strong>
                            <div style={{ marginTop: '6px', display: 'flex', gap: '16px', flexWrap: 'wrap' }}>
                              <span>ID Pagamento: <code>{resultadoVerificacaoMp.paymentId}</code></span>
                              <span>Status MP: <strong>{resultadoVerificacaoMp.status.toUpperCase()}</strong></span>
                              <span>Valor Pago: <strong>R$ {Number(resultadoVerificacaoMp.transactionAmount || 0).toFixed(2)}</strong></span>
                              {resultadoVerificacaoMp.paymentMethodId && (
                                <span>Meio: <strong>{resultadoVerificacaoMp.paymentMethodId.toUpperCase()}</strong></span>
                              )}
                            </div>
                          </div>
                        )}

                        {resultadoChecagemEstoque && (
                          <div>
                            <strong style={{ fontSize: '0.85rem', color: resultadoChecagemEstoque.estoqueCompleto ? '#166534' : '#9f1239' }}>
                              {resultadoChecagemEstoque.estoqueCompleto
                                ? '✅ Estoque completo disponível! Você já pode clicar em "Confirmar e Liberar Envio".'
                                : '⚠️ Atenção: Um ou mais itens esgotaram após a expiração! Fale com a cliente no WhatsApp para ajustar o pedido ou estornar.'}
                            </strong>

                            <div className={styles.stockCheckList}>
                              {resultadoChecagemEstoque.itens.map((it, i) => (
                                <div
                                  key={it.itemId || i}
                                  className={it.disponivel ? styles.stockCheckItemOk : styles.stockCheckItemMissing}
                                >
                                  <div>
                                    <strong>{it.nomeProduto}</strong>
                                    {it.corNome || it.tamanho ? (
                                      <span> ({it.corNome || 'Padrão'} / {it.tamanho || 'Único'})</span>
                                    ) : null}
                                  </div>
                                  <div>
                                    Pedido: <strong>{it.quantidadePedida} un</strong> | Saldo Atual: <strong>{it.estoqueAtual} un</strong>{' '}
                                    {it.disponivel ? '✅ OK' : `❌ Faltam ${it.faltante} un`}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {modoAjusteItensPedido && (
                          <div className={styles.adjustOrderBox}>
                            <strong style={{ display: 'block', marginBottom: '8px', color: '#0f172a', fontSize: '0.9rem' }}>
                              ✏️ Ajustar Quantidades / Remover Itens Esgotados e Estornar Diferença no Mercado Pago
                            </strong>

                            {(selectedOrderDetails.itens || []).map(item => {
                              const qtdAtual = quantidadesAjustadas[item.id] ?? item.quantidade;
                              return (
                                <div key={item.id} className={styles.adjustItemRow}>
                                  <div style={{ flex: 1, minWidth: '180px' }}>
                                    <strong>{item.nomeProduto || item.produtoNome}</strong>
                                    <span style={{ display: 'block', fontSize: '0.78rem', color: '#64748b' }}>
                                      Cor: {item.corNome || 'Padrão'} | Tam: {item.tamanho || item.tamanhoNome || 'Único'} | Unitário: R$ {Number(item.precoUnitario).toFixed(2)}
                                    </span>
                                  </div>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <label style={{ fontSize: '0.8rem', color: '#475569' }}>Qtd final (0 remove):</label>
                                    <input
                                      type="number"
                                      min={0}
                                      max={item.quantidade}
                                      value={qtdAtual}
                                      onChange={e =>
                                        setQuantidadesAjustadas(prev => ({
                                          ...prev,
                                          [item.id]: Math.max(0, Number(e.target.value)),
                                        }))
                                      }
                                      className={styles.adjustQtyInput}
                                    />
                                  </div>
                                </div>
                              );
                            })}

                            {(() => {
                              const subtotalNovo = (selectedOrderDetails.itens || []).reduce((acc, item) => {
                                const q = quantidadesAjustadas[item.id] ?? item.quantidade;
                                return acc + q * Number(item.precoUnitario);
                              }, 0);
                              const frete = getFretePedido(selectedOrderDetails);
                              const novoTotal = subtotalNovo + frete;
                              const diferenca = Math.max(0, getValorTotalPedido(selectedOrderDetails) - novoTotal);

                              return (
                                <div className={styles.refundSummaryBox}>
                                  <span>Total Original Pago: <strong>R$ {getValorTotalPedido(selectedOrderDetails).toFixed(2)}</strong></span>
                                  <span>Novo Total do Pedido (com frete): <strong>R$ {novoTotal.toFixed(2)}</strong></span>
                                  <span style={{ color: '#b91c1c' }}>
                                    Diferença a Estornar no Mercado Pago: <strong>R$ {diferenca.toFixed(2)}</strong>
                                  </span>
                                </div>
                              );
                            })()}

                            <div className={styles.group} style={{ marginBottom: '12px' }}>
                              <label>Motivo do Ajuste / Acordo com Cliente (Auditoria)</label>
                              <input
                                type="text"
                                placeholder="Ex: Item X esgotou após 48h; cliente concordou em manter o restante e receber estorno parcial"
                                value={motivoAjustePedido}
                                onChange={e => setMotivoAjustePedido(e.target.value)}
                              />
                            </div>

                            <button
                              type="button"
                              className={styles.btnPrimary}
                              disabled={salvandoAjustePedido}
                              onClick={() => handleSalvarAjusteItensEEstornoParcial(selectedOrderDetails)}
                            >
                              {salvandoAjustePedido
                                ? '⏳ Processando Ajuste e Estorno...'
                                : '💾 Confirmar Ajuste, Estornar Diferença no MP e Liberar Envio'}
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {/* ============================================================
                        INFORMAÇÃO DE ESTORNO JÁ REALIZADO (SE HOUVER)
                       ============================================================ */}
                    {(Number(selectedOrderDetails.valorEstornado || 0) > 0 || selectedOrderDetails.motivoCancelamento) && (
                      <div className={styles.orderInfoBlock} style={{ backgroundColor: '#fef2f2', borderColor: '#fecaca' }}>
                        <h4 className={styles.orderInfoTitle} style={{ color: '#991b1b', borderColor: '#fecaca' }}>
                          💸 Registro de Cancelamento / Estorno Mercado Pago
                        </h4>
                        <div className={styles.orderFieldsGrid}>
                          {Number(selectedOrderDetails.valorEstornado || 0) > 0 && (
                            <div className={styles.orderFieldItem}>
                              <span className={styles.orderFieldLabel}>Valor Estornado no MP:</span>
                              <span className={styles.orderFieldValue} style={{ color: '#b91c1c', fontWeight: 700 }}>
                                R$ {Number(selectedOrderDetails.valorEstornado).toFixed(2)}
                              </span>
                            </div>
                          )}
                          {selectedOrderDetails.motivoCancelamento && (
                            <div className={styles.orderFieldItem} style={{ gridColumn: '1 / -1' }}>
                              <span className={styles.orderFieldLabel}>Motivo Registrado:</span>
                              <span className={styles.orderFieldValue}>{selectedOrderDetails.motivoCancelamento}</span>
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    <div className={styles.orderInfoBlock} style={{ backgroundColor: '#f8fafc', borderColor: '#cbd5e1' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap', marginBottom: '10px' }}>
                        <h4 className={styles.orderInfoTitle} style={{ margin: 0, borderBottom: 'none', paddingBottom: 0 }}>
                          🧾 Nota Fiscal Eletrônica (NF-e · Bling)
                        </h4>

                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                          {selectedOrderDetails.blingNfeId && (
                            <button
                              type="button"
                              className={styles.btnSecondary}
                              style={{ padding: '6px 12px', fontSize: '0.8rem' }}
                              disabled={sincronizandoNfeId === selectedOrderDetails.id}
                              onClick={() => handleSincronizarNfePedido(selectedOrderDetails.id)}
                            >
                              {sincronizandoNfeId === selectedOrderDetails.id ? 'Sincronizando...' : '↻ Sincronizar'}
                            </button>
                          )}

                          <button
                            type="button"
                            className={styles.btnPrimary}
                            style={{ width: 'auto', padding: '6px 14px', fontSize: '0.82rem' }}
                            disabled={
                              emitindoNfeId === selectedOrderDetails.id ||
                              selectedOrderDetails.nfeStatus === 'FILA' ||
                              selectedOrderDetails.nfeStatus === 'PROCESSANDO'
                            }
                            onClick={() => handleEmitirNfePedido(selectedOrderDetails.id)}
                          >
                            {emitindoNfeId === selectedOrderDetails.id
                              ? 'Enfileirando...'
                              : selectedOrderDetails.nfeStatus === 'FILA'
                                ? '🕒 Na fila'
                                : selectedOrderDetails.nfeStatus === 'PROCESSANDO'
                                  ? '⏳ Processando...'
                                  : selectedOrderDetails.nfeStatus === 'AUTORIZADA' && selectedOrderDetails.chaveAcessoNfe
                                    ? '✅ NF-e Autorizada'
                                    : selectedOrderDetails.blingNfeId
                                      ? '🔄 Reemitir NF-e'
                                      : '🧾 Emitir NF-e'}
                          </button>
                        </div>
                      </div>

                      <div className={styles.orderFieldsGrid}>
                        <div className={styles.orderFieldItem}>
                          <span className={styles.orderFieldLabel}>Número / Série:</span>
                          <span className={styles.orderFieldValue}>
                            {selectedOrderDetails.nfeNumero
                              ? `${selectedOrderDetails.nfeNumero}${selectedOrderDetails.nfeSerie ? ` · Série ${selectedOrderDetails.nfeSerie}` : ''}`
                              : 'Não emitida'}
                          </span>
                        </div>

                        <div className={styles.orderFieldItem}>
                          <span className={styles.orderFieldLabel}>ID na Bling:</span>
                          <span className={styles.orderFieldValue}>
                            {selectedOrderDetails.blingNfeId ? String(selectedOrderDetails.blingNfeId) : '—'}
                          </span>
                        </div>

                        <div className={styles.orderFieldItem} style={{ gridColumn: '1 / -1' }}>
                          <span className={styles.orderFieldLabel}>Chave de Acesso:</span>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                            <code style={{ background: '#fff', padding: '4px 8px', borderRadius: '4px', border: '1px solid #e2e8f0', fontSize: '0.8rem', overflowWrap: 'anywhere' }}>
                              {selectedOrderDetails.chaveAcessoNfe || 'Aguardando autorização da SEFAZ'}
                            </code>
                            {selectedOrderDetails.chaveAcessoNfe && (
                              <button
                                type="button"
                                className={styles.idCopyButton}
                                onClick={() => handleCopyId(selectedOrderDetails.chaveAcessoNfe!)}
                              >
                                {copiedId === selectedOrderDetails.chaveAcessoNfe ? '✅ Copiada!' : '📋 Copiar Chave'}
                              </button>
                            )}
                          </div>
                        </div>
                      </div>

                      {(selectedOrderDetails.nfeLinkDanfe || selectedOrderDetails.nfeLinkXml) && (
                        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginTop: '12px' }}>
                          {selectedOrderDetails.nfeLinkDanfe && (
                            <a
                              href={selectedOrderDetails.nfeLinkDanfe}
                              target="_blank"
                              rel="noopener noreferrer"
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '6px',
                                padding: '7px 14px',
                                borderRadius: '6px',
                                backgroundColor: '#16a34a',
                                color: '#fff',
                                fontWeight: 600,
                                fontSize: '0.82rem',
                                textDecoration: 'none',
                              }}
                            >
                              📄 Abrir / Baixar DANFE (PDF)
                            </a>
                          )}

                          {selectedOrderDetails.nfeLinkXml && (
                            <a
                              href={selectedOrderDetails.nfeLinkXml}
                              target="_blank"
                              rel="noopener noreferrer"
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '6px',
                                padding: '7px 12px',
                                borderRadius: '6px',
                                backgroundColor: '#fff',
                                border: '1px solid #cbd5e1',
                                color: '#334155',
                                fontWeight: 600,
                                fontSize: '0.82rem',
                                textDecoration: 'none',
                              }}
                            >
                              📥 Baixar XML
                            </a>
                          )}
                        </div>
                      )}

                      {selectedOrderDetails.nfeErroMensagem && (
                        <div
                          style={{
                            marginTop: '12px',
                            padding: '10px 12px',
                            borderRadius: '6px',
                            backgroundColor: '#fef2f2',
                            border: '1px solid #fecaca',
                            color: '#991b1b',
                            fontSize: '0.82rem',
                            overflowWrap: 'anywhere',
                          }}
                        >
                          <strong>⚠️ Detalhe / Erro NF-e:</strong> {selectedOrderDetails.nfeErroMensagem}
                        </div>
                      )}
                    </div>

                    <div className={styles.orderInfoBlock}>
                      <h4 className={styles.orderInfoTitle}>
                        👤 Dados do Destinatário / Cliente{' '}
                        {selectedOrderDetails.tipoFaturamento && (
                          <span
                            style={{
                              marginLeft: '4px',
                              fontSize: '0.72rem',
                              padding: '2px 7px',
                              borderRadius: '4px',
                              backgroundColor: selectedOrderDetails.tipoFaturamento === 'PJ' ? '#faf6f1' : '#f1f5f9',
                              color: selectedOrderDetails.tipoFaturamento === 'PJ' ? '#8f7254' : '#475569',
                              border: selectedOrderDetails.tipoFaturamento === 'PJ' ? '1px solid #D7B796' : '1px solid #cbd5e1',
                            }}
                          >
                            {selectedOrderDetails.tipoFaturamento === 'PJ' ? 'Pessoa Jurídica (PJ)' : 'Pessoa Física (PF)'}
                          </span>
                        )}
                      </h4>

                      <div className={styles.orderFieldsGrid}>
                        <div className={styles.orderFieldItem}>
                          <span className={styles.orderFieldLabel}>
                            {selectedOrderDetails.tipoFaturamento === 'PJ' ? 'Razão Social:' : 'Nome Completo:'}
                          </span>
                          <span className={styles.orderFieldValue}>
                            {selectedOrderDetails.clienteNome || 'Não informado'}
                          </span>
                        </div>

                        {selectedOrderDetails.tipoFaturamento === 'PJ' && selectedOrderDetails.clienteNomeFantasia && (
                          <div className={styles.orderFieldItem}>
                            <span className={styles.orderFieldLabel}>Nome Fantasia:</span>
                            <span className={styles.orderFieldValue}>
                              {selectedOrderDetails.clienteNomeFantasia}
                            </span>
                          </div>
                        )}

                        <div className={styles.orderFieldItem}>
                          <span className={styles.orderFieldLabel}>E-mail:</span>
                          <span className={styles.orderFieldValue}>
                            {selectedOrderDetails.clienteEmail || 'Não informado'}
                          </span>
                        </div>

                        <div className={styles.orderFieldItem}>
                          <span className={styles.orderFieldLabel}>
                            {selectedOrderDetails.tipoFaturamento === 'PJ' ? 'CNPJ:' : 'CPF:'}
                          </span>
                          <span className={styles.orderFieldValue}>
                            {formatarDocumentoAdmin(
                              selectedOrderDetails.cpf || selectedOrderDetails.clienteCpf,
                              selectedOrderDetails.tipoFaturamento
                            ) || 'Não informado'}
                          </span>
                        </div>

                        <div className={styles.orderFieldItem}>
                          <span className={styles.orderFieldLabel}>Telefone/WhatsApp:</span>
                          <span className={styles.orderFieldValue}>
                            {selectedOrderDetails.clienteTelefone || selectedOrderDetails.clienteFone || 'Não informado'}
                          </span>
                        </div>

                        {selectedOrderDetails.tipoFaturamento === 'PJ' && (
                          <>
                            <div className={styles.orderFieldItem}>
                              <span className={styles.orderFieldLabel}>Indicador IE:</span>
                              <span className={styles.orderFieldValue}>
                                {formatarIndicadorIE(selectedOrderDetails.clienteIndicadorIE)}
                              </span>
                            </div>

                            {selectedOrderDetails.clienteInscricaoEstadual && (
                              <div className={styles.orderFieldItem}>
                                <span className={styles.orderFieldLabel}>Inscrição Estadual:</span>
                                <span className={styles.orderFieldValue}>
                                  {selectedOrderDetails.clienteInscricaoEstadual}
                                </span>
                              </div>
                            )}
                          </>
                        )}
                      </div>

                      {(() => {
                        const end = selectedOrderDetails.enderecoEntrega || selectedOrderDetails.endereco;
                        const endFisc = selectedOrderDetails.enderecoFiscal;

                        const logrFisc = endFisc?.logradouro || endFisc?.rua || '';
                        const ufFisc = endFisc?.uf || endFisc?.estado || '';
                        const temEndFiscalDiferente =
                          Boolean(endFisc && logrFisc) &&
                          (!endFisc?.id || endFisc.id !== end?.id) &&
                          `${logrFisc}|${endFisc?.numero || ''}|${endFisc?.cep || ''}` !==
                            `${end?.logradouro || end?.rua || ''}|${end?.numero || ''}|${end?.cep || ''}`;

                        return (
                          <>
                            {end && (
                              <div className={styles.orderAddressBox}>
                                <strong style={{ display: 'block', marginBottom: '4px', color: '#334155' }}>📍 Endereço de Entrega:</strong>
                                <p className={styles.orderAddressLine}>
                                  {end.logradouro || end.rua || ''}{end.numero ? `, ${end.numero}` : ''}
                                  {end.complemento ? ` - ${end.complemento}` : ''}
                                </p>
                                <p className={styles.orderAddressLine}>
                                  {end.bairro ? `Bairro ${end.bairro} — ` : ''}{end.cidade}/{end.uf || end.estado || ''}
                                </p>
                                <p className={styles.orderAddressLine}>
                                  <strong>CEP:</strong> {end.cep || 'Não informado'}
                                </p>
                              </div>
                            )}

                            {temEndFiscalDiferente && endFisc && (
                              <div className={styles.orderAddressFiscalBox}>
                                <strong style={{ display: 'block', marginBottom: '4px', color: '#8f7254' }}>🧾 Endereço Fiscal (NF-e):</strong>
                                <p className={styles.orderAddressLine}>
                                  {logrFisc}{endFisc.numero ? `, ${endFisc.numero}` : ''}
                                  {endFisc.complemento ? ` - ${endFisc.complemento}` : ''}
                                </p>
                                <p className={styles.orderAddressLine}>
                                  {endFisc.bairro ? `Bairro ${endFisc.bairro} — ` : ''}{endFisc.cidade}/{ufFisc}
                                </p>
                                <p className={styles.orderAddressLine}>
                                  <strong>CEP:</strong> {endFisc.cep || 'Não informado'}
                                </p>
                              </div>
                            )}
                          </>
                        );
                      })()}
                    </div>

                    <div className={styles.orderInfoBlock} style={{ backgroundColor: '#f0f9ff', borderColor: '#bae6fd' }}>
                      <h4 className={styles.orderInfoTitle} style={{ color: '#0369a1', borderColor: '#bae6fd' }}>
                        🚚 Dados de Envio, Embalagem e Rastreio
                      </h4>

                      <div className={styles.orderFieldsGrid} style={{ marginBottom: '14px' }}>
                        <div className={styles.orderFieldItem}>
                          <span className={styles.orderFieldLabel} style={{ color: '#0369a1' }}>Transportadora / Serviço:</span>
                          <span className={styles.orderFieldValue} style={{ fontWeight: 700, color: '#0284c7', fontSize: '0.92rem' }}>
                            {selectedOrderDetails.servicoFrete || 'Retirar na Loja'}
                          </span>
                        </div>

                        <div className={styles.orderFieldItem}>
                          <span className={styles.orderFieldLabel} style={{ color: '#0369a1' }}>Forma de Pagamento:</span>
                          <span className={styles.orderFieldValue} style={{ fontWeight: 600, color: '#0f172a', background: '#e0f2fe', padding: '2px 8px', borderRadius: '4px', width: 'fit-content' }}>
                            💳 {selectedOrderDetails.metodoPagamento || 'PIX / Cartão'}
                          </span>
                        </div>

                        <div className={styles.orderFieldItem}>
                          <span className={styles.orderFieldLabel} style={{ color: '#0369a1' }}>Dimensões (A x L x C):</span>
                          <span className={styles.orderFieldValue}>
                            {selectedOrderDetails.alturaCaixa ?? 8}cm x {selectedOrderDetails.larguraCaixa ?? 16}cm x {selectedOrderDetails.comprimentoCaixa ?? 24}cm ({selectedOrderDetails.pesoTotal ?? 0.3} kg)
                          </span>
                        </div>
                      </div>

                      <div style={{ background: '#fff', padding: '12px', borderRadius: '8px', border: '1px solid #cbd5e1' }}>
                        <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>
                          📦 Código de Rastreio da Encomenda:
                        </label>

                        {(() => {
                          const codigoExistente = selectedOrderDetails.rastreioCodigo || selectedOrderDetails.codigoRastreio;

                          if (codigoExistente && !selectedOrderDetails.isEditingRastreio) {
                            return (
                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap', background: '#f0fdf4', border: '1px solid #86efac', padding: '8px 12px', borderRadius: '6px' }}>
                                <div style={{ minWidth: 0 }}>
                                  <span style={{ fontSize: '0.75rem', color: '#166534', display: 'block', fontWeight: 600 }}>✅ CÓDIGO SALVO E REGISTRADO:</span>
                                  <strong style={{ fontSize: '1.05rem', color: '#15803d', letterSpacing: '1px', overflowWrap: 'anywhere' }}>
                                    {codigoExistente}
                                  </strong>
                                </div>

                                <button
                                  type="button"
                                  style={{ background: '#e2e8f0', color: '#334155', border: 'none', padding: '6px 12px', borderRadius: '4px', fontSize: '0.8rem', fontWeight: 600, cursor: 'pointer' }}
                                  onClick={() => {
                                    setSelectedOrderDetails(prev => prev ? { ...prev, isEditingRastreio: true } : null);
                                  }}
                                >
                                  ✏️ Editar Rastreio
                                </button>
                              </div>
                            );
                          }

                          return (
                            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                              <input
                                type="text"
                                placeholder="Ex: NL123456789BR ou LOG12983"
                                defaultValue={codigoExistente || ''}
                                id={`input-rastreio-${selectedOrderDetails.id}`}
                                className={styles.orderSearchInput}
                                style={{ padding: '8px 12px', fontSize: '0.85rem' }}
                              />
                              <button
                                type="button"
                                className={styles.btnPrimary}
                                style={{ width: 'auto', padding: '8px 16px', fontSize: '0.85rem', whiteSpace: 'nowrap' }}
                                onClick={async () => {
                                  const input = document.getElementById(`input-rastreio-${selectedOrderDetails.id}`) as HTMLInputElement;
                                  const novoCodigo = input?.value || '';

                                  try {
                                    const response = await adminFetch(`${API_URL}/pedidos/${selectedOrderDetails.id}/rastreio`, {
                                      method: 'PATCH',
                                      headers: { 'Content-Type': 'application/json' },
                                      body: JSON.stringify({ codigoRastreio: novoCodigo, rastreioCodigo: novoCodigo })
                                    });

                                    const data = await response.json();
                                    if (!response.ok) throw new Error(data.message || 'Erro ao salvar código de rastreio.');

                                    alert('Código de rastreio salvo com sucesso!');

                                    setSelectedOrderDetails(prev => prev ? {
                                      ...prev,
                                      codigoRastreio: novoCodigo,
                                      rastreioCodigo: novoCodigo,
                                      isEditingRastreio: false
                                    } : null);

                                    carregarPedidos();
                                  } catch (err: any) {
                                    if (err instanceof AdminSessionExpiredError) return;
                                    alert(err.message || 'Erro ao conectar com o servidor.');
                                  }
                                }}
                              >
                                💾 Salvar Rastreio
                              </button>
                            </div>
                          );
                        })()}
                      </div>
                    </div>

                    <div className={styles.orderInfoBlock}>
                      <h4 className={styles.orderInfoTitle}>🛍️ Produtos Comprados ({selectedOrderDetails.itens?.length || 0})</h4>
                      <div className={styles.orderItemList}>
                        {selectedOrderDetails.itens?.map((item, idx) => {
                          const nomeProd = item.nomeProduto || item.produtoNome || 'Produto sem nome';
                          const produtoRelacionado = products.find(p => p.name === nomeProd || p.id === (item as any).produtoId);
                          const imagemCapa = resolveImageUrl(item.imagemUrl || produtoRelacionado?.images[0] || 'https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?q=80&w=200');
                          const produtoIdExibicao = item.produtoId || produtoRelacionado?.id || '—';
                          const tamanhoExibicao = item.tamanho || item.tamanhoNome || 'Único';

                          return (
                            <div key={item.id || idx} className={styles.orderItemRow} style={{ padding: '10px 0', borderBottom: '1px solid #e2e8f0', flexWrap: 'wrap' }}>
                              <img
                                src={imagemCapa}
                                alt={nomeProd}
                                className={styles.orderItemThumb}
                                style={{ width: '60px', height: '60px', borderRadius: '8px', objectFit: 'cover', border: '1px solid #cbd5e1', flexShrink: 0 }}
                              />

                              <div className={styles.orderItemDetails} style={{ marginLeft: '4px' }}>
                                <div className={styles.orderItemName} style={{ fontSize: '0.95rem', fontWeight: 700, color: '#0f172a' }}>
                                  {nomeProd}
                                </div>

                                <div style={{ fontSize: '0.75rem', color: '#64748b', margin: '2px 0 4px 0' }}>
                                  <code style={{ background: '#f1f5f9', padding: '2px 6px', borderRadius: '4px', border: '1px solid #e2e8f0', overflowWrap: 'anywhere' }}>
                                    ID Produto: {produtoIdExibicao}
                                  </code>
                                </div>

                                <div className={styles.orderItemSub} style={{ fontSize: '0.82rem', color: '#334155' }}>
                                  Cor: <strong>{item.corNome || 'Padrão'}</strong> &nbsp;|&nbsp; Tam: <strong>{tamanhoExibicao}</strong> &nbsp;|&nbsp; Qtd: <strong>{item.quantidade} un</strong>
                                </div>
                              </div>

                              <div className={styles.orderItemPrice} style={{ fontSize: '1rem', fontWeight: 700, color: '#16a34a' }}>
                                R$ {(Number(item.precoUnitario) * Number(item.quantidade)).toFixed(2)}
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {(() => {
                        const totalGeral = getValorTotalPedido(selectedOrderDetails);
                        const valorFrete = getFretePedido(selectedOrderDetails);
                        const subtotalCalculado = Math.max(0, totalGeral - valorFrete);

                        return (
                          <div style={{ marginTop: '16px', paddingTop: '12px', borderTop: '2px dashed #cbd5e1', display: 'flex', flexDirection: 'column', gap: '6px', alignItems: 'flex-end' }}>
                            <span style={{ fontSize: '0.85rem', color: '#64748b' }}>
                              Subtotal dos produtos: R$ {subtotalCalculado.toFixed(2)}
                            </span>
                            <span style={{ fontSize: '0.85rem', color: '#64748b' }}>
                              Frete / Envio: R$ {valorFrete.toFixed(2)}
                            </span>
                            <span style={{ fontSize: '1.15rem', fontWeight: 700, color: '#0f172a', marginTop: '4px' }}>
                              Total Pago: R$ {totalGeral.toFixed(2)}
                            </span>
                          </div>
                        );
                      })()}
                    </div>

                    {/* ============================================================
                        FLXUO PÓS-VENDA: DEVOLUÇÃO POR ITEM, REPOSIÇÃO MANUAL & BLING
                       ============================================================ */}
                    <PosVendaPedidoBox
                      pedido={selectedOrderDetails}
                      apiUrl={API_URL}
                      adminFetch={adminFetch}
                      onEmitirNovaNfe={handleEmitirNfePedido}
                      onSucessoOperacao={async () => {
                        await Promise.all([
                          carregarPedidos(),
                          carregarProdutos(),
                          carregarMovimentacoes(),
                          carregarDashboard(),
                          carregarLogsAtividade(),
                        ]);
                      }}
                    />

                    <div className={styles.orderInfoBlock}>
                      <h4 className={styles.orderInfoTitle}>⏱️ Histórico de Status</h4>
                      {selectedOrderDetails.historicoStatus && selectedOrderDetails.historicoStatus.length > 0 ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginTop: '10px' }}>
                          {selectedOrderDetails.historicoStatus.map((hist, idx) => (
                            <div key={hist.id || idx} style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', fontSize: '0.875rem', borderLeft: '2px solid #cbd5e1', paddingLeft: '12px' }}>
                              <span style={{ color: '#64748b', minWidth: '130px' }}>
                                {new Date(hist.data).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                              </span>
                              {renderBadgeStatusPedido(hist.status as Pedido['status'])}
                              {hist.observacao && (
                                <span style={{ color: '#475569', fontStyle: 'italic', overflowWrap: 'anywhere' }}>
                                  - {hist.observacao}
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p style={{ fontSize: '0.875rem', color: '#64748b', margin: 0 }}>
                          O histórico detalhado de status não está disponível para este pedido.
                        </p>
                      )}
                    </div>

                  </div>
                </div>
              </div>
            )}

            {/* ============================================================
                MODAL TAREFA 5: CANCELAMENTO COM ESTORNO NO MERCADO PAGO
               ============================================================ */}
            {cancelRefundModalOpen && pedidoParaCancelar && (
              <div className={styles.modalOverlay} onClick={fecharModalCancelamentoEstorno} style={{ zIndex: 1100 }}>
                <div
                  className={styles.modalContentBox}
                  onClick={e => e.stopPropagation()}
                  style={{ maxWidth: '540px' }}
                >
                  <button
                    type="button"
                    className={styles.modalCloseButton}
                    onClick={fecharModalCancelamentoEstorno}
                  >
                    ✕
                  </button>

                  <h3 style={{ marginTop: 0, color: '#991b1b', fontSize: '1.2rem' }}>
                    💸 Cancelar / Estornar no Mercado Pago
                  </h3>
                  <p className={styles.infoText} style={{ marginBottom: '14px' }}>
                    Pedido <strong>#{pedidoParaCancelar.codigoPedido || pedidoParaCancelar.id.slice(0, 8)}</strong> — Cliente: <strong>{pedidoParaCancelar.clienteNome}</strong>
                  </p>

                  {(() => {
                    const totalPedido = getValorTotalPedido(pedidoParaCancelar);
                    const jaEstornado = Number(pedidoParaCancelar.valorEstornado || 0);
                    const saldoEstornavel = Math.max(0, Number((totalPedido - jaEstornado).toFixed(2)));

                    return (
                      <form onSubmit={handleConfirmarCancelamentoComEstorno} className={styles.form}>
                        <div className={styles.refundSummaryBox}>
                          <span>Valor Total do Pedido: <strong>R$ {totalPedido.toFixed(2)}</strong></span>
                          {jaEstornado > 0 && (
                            <span>Já Estornado Anteriormente: <strong>R$ {jaEstornado.toFixed(2)}</strong></span>
                          )}
                          <span>Saldo Disponível para Estorno no MP: <strong>R$ {saldoEstornavel.toFixed(2)}</strong></span>
                        </div>

                        <div className={styles.group}>
                          <label>Modalidade do Estorno</label>
                          <div className={styles.radioGroupFlex}>
                            <label className={styles.radioLabelFlex}>
                              <input
                                type="radio"
                                name="tipoEstorno"
                                value="TOTAL"
                                checked={tipoEstorno === 'TOTAL'}
                                onChange={() => setTipoEstorno('TOTAL')}
                              />
                              Estorno Total (100% + Cancelar Pedido)
                            </label>
                            <label className={styles.radioLabelFlex}>
                              <input
                                type="radio"
                                name="tipoEstorno"
                                value="PARCIAL"
                                checked={tipoEstorno === 'PARCIAL'}
                                onChange={() => setTipoEstorno('PARCIAL')}
                              />
                              Estorno Parcial (R$)
                            </label>
                          </div>
                        </div>

                        {tipoEstorno === 'PARCIAL' && (
                          <div className={styles.group}>
                            <label>Valor a Estornar no Mercado Pago (R$)</label>
                            <input
                              type="number"
                              step="0.01"
                              min="0.01"
                              max={saldoEstornavel}
                              value={valorEstornoParcial}
                              onChange={e => setValorEstornoParcial(e.target.value)}
                              required
                            />
                          </div>
                        )}

                        <div className={styles.group}>
                          <label>Motivo do Cancelamento / Estorno (Obrigatório · LogAtividade)</label>
                          <textarea
                            rows={3}
                            placeholder="Ex: Desistência do cliente antes do envio / Falta de estoque após expiração..."
                            value={motivoCancelamentoInput}
                            onChange={e => setMotivoCancelamentoInput(e.target.value)}
                            required
                          />
                        </div>

                        {tipoEstorno === 'TOTAL' && (
                          <label className={styles.sizeCheckboxLabel} style={{ width: 'fit-content' }}>
                            <input
                              type="checkbox"
                              checked={devolverAoEstoque}
                              onChange={e => setDevolverAoEstoque(e.target.checked)}
                            />
                            Repor itens deste pedido ao estoque manualmente (somente se não expedido ou conferido)
                          </label>
                        )}

                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '8px' }}>
                          <button
                            type="button"
                            className={styles.btnSecondary}
                            onClick={fecharModalCancelamentoEstorno}
                            disabled={processandoEstorno}
                          >
                            Voltar
                          </button>
                          <button
                            type="submit"
                            className={styles.btnRefundDanger}
                            disabled={processandoEstorno}
                          >
                            {processandoEstorno
                              ? '⏳ Processando no Mercado Pago...'
                              : tipoEstorno === 'TOTAL'
                                ? 'Confirmar Cancelamento e Estorno Total'
                                : 'Confirmar Estorno Parcial'}
                          </button>
                        </div>
                      </form>
                    );
                  })()}
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'logs' && (
          <div className={styles.singleContainer}>
            <section className={styles.card}>
              <div className={styles.headerBetween}>
                <div>
                  <h3>🛡️ Auditoria e Logs de Atividade do Sistema</h3>
                  <p className={styles.infoText} style={{ margin: '4px 0 0 0' }}>Histórico cronológico completo de todas as ações sensíveis realizadas pelos administradores.</p>
                </div>
                <button type="button" onClick={carregarLogsAtividade} className={styles.btnSecondary}>
                  🔄 Atualizar Logs
                </button>
              </div>

              <div className={styles.searchSection} style={{ marginTop: '20px' }}>
                <input
                  type="text"
                  className={styles.searchInput}
                  placeholder="🔍 Pesquisar por ação ou nome do administrador..."
                  value={logSearchQuery}
                  onChange={e => setLogSearchQuery(e.target.value)}
                />
              </div>

              {filteredLogs.length === 0 ? (
                <p className={styles.emptyNotice}>Nenhum registro de log encontrado.</p>
              ) : (
                <div className={styles.logsTableWrapper}>
                  <table className={styles.logsTableElement}>
                    <thead>
                      <tr className={styles.logsTableHeaderRow}>
                        <th className={styles.dashboardTableCell}>Data e Hora</th>
                        <th className={styles.dashboardTableCell}>Administrador</th>
                        <th className={styles.dashboardTableCell}>Ação Realizada</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredLogs.map((log) => (
                        <tr key={log.id} style={{ borderBottom: '1px solid #e2e8f0' }}>
                          <td className={styles.logsTableDateCell}>
                            {new Date(log.data).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                          </td>
                          <td className={styles.logsTableAdminCell}>
                            {log.admin?.nome || 'Administrador'}
                          </td>
                          <td className={styles.logsTableActionCell}>
                            {log.acao}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        )}

        {activeTab === 'cupons' && <CupomManager apiUrl={API_URL} />}

        {activeTab === 'cadastro' && (
          <div className={styles.singleContainer}>
            <section className={styles.card}>
              <div className={styles.headerBetween}>
                <h3>{editingProductId ? 'Editar Produto' : 'Cadastro de Novo Produto'}</h3>
                {editingProductId && (
                  <button type="button" onClick={handleCancelEdit} className={styles.btnSecondary}>
                    Cancelar
                  </button>
                )}
              </div>
              <p className={styles.infoText}>* Preencha os campos abaixo. Cada cor selecionada deve possuir de 1 a 6 fotos específicas. Dica: Arraste as miniaturas para reordenar; a primeira à esquerda será a capa principal.</p>

              <form onSubmit={handleCreateOrUpdateProduct} className={styles.form}>
                <div className={styles.gridContainerPrice}>
                  <div className={styles.group}>
                    <label>Nome do Produto (Até 100 caracteres)</label>
                    <input type="text" maxLength={100} value={newName} onChange={e => setNewName(e.target.value)} placeholder="Ex: Body Algodão Estampado" required />
                  </div>
                  <div className={styles.group}>
                    <label>Preço Original (R$)</label>
                    <input type="number" value={newPrice} onChange={e => setNewPrice(e.target.value)} placeholder="0.00" step="0.01" required />
                  </div>
                </div>

                <div className={styles.gridContainerPrice}>
                  <div className={styles.group}>
                    <label>Categoria</label>
                    <select value={newCategoryId} onChange={e => setNewCategoryId(e.target.value)} required>
                      <option value="">Selecione uma categoria...</option>
                      {categoriasList.filter(cat => cat.ativo !== false).map(cat => <option key={cat.id} value={cat.id}>{cat.nome}</option>)}
                    </select>
                  </div>
                  <div className={styles.group}>
                    <label>Gênero</label>
                    <select value={newGender} onChange={e => setNewGender(e.target.value)} required>
                      <option value="Unissex">Unissex</option>
                      <option value="Masculino">Masculino</option>
                      <option value="Feminino">Feminino</option>
                    </select>
                  </div>
                </div>

                <div className={styles.group}>
                  <div className={styles.ncmLabelRow}>
                    <label style={{ margin: 0 }}>Código NCM (NF-e / Bling)</label>
                    <button
                      type="button"
                      className={styles.ncmInfoButton}
                      onClick={() => setShowNcmInfoModal(true)}
                      title="Ver descrição detalhada de todos os códigos NCM"
                      aria-label="Ver descrição detalhada de todos os códigos NCM"
                    >
                      i
                    </button>
                  </div>
                  <select
                    value={newNcm}
                    onChange={e => setNewNcm(e.target.value)}
                    required
                  >
                    {OPCOES_NCM.map(item => (
                      <option key={item.codigo} value={item.codigo}>
                        {item.codigo} — {item.descricao}
                      </option>
                    ))}
                  </select>
                  <small className={styles.slugPreviewText}>
                    NCM selecionado: <b>{newNcm}</b> —{' '}
                    {OPCOES_NCM.find(item => item.codigo === newNcm)?.quandoUsar || ''}
                  </small>
                </div>

                {showNcmInfoModal && (
                  <div className={styles.modalOverlay} onClick={() => setShowNcmInfoModal(false)}>
                    <div
                      className={styles.modalContentBox}
                      onClick={e => e.stopPropagation()}
                      style={{ maxWidth: '720px' }}
                    >
                      <button
                        type="button"
                        className={styles.modalCloseButton}
                        onClick={() => setShowNcmInfoModal(false)}
                      >
                        ✕
                      </button>

                      <h3 style={{ marginTop: 0, marginBottom: '6px' }}>
                        Guia de Códigos NCM (8 dígitos) — NF-e / Bling
                      </h3>
                      <p className={styles.infoText} style={{ marginBottom: '16px' }}>
                        Clique em <strong>Usar este NCM</strong> para preencher o campo automaticamente.
                      </p>

                      <div className={styles.ncmGuideList}>
                        {OPCOES_NCM.map(item => {
                          const isSelected = newNcm === item.codigo;
                          return (
                            <div
                              key={item.codigo}
                              className={`${styles.ncmGuideItem} ${isSelected ? styles.ncmGuideItemActive : ''}`}
                            >
                              <div className={styles.ncmGuideTopRow}>
                                <div>
                                  <span className={styles.ncmCodeBadge}>{item.codigo}</span>
                                  <strong className={styles.ncmGuideTitle}>{item.descricao}</strong>
                                </div>
                                <button
                                  type="button"
                                  className={isSelected ? styles.btnSecondary : styles.btnEditTable}
                                  style={{ flex: 'none', padding: '5px 10px' }}
                                  onClick={() => {
                                    setNewNcm(item.codigo);
                                    setShowNcmInfoModal(false);
                                  }}
                                >
                                  {isSelected ? '✓ Selecionado' : 'Usar este NCM'}
                                </button>
                              </div>
                              <p className={styles.ncmGuideDesc}>{item.quandoUsar}</p>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}

                <div className={styles.group}>
                  <label className={styles.sizeCheckboxLabel} style={{ width: 'fit-content', marginTop: '4px' }}>
                    <input
                      type="checkbox"
                      checked={newIsNovidade}
                      onChange={(e) => setNewIsNovidade(e.target.checked)}
                    />
                    ✨ Marcar este produto como Novidade na loja
                  </label>
                </div>

                <div className={styles.group}>
                  <label>1. Selecione as Cores / Estampas Disponíveis</label>
                  <div className={styles.sizesGrid}>
                    {coresList.filter(c => c.ativo !== false).length === 0 ? (
                      <p className={styles.emptyNotice}>Nenhuma cor ativa cadastrada. Vá na aba "Gerenciar Cores" primeiro.</p>
                    ) : (
                      coresList.filter(c => c.ativo !== false).map(cor => (
                        <label key={cor.id} className={styles.sizeCheckboxLabel}>
                          <input
                            type="checkbox"
                            checked={selectedColors.includes(cor.id)}
                            onChange={() => handleColorToggle(cor.id)}
                          />
                          {cor.hex && (
                            <span
                              className={styles.colorDotIndicator}
                              style={{ backgroundColor: cor.hex }}
                            ></span>
                          )}
                          {cor.nome}
                        </label>
                      ))
                    )}
                  </div>
                </div>

                {selectedColors.length > 0 && (
                  <div className={styles.colorStockConfigCard}>
                    <label className={styles.colorStockTitle}>
                      2. Configuração de Tamanhos e Imagens por Cor
                    </label>
                    <p className={styles.colorStockSubtitle}>
                      Insira de 1 a 6 fotos para cada cor. Arraste e solte as miniaturas para alterar a ordem (a 1ª da esquerda é a Capa).
                    </p>

                    <div className={styles.colorStockList}>
                      {selectedColors.map(cId => {
                        const corObj = coresList.find(c => c.id === cId);
                        const configCurrent = colorSizeConfigs.find(c => c.corId === cId) || { corId: cId, tamanhosIds: [], estoques: {} };
                        const itensCor = colorImages[cId] || [];
                        const qtdFotosCor = itensCor.length;
                        const nenhumTamanhoSelecionado = configCurrent.tamanhosIds.length === 0;

                        return (
                          <div key={cId} className={styles.colorStockItem}>
                            <div className={styles.colorStockHeader}>
                              <div className={styles.colorStockHeaderLeft}>
                                {corObj?.hex && (
                                  <span
                                    className={styles.colorDotIndicatorLarge}
                                    style={{ backgroundColor: corObj.hex }}
                                  ></span>
                                )}
                                <strong className={styles.colorNameLabel}>
                                  🎨 Cor: {corObj?.nome || cId}
                                </strong>
                              </div>
                              <div className={styles.colorActionButtonsGroup}>
                                <button
                                  type="button"
                                  onClick={() => handleSelectAllSizesForColor(cId)}
                                  className={styles.btnSmallAction}
                                >
                                  Marcar Todos
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleClearAllSizesForColor(cId)}
                                  className={styles.btnSmallActionDanger}
                                >
                                  Desmarcar Todos
                                </button>

                                {nenhumTamanhoSelecionado && (
                                  <button
                                    type="button"
                                    onClick={() => handleExcluirCorConfig(cId)}
                                    className={styles.btnSmallActionDanger}
                                    style={{ backgroundColor: '#dc2626', color: '#fff' }}
                                    title="Excluir esta cor por não ter tamanhos selecionados"
                                  >
                                    🗑 Excluir Cor
                                  </button>
                                )}
                              </div>
                            </div>

                            <div className={styles.group} style={{ margin: '12px 0' }}>
                              <label className={styles.fileLabel}>
                                📷 Fotos da Cor {corObj?.nome} ({qtdFotosCor}/6) — Arraste para reordenar
                                <input
                                  type="file"
                                  multiple
                                  accept="image/*"
                                  onChange={(e) => handleColorFileChange(cId, e)}
                                  className={styles.fileInput}
                                />
                              </label>

                              {itensCor.length > 0 && (
                                <div className={styles.imagesPreviewList}>
                                  {itensCor.map((item, idx) => (
                                    <div
                                      key={idx}
                                      draggable
                                      onDragStart={(e) => handleImageDragStart(e, idx)}
                                      onDragOver={handleImageDragOver}
                                      onDrop={(e) => handleImageDrop(e, idx, cId)}
                                      className={`${styles.previewThumbContainer} ${idx === 0 ? styles.isFirstImage : ''}`}
                                      title="Arraste para reposicionar (A 1ª é a capa)"
                                    >
                                      {idx === 0 && (
                                        <span className={styles.badgeCapaImage}>
                                          CAPA
                                        </span>
                                      )}
                                      <img src={item.url} alt="" className={styles.imageThumb} />
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          removeColorImage(cId, idx);
                                        }}
                                        className={styles.btnRemoveThumb}
                                      >
                                        ×
                                      </button>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>

                            {tamanhosList.filter(t => t.ativo !== false).length === 0 ? (
                              <p className={styles.emptyNotice}>Nenhum tamanho ativo cadastrado no sistema.</p>
                            ) : (
                              <div className={styles.sizeConfigGrid}>
                                {tamanhosList
                                  .filter(t => t.ativo !== false)
                                  .sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0))
                                  .map(tam => {
                                    const isChecked = configCurrent.tamanhosIds.includes(tam.id);
                                    const estoqueValor = configCurrent.estoques?.[tam.id] || '';

                                    const produtoOriginal = editingProductId ? products.find(p => p.id === editingProductId) : null;
                                    const itemJaExistia = produtoOriginal?.rawSizes?.some(
                                      s => s.corId === cId && s.tamanhoId === tam.id
                                    );

                                    return (
                                      <div
                                        key={tam.id}
                                        className={`${styles.sizeConfigBox} ${isChecked ? styles.sizeBoxChecked : styles.sizeBoxUnchecked}`}
                                      >
                                        <div className={styles.sizeCheckboxRow}>
                                          <label className={styles.sizeInnerLabel}>
                                            <input
                                              type="checkbox"
                                              checked={isChecked}
                                              onChange={() => handleToggleSizeForColor(cId, tam.id)}
                                            />
                                            📐 Tamanho: {tam.nome}
                                          </label>
                                        </div>

                                        {isChecked && (!editingProductId || !itemJaExistia) && (
                                          <div className={styles.initialStockBoxGroup}>
                                            <label className={styles.initialStockLabel} style={{ color: '#dc2626', fontWeight: 'bold' }}>
                                              - Estoque Inicial (Mínimo 1):
                                            </label>
                                            <input
                                              type="number"
                                              min="1"
                                              placeholder="Ex: 1"
                                              value={estoqueValor}
                                              onChange={(e) => handleStockChangeForSize(cId, tam.id, e.target.value)}
                                              className={styles.initialStockInput}
                                              required
                                            />
                                          </div>
                                        )}

                                        {isChecked && editingProductId && itemJaExistia && (
                                          <div className={styles.existingItemNotice}>
                                            ✓ Item existente (Estoque preservado)
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className={styles.group}>
                  <label>Descrição</label>
                  <textarea value={newDesc} onChange={e => setNewDesc(e.target.value)} rows={5} placeholder="Detalhes do tecido, composição..." />
                </div>

                <button type="submit" className={styles.btnPrimary}>
                  {editingProductId ? 'Salvar Alterações' : 'Cadastrar produto'}
                </button>
              </form>
            </section>
          </div>
        )}

        {activeTab === 'categorias' && (
          <div className={styles.singleContainer}>
            <section className={styles.card}>
              <div className={styles.headerBetween}>
                <h3>{editingCategoriaId ? 'Editar Categoria' : 'Gerenciar Categorias'}</h3>
                {editingCategoriaId && (
                  <button type="button" onClick={() => { setEditingCategoriaId(null); setNovaCategoriaNome(''); }} className={styles.btnSecondary}>
                    Cancelar Edição
                  </button>
                )}
              </div>
              <p className={styles.infoText}>Cadastre novas categorias para organizar os produtos no backend ou altere o status de ativação das existentes.</p>

              {categoriaError && <div className={styles.errorTextNotice}>{categoriaError}</div>}

              <form onSubmit={handleSaveCategoria} className={styles.form}>
                <div className={styles.group}>
                  <label>Nome da Categoria</label>
                  <input
                    type="text"
                    value={novaCategoriaNome}
                    onChange={e => setNovaCategoriaNome(e.target.value)}
                    placeholder="Ex: Vestidos ou Calçados"
                    required
                  />
                  <small className={styles.slugPreviewText}>
                    Slug gerado: <b>{novaCategoriaNome ? gerarSlug(novaCategoriaNome) : '...'}</b>
                  </small>
                </div>

                <button type="submit" className={styles.btnPrimary} disabled={categoriaLoading}>
                  {categoriaLoading ? 'Salvando...' : editingCategoriaId ? 'Atualizar Categoria' : 'Adicionar Categoria'}
                </button>
              </form>

              <div className={styles.listSectionWrapper}>
                <h4 className={styles.listSubheading}>Categorias Cadastradas</h4>
                {categoriasList.length === 0 ? (
                  <p className={styles.emptyNotice}>Nenhuma categoria cadastrada ainda.</p>
                ) : (
                  <ul className={styles.simpleDataList}>
                    {categoriasList.map(cat => {
                      const estaAtivo = cat.ativo !== false;
                      return (
                        <li
                          key={cat.id}
                          className={`${styles.simpleDataListItem} ${styles.categoryItemLi}`}
                          style={{
                            opacity: estaAtivo ? 1 : 0.6,
                            backgroundColor: estaAtivo ? 'transparent' : '#f1f5f9'
                          }}
                        >
                          <div>
                            <span>
                              <strong>{cat.nome}</strong>
                              {!estaAtivo && <span style={{ marginLeft: '8px', fontSize: '0.75rem', color: '#dc2626', fontWeight: 'bold' }}>(Desativado)</span>}
                            </span>
                            <code className={styles.slugCodeBadge} style={{ marginLeft: '10px' }}>slug: {cat.slug}</code>
                          </div>
                          <div className={styles.categoryActionsGroup}>
                            <button type="button" onClick={() => handleStartEditCategoria(cat)} className={styles.btnEditTable}>
                              ✏️ Editar
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDesativarCategoria(cat)}
                              className={styles.btnDeleteTable}
                              style={{ backgroundColor: estaAtivo ? '#ef4444' : '#10b981', color: '#fff' }}
                            >
                              {estaAtivo ? '🚫 Desativar' : '✅ Ativar'}
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </section>
          </div>
        )}

        {activeTab === 'tamanhos' && (
          <div className={styles.singleContainer}>
            <section className={styles.card}>
              <div className={styles.headerBetween}>
                <h3>{editingTamanhoId ? 'Editar Tamanho' : 'Gerenciar Tamanhos'}</h3>
                {editingTamanhoId && (
                  <button type="button" onClick={() => { setEditingTamanhoId(null); setNovoTamanhoNome(''); setNovoTamanhoOrdem('0'); }} className={styles.btnSecondary}>
                    Cancelar Edição
                  </button>
                )}
              </div>
              <p className={styles.infoText}>Cadastre variações de tamanhos (ex: P, M, G, 1 ano, 2 anos) ou altere o status de ativação.</p>

              {tamanhoError && <div className={styles.errorTextNotice}>{tamanhoError}</div>}

              <form onSubmit={handleSaveTamanho} className={styles.form}>
                <div className={styles.group}>
                  <label>Nome do Tamanho</label>
                  <input
                    type="text"
                    value={novoTamanhoNome}
                    onChange={e => setNovoTamanhoNome(e.target.value)}
                    placeholder="Ex: 1 ano ou P"
                    required
                  />
                  <small className={styles.slugPreviewText}>
                    Slug gerado: <b>{novoTamanhoNome ? gerarSlug(novoTamanhoNome) : '...'}</b>
                  </small>
                </div>

                <div className={styles.group}>
                  <label>Ordem de Exibição (Sequência)</label>
                  <input
                    type="number"
                    value={novoTamanhoOrdem}
                    onChange={e => setNovoTamanhoOrdem(e.target.value)}
                    placeholder="Ex: 1, 2, 3..."
                  />
                </div>

                <button type="submit" className={styles.btnPrimary} disabled={tamanhoLoading}>
                  {tamanhoLoading ? 'Salvando...' : editingTamanhoId ? 'Atualizar Tamanho' : 'Adicionar Tamanho'}
                </button>
              </form>

              <div className={styles.listSectionWrapper}>
                <h4 className={styles.listSubheading}>Tamanhos Cadastrados</h4>
                {tamanhosList.length === 0 ? (
                  <p className={styles.emptyNotice}>Nenhum tamanho cadastrado ainda.</p>
                ) : (
                  <ul className={styles.simpleDataList}>
                    {tamanhosList.map(tam => {
                      const estaAtivo = tam.ativo !== false;
                      return (
                        <li
                          key={tam.id}
                          className={`${styles.simpleDataListItem} ${styles.categoryItemLi}`}
                          style={{
                            opacity: estaAtivo ? 1 : 0.6,
                            backgroundColor: estaAtivo ? 'transparent' : '#f1f5f9'
                          }}
                        >
                          <div>
                            <span>
                              <strong>{tam.nome}</strong>
                              <span style={{ marginLeft: '10px', fontSize: '0.8rem', color: '#64748b' }}>(Ordem: {tam.ordem ?? 0})</span>
                              {!estaAtivo && <span style={{ marginLeft: '8px', fontSize: '0.75rem', color: '#dc2626', fontWeight: 'bold' }}>(Desativado)</span>}
                            </span>
                            <code className={styles.slugCodeBadge} style={{ marginLeft: '10px' }}>slug: {tam.slug}</code>
                          </div>
                          <div className={styles.categoryActionsGroup}>
                            <button type="button" onClick={() => handleStartEditTamanho(tam)} className={styles.btnEditTable}>
                              ✏️ Editar
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDesativarTamanho(tam.id)}
                              className={styles.btnDeleteTable}
                              style={{ backgroundColor: estaAtivo ? '#ef4444' : '#10b981', color: '#fff' }}
                            >
                              {estaAtivo ? '🚫 Desativar' : '✅ Ativar'}
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </section>
          </div>
        )}

        {activeTab === 'cores' && (
          <div className={styles.singleContainer}>
            <section className={styles.card}>
              <div className={styles.headerBetween}>
                <h3>{editingCorId ? 'Editar Cor' : 'Gerenciar Cores'}</h3>
                {editingCorId && (
                  <button type="button" onClick={() => { setEditingCorId(null); setNovaCorNome(''); setNovaCorHex('#000000'); }} className={styles.btnSecondary}>
                    Cancelar Edição
                  </button>
                )}
              </div>
              <p className={styles.infoText}>Cadastre as opções de cores disponíveis para os produtos ou altere o status de ativação.</p>

              {corError && <div className={styles.errorTextNotice}>{corError}</div>}

              <form onSubmit={handleSaveCor} className={styles.form}>
                <div className={styles.group}>
                  <label>Nome da Cor</label>
                  <input
                    type="text"
                    value={novaCorNome}
                    onChange={e => setNovaCorNome(e.target.value)}
                    placeholder="Ex: Rosa Bebê ou Azul Marinho"
                    required
                  />
                </div>

                <div className={styles.group}>
                  <label>Cor de Referência (HEX)</label>
                  <div className={styles.colorPickerRow}>
                    <input
                      type="color"
                      value={novaCorHex}
                      onChange={e => setNovaCorHex(e.target.value)}
                      className={styles.colorPickerNative}
                    />
                    <input
                      type="text"
                      value={novaCorHex}
                      onChange={e => setNovaCorHex(e.target.value)}
                      placeholder="#000000"
                    />
                  </div>
                  <small className={styles.slugPreviewText}>
                    Slug gerado: <b>{novaCorNome ? gerarSlug(novaCorNome) : '...'}</b>
                  </small>
                </div>

                <button type="submit" className={styles.btnPrimary} disabled={corLoading}>
                  {corLoading ? 'Salvando...' : editingCorId ? 'Atualizar Cor' : 'Adicionar Cor'}
                </button>
              </form>

              <div className={styles.listSectionWrapper}>
                <h4 className={styles.listSubheading}>Cores Cadastradas</h4>
                {coresList.length === 0 ? (
                  <p className={styles.emptyNotice}>Nenhuma cor cadastrada ainda.</p>
                ) : (
                  <ul className={styles.simpleDataList}>
                    {coresList.map(cor => {
                      const estaAtivo = cor.ativo !== false;
                      return (
                        <li
                          key={cor.id}
                          className={`${styles.simpleDataListItem} ${styles.categoryItemLi}`}
                          style={{
                            opacity: estaAtivo ? 1 : 0.6,
                            backgroundColor: estaAtivo ? 'transparent' : '#f1f5f9'
                          }}
                        >
                          <div className={styles.colorItemLeft}>
                            {cor.hex && (
                              <span
                                className={styles.colorDotIndicator}
                                style={{ backgroundColor: cor.hex }}
                              ></span>
                            )}
                            <span>
                              <strong>{cor.nome}</strong>
                              {!estaAtivo && <span style={{ marginLeft: '8px', fontSize: '0.75rem', color: '#dc2626', fontWeight: 'bold' }}>(Desativado)</span>}
                            </span>
                            <code className={styles.slugCodeBadge} style={{ marginLeft: '10px' }}>slug: {cor.slug}</code>
                          </div>
                          <div className={styles.categoryActionsGroup}>
                            <button type="button" onClick={() => handleStartEditCor(cor)} className={styles.btnEditTable}>
                              ✏️ Editar
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDesativarCor(cor.id)}
                              className={styles.btnDeleteTable}
                              style={{ backgroundColor: estaAtivo ? '#ef4444' : '#10b981', color: '#fff' }}
                            >
                              {estaAtivo ? '🚫 Desativar' : '✅ Ativar'}
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </section>
          </div>
        )}

        {activeTab === 'motivos' && (
          <div className={styles.singleContainer}>
            <section className={styles.card}>
              <div className={styles.headerBetween}>
                <h3>{editingMotivoId ? 'Editar Motivo de Estoque' : 'Gerenciar Motivos de Estoque'}</h3>
                {editingMotivoId && (
                  <button type="button" onClick={() => { setEditingMotivoId(null); setNovoMotivoNome(''); setNovoMotivoTipo('ENTRADA'); }} className={styles.btnSecondary}>
                    Cancelar Edição
                  </button>
                )}
              </div>
              <p className={styles.infoText}>Cadastre os motivos exibidos no controle de estoque e consulte abaixo o guia de referência rápida.</p>

              {motivoError && <div className={styles.errorTextNotice}>{motivoError}</div>}

              <form onSubmit={handleSaveMotivo} className={styles.form}>
                <div className={styles.group}>
                  <label>Nome do Motivo</label>
                  <input
                    type="text"
                    value={novoMotivoNome}
                    onChange={e => setNovoMotivoNome(e.target.value)}
                    placeholder="Ex: Compra de Fornecedor ou Venda"
                    required
                  />
                </div>

                <div className={styles.group}>
                  <label>Tipo de Movimentação</label>
                  <select
                    value={novoMotivoTipo}
                    onChange={e => setNovoMotivoTipo(e.target.value as 'ENTRADA' | 'SAIDA')}
                    required
                  >
                    <option value="ENTRADA">Entrada</option>
                    <option value="SAIDA">Saída</option>
                  </select>
                </div>

                <button type="submit" className={styles.btnPrimary} disabled={motivoLoading}>
                  {motivoLoading ? 'Salvando...' : editingMotivoId ? 'Atualizar Motivo' : 'Adicionar Motivo'}
                </button>
              </form>

              <div className={styles.motivosGuiaWrapper}>
                <h4 className={styles.motivosGuiaTitle}>📖 Guia de Referência dos Motivos de Estoque</h4>

                <div className={styles.motivosGuiaGrid}>

                  <div className={styles.motivosGuiaCard}>
                    <h5 className={styles.motivosGuiaHeaderEntrada}>
                      📥 Motivos para Entrada de Estoque
                    </h5>
                    <ul className={styles.motivosGuiaList}>
                      <li><strong>Compra de Fornecedores / Reposição:</strong> Recebimento de novos lotes de mercadorias adquiridas de fabricantes ou fornecedores para reabastecer a vitrine.</li>
                      <li><strong>Devolução de Clientes:</strong> Retorno de um produto enviado ao cliente (por desistência, defeito ou troca de tamanho/cor) que retorna em condições de ser recomercializado.</li>
                      <li><strong>Estorno ou Cancelamento de Pedido:</strong> Retorno físico de itens cujos pedidos foram cancelados antes da expedição definitiva ou que voltaram da transportadora.</li>
                      <li><strong>Ajuste de Inventário (Sobra):</strong> Correção positiva após uma contagem física (inventário) que identificou produtos fisicamente disponíveis além do que constava no sistema.</li>
                      <li><strong>Brindes ou Amostras Recebidas:</strong> Entrada de itens promocionais ou brindes enviados por fornecedores para acompanhamento de vendas.</li>
                      <li><strong>Produção Própria / Fabricação:</strong> Adição de produtos recém-confeccionados ou manufaturados internamente (comum em marcas próprias ou artesanato).</li>
                    </ul>
                  </div>

                  <div className={styles.motivosGuiaCard}>
                    <h5 className={styles.motivosGuiaHeaderSaida}>
                      📤 Motivos para Saída de Estoque
                    </h5>
                    <ul className={styles.motivosGuiaList}>
                      <li><strong>Vendas Realizadas:</strong> Baixa automática gerada pela finalização de um pedido no e-commerce (geralmente integrada ao gateway de pagamento ou emissão de nota fiscal).</li>
                      <li><strong>Trocas e Garantias:</strong> Saída de um produto novo enviado para substituir outro com defeito ou trocado pelo cliente.</li>
                      <li><strong>Avarias e Danos:</strong> Produtos que sofreram danos no armazém (queda, vazamento, umidade, pragas) e tornaram-se imprestáveis para venda.</li>
                      <li><strong>Perdas e Extravios:</strong> Mercadorias furtadas, extraviadas dentro do centro de distribuição ou perdidas por transportadoras.</li>
                      <li><strong>Ajuste de Inventário (Falta):</strong> Baixa corretiva após uma auditoria física que detectou divergência (quebra de estoque ou furto interno/externo).</li>
                      <li><strong>Uso Interno / Brindes / Marketing:</strong> Retirada de itens para envio de assessoria de imprensa, influenciadores, ações promocionais, brindes ou uso pela própria equipe.</li>
                    </ul>
                  </div>

                </div>
              </div>

              <div className={styles.listSectionWrapper} style={{ marginTop: '30px' }}>
                <h4 className={styles.listSubheading}>Motivos Cadastrados no Sistema</h4>
                {motivosEstoqueList.length === 0 ? (
                  <p className={styles.emptyNotice}>Nenhum motivo cadastrado ainda.</p>
                ) : (
                  <ul className={styles.simpleDataList}>
                    {motivosEstoqueList.map(motivo => {
                      const estaAtivo = motivo.ativo !== false;
                      return (
                        <li
                          key={motivo.id}
                          className={styles.simpleDataListItem}
                          style={{
                            opacity: estaAtivo ? 1 : 0.6,
                            backgroundColor: estaAtivo ? 'transparent' : '#f1f5f9'
                          }}
                        >
                          <div className={styles.categoryItemLi} style={{ gap: '10px' }}>
                            <span className={motivo.tipo === 'ENTRADA' ? styles.motivoTipoBadgeEntrada : styles.motivoTipoBadgeSaida}>
                              {motivo.tipo}
                            </span>
                            <span>
                              <strong>{motivo.nome}</strong>
                              {!estaAtivo && <span style={{ marginLeft: '8px', fontSize: '0.75rem', color: '#dc2626', fontWeight: 'bold' }}>(Desativado)</span>}
                            </span>
                          </div>
                          <div className={styles.categoryActionsGroup}>
                            <button
                              type="button"
                              onClick={() => handleStartEditMotivo(motivo)}
                              className={styles.btnEditTable}
                            >
                              ✏️ Editar
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDesativarMotivo(motivo.id)}
                              className={styles.btnDeleteTable}
                              style={{ backgroundColor: estaAtivo ? '#ef4444' : '#10b981', color: '#fff' }}
                            >
                              {estaAtivo ? '🚫 Desativar' : '✅ Ativar'}
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </section>
          </div>
        )}

        {activeTab === 'oferta' && (
          <div className={styles.singleContainer}>
            <section className={styles.card}>
              <h3>Configurar Oferta Comercial</h3>
              <p className={styles.infoText}>Informe o ID do produto e escolha se deseja aplicar um desconto percentual (% OFF) ou definir um valor promocional fixo.</p>

              <form onSubmit={async (e) => {
                e.preventDefault();
                if (!matchedProductForOffer || !promoValue) return;

                try {
                  const response = await adminFetch(`${API_URL}/produtos/${matchedProductForOffer.id}/oferta`, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      discountType,
                      promoValue: Number(promoValue)
                    })
                  });

                  const data = await response.json();
                  if (!response.ok) throw new Error(data.message || 'Erro ao configurar oferta.');

                  alert('Oferta salva com sucesso!');
                  setSearchOfferId('');
                  setPromoValue('');
                  setDiscountType('percentual');

                  carregarProdutos();
                  setActiveTab('lista');
                } catch (err: any) {
                  if (err instanceof AdminSessionExpiredError) return;
                  alert(err.message || 'Erro ao conectar com o servidor.');
                }
              }} className={styles.form}>

                <div className={styles.group}>
                  <label>Digite o ID do Produto (UUID)</label>
                  <input type="text" value={searchOfferId} onChange={e => setSearchOfferId(e.target.value)} placeholder="Cole o ID do produto aqui..." required />
                </div>

                {searchOfferId.length > 5 && (
                  <div className={styles.searchFeedbackBox}>
                    {matchedProductForOffer ? (
                      <div className={styles.productMatchDetail}>
                        <img src={resolveImageUrl(matchedProductForOffer.images[0])} alt="" className={styles.matchThumb} />
                        <div>
                          <p className={styles.matchName}><strong>{matchedProductForOffer.name}</strong></p>
                          <p className={styles.matchPrice}>Preço Tabela: R$ {matchedProductForOffer.originalPrice.toFixed(2)}</p>
                        </div>
                      </div>
                    ) : (
                      <p className={styles.matchError}>❌ ID não localizado.</p>
                    )}
                  </div>
                )}

                <div className={styles.group}>
                  <label>Tipo de Desconto</label>
                  <div className={styles.radioGroupFlex}>
                    <label className={styles.radioLabelFlex}>
                      <input
                        type="radio"
                        name="discountType"
                        value="percentual"
                        checked={discountType === 'percentual'}
                        onChange={() => { setDiscountType('percentual'); setPromoValue(''); }}
                      />
                      Porcentagem (% OFF)
                    </label>
                    <label className={styles.radioLabelFlex}>
                      <input
                        type="radio"
                        name="discountType"
                        value="fixo"
                        checked={discountType === 'fixo'}
                        onChange={() => { setDiscountType('fixo'); setPromoValue(''); }}
                      />
                      Valor Fixo em R$
                    </label>
                  </div>
                </div>

                <div className={styles.group}>
                  <label>{discountType === 'percentual' ? 'Desconto (% OFF)' : 'Preço Promocional (R$)'}</label>
                  <input
                    type="number"
                    value={promoValue}
                    onChange={e => setPromoValue(e.target.value)}
                    placeholder={discountType === 'percentual' ? 'Ex: 15 (para 15% off)' : '0.00'}
                    step={discountType === 'percentual' ? '1' : '0.01'}
                    min="0"
                    max={discountType === 'percentual' ? '100' : undefined}
                    disabled={!matchedProductForOffer}
                    required
                  />
                  {matchedProductForOffer && discountType === 'percentual' && promoValue && !isNaN(Number(promoValue)) && (
                    <small className={styles.offerDiscountPreviewText}>
                      ✨ Preço final com {promoValue}% de desconto: R$ {(matchedProductForOffer.originalPrice * (1 - Number(promoValue) / 100)).toFixed(2)}
                    </small>
                  )}
                </div>

                <button type="submit" className={styles.btnSuccess} disabled={!matchedProductForOffer}>Ativar Preço Promocional</button>
              </form>
            </section>
          </div>
        )}

        {activeTab === 'lista' && (
          <div className={styles.singleContainer}>
            <div className={`${styles.searchSection} ${styles.listSearchFilterRow}`}>
              <input type="text" className={`${styles.searchInput} ${styles.listSearchInputFlex}`} placeholder="🔍 Buscar por nome, categoria, descrição ou ID..." value={searchTerm} onChange={e => setSearchTerm(e.target.value)} />

              <select
                value={novidadeFilter}
                onChange={(e) => setNovidadeFilter(e.target.value)}
                className={styles.listSelectDropdown}
              >
                <option value="todos">✨ Todos os Lançamentos</option>
                <option value="novidades">⭐ Apenas Novidades</option>
                <option value="normais">📦 Produtos Regulares</option>
              </select>

              <select
                value={genderFilter}
                onChange={(e) => setGenderFilter(e.target.value)}
                className={styles.listSelectDropdown}
              >
                <option value="todos">⚧ Todos os Gêneros</option>
                <option value="Unissex">Unissex</option>
                <option value="Masculino">Masculino</option>
                <option value="Feminino">Feminino</option>
              </select>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as any)}
                className={styles.listSelectDropdown}
              >
                <option value="todos">👁️ Todos os Status</option>
                <option value="ativos">🟢 Apenas Ativos</option>
                <option value="desativados">🔴 Apenas Desativados</option>
              </select>

              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as any)}
                className={styles.listSelectDropdown}
              >
                <option value="nome-asc">🔤 Nome (A - Z)</option>
                <option value="nome-desc">🔤 Nome (Z - A)</option>
                <option value="preco-asc">💲 Menor Preço</option>
                <option value="preco-desc">💲 Maior Preço</option>
                <option value="estoque-desc">📦 Maior Estoque</option>
                <option value="estoque-asc">📦 Menor Estoque</option>
              </select>
            </div>
            <section className={styles.card}>
              <h3>Vitrine de Controle Comercial</h3>
              <div className={styles.catalogGrid}>
                {sortedProducts.map(prod => {
                  const categoriaEncontrada = categoriasList.find(c => c.nome === prod.category);
                  const categoriaInativa = categoriaEncontrada?.ativo === false;

                  const rawSizes = prod.rawSizes || [];
                  const temEstoqueAtivoLocal = rawSizes.length > 0 ? rawSizes.some((item: any) => item.ativo !== false) : true;

                  const isDesativado = categoriaInativa || prod.ativo === 0 || prod.ativo === false || (prod as any).ativoGeral === false || !temEstoqueAtivoLocal;

                  const precoOri = Number(prod.originalPrice || (prod as any).preco || 0);
                  const precoPromo = Number(prod.offerPrice || (prod as any).precoPromocional || 0);

                  const temOfertaAtiva = Boolean(prod.hasOffer || (prod as any).temOferta || (precoPromo > 0 && precoPromo < precoOri));

                  const percentualDesc = precoOri > 0 && precoPromo > 0 && precoPromo < precoOri
                    ? Math.round(((precoOri - precoPromo) / precoOri) * 100)
                    : Number((prod as any).discountPercent || 10);

                  return (
                    <div
                      key={prod.id}
                      className={`${styles.catalogCard} ${!prod.isVisible ? styles.cardHidden : ''} ${isDesativado ? styles['card-produto'] + ' ' + styles.inativo : ''}`}
                      onClick={() => {
                        setSelectedProductDetails(prod);
                        setActiveImageIndex(0);
                        const primeiraCorId = prod.colors?.[0]?.id || prod.rawSizes?.find(s => s.corId)?.corId || null;
                        setSelectedColorForDetails(primeiraCorId);
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', padding: '8px 12px 0 12px', minHeight: '28px' }}>
                        {prod.isNovidade ? (
                          <span style={{ backgroundColor: '#fef08a', color: '#854d0e', fontSize: '0.75rem', fontWeight: 600, padding: '3px 8px', borderRadius: '6px', textTransform: 'uppercase' }}>
                            ✨ Novidade
                          </span>
                        ) : <span />}

                        {temOfertaAtiva && percentualDesc > 0 && (
                          <span style={{ backgroundColor: '#fef08a', color: '#854d0e', fontSize: '0.75rem', fontWeight: 600, padding: '3px 8px', borderRadius: '6px', textTransform: 'uppercase' }}>
                            {percentualDesc}% OFF
                          </span>
                        )}
                      </div>

                      <div className={styles.carouselContainer} style={{ position: 'relative' }}>
                        <img src={resolveImageUrl(prod.images[0])} alt="" className={styles.catalogCardImage} />

                        {isDesativado && (
                          <span className={styles.badgeDisabledProduct}>
                            DESATIVADO
                          </span>
                        )}
                      </div>
                      <div className={styles.catalogCardInfo}>
                        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                          <span className={styles.badgeCategory}>{prod.category}</span>
                          {prod.gender && <span className={styles.badgeCategory} style={{ background: '#f3e8ff', color: '#6b21a8' }}>{prod.gender}</span>}
                          <span className={styles.badgeCategory} style={{ background: '#e0f2fe', color: '#0369a1', fontFamily: 'monospace' }}>
                            NCM {prod.ncm || NCM_PADRAO}
                          </span>
                        </div>
                        <h4>{prod.name}</h4>
                        <div className={styles.priceDisplayArea}>
                          {temOfertaAtiva && precoPromo > 0 ? (
                            <div className={styles.priceContainer}>
                              <span className={styles.oldPrice}>De R$ {precoOri.toFixed(2)}</span>
                              <span className={styles.newPrice}>Por R$ {precoPromo.toFixed(2)}</span>
                            </div>
                          ) : (
                            <span className={styles.normalPrice}>R$ {precoOri.toFixed(2)}</span>
                          )}
                        </div>

                        <div className={styles.productCardAuditInfo}>
                          {prod.criadoPor?.nome && (
                            <div>👤 Criado por: <strong>{prod.criadoPor.nome}</strong></div>
                          )}
                          {prod.atualizadoPor?.nome && (
                            <div>✏️ Editado por: <strong>{prod.atualizadoPor.nome}</strong></div>
                          )}
                        </div>

                        <div className={styles.controlsRow} onClick={e => e.stopPropagation()}>
                          <label className={styles.toggleLabel}>
                            <input
                              type="checkbox"
                              checked={temOfertaAtiva}
                              onChange={async (e) => {
                                const novoStatus = e.target.checked;
                                if (!novoStatus) {
                                  if (!window.confirm('Deseja desativar a oferta promocional deste produto e restaurar o preço original?')) return;
                                  try {
                                    const response = await adminFetch(`${API_URL}/produtos/${prod.id}/oferta`, {
                                      method: 'PATCH',
                                      headers: { 'Content-Type': 'application/json' },
                                      body: JSON.stringify({
                                        discountType: 'fixo',
                                        promoValue: 0,
                                        temOferta: false
                                      })
                                    });
                                    const data = await response.json();
                                    if (!response.ok) throw new Error(data.message || 'Erro ao desativar oferta.');
                                    alert('Oferta desativada! Preço original restaurado.');
                                    carregarProdutos();
                                  } catch (err: any) {
                                    if (err instanceof AdminSessionExpiredError) return;
                                    alert(err.message || 'Erro ao conectar com o servidor.');
                                  }
                                } else {
                                  setSearchOfferId(prod.id);
                                  setActiveTab('oferta');
                                }
                              }}
                            />
                            Oferta Ativa
                          </label>

                          <label className={styles.toggleLabel}>
                            <input
                              type="checkbox"
                              checked={Boolean(prod.isNovidade)}
                              onChange={async (e) => {
                                const novoStatusNovidade = e.target.checked;
                                try {
                                  const response = await adminFetch(`${API_URL}/produtos/${prod.id}/novidade`, {
                                    method: 'PATCH',
                                    headers: { 'Content-Type': 'application/json' },
                                    body: JSON.stringify({ isNovidade: novoStatusNovidade }),
                                  });

                                  const data = await response.json();
                                  if (!response.ok) throw new Error(data.message || 'Erro ao atualizar status de novidade.');

                                  carregarProdutos();
                                } catch (err: any) {
                                  if (err instanceof AdminSessionExpiredError) return;
                                  alert(err.message || 'Erro ao conectar com o servidor.');
                                }
                              }}
                            />
                            ✨ Novidade
                          </label>

                          <button onClick={() => handleCopyId(prod.id)} className={styles.idCopyButton}>
                            {copiedId === prod.id ? '✅ Copiado!' : `ID: ${prod.id.slice(0, 8)}... 📋`}
                          </button>
                          <div className={styles.cardActions}>
                            <button onClick={() => handleStartEdit(prod)} className={styles.btnEditTable}>Editar</button>
                            <button
                              onClick={async () => {
                                if (isDesativado) {
                                  if (!window.confirm('Tem certeza que deseja reativar este produto?')) return;
                                  try {
                                    const response = await adminFetch(`${API_URL}/produtos/${prod.id}/reativar`, {
                                      method: 'PATCH',
                                    });
                                    const data = await response.json();
                                    if (!response.ok) throw new Error(data.message || 'Erro ao reativar o produto.');

                                    alert('Produto reativado com sucesso!');
                                    carregarProdutos();
                                  } catch (err: any) {
                                    if (err instanceof AdminSessionExpiredError) return;
                                    alert(err.message || 'Erro ao conectar com o servidor.');
                                  }
                                } else {
                                  handleDeleteProductDirect(prod.id);
                                }
                              }}
                              className={styles.btnDeleteTable}
                              style={isDesativado ? { backgroundColor: '#10b981', color: '#fff', borderColor: '#059669' } : undefined}
                            >
                              {isDesativado ? 'Ativar' : 'Desativar'}
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        )}

        {activeTab === 'estoque' && (
          <div className={styles.singleContainer}>
            <section className={styles.card}>
              <h3>Gestão de Estoque Granular</h3>

              <div className={styles.stockFilterButtonsRow}>
                <button
                  type="button"
                  onClick={() => setStockFilter('todos')}
                  className={`${styles.stockFilterBtn} ${stockFilter === 'todos' ? styles.stockFilterBtnActive : ''}`}
                >
                  📋 Todos ({products.length})
                </button>
                <button
                  type="button"
                  onClick={() => setStockFilter('esgotado')}
                  className={`${styles.stockFilterBtn} ${stockFilter === 'esgotado' ? styles.stockFilterBtnActive : ''}`}
                >
                  🔴 Esgotado (0)
                </button>
                <button
                  type="button"
                  onClick={() => setStockFilter('baixo')}
                  className={`${styles.stockFilterBtn} ${stockFilter === 'baixo' ? styles.stockFilterBtnActive : ''}`}
                >
                  🟡 Estoque Baixo (≤ 3)
                </button>
              </div>

              <div className={styles.searchSection}>
                <input
                  type="text"
                  className={styles.searchInput}
                  placeholder="🔍 Pesquisar produto por nome ou ID..."
                  value={stockSearchQuery}
                  onChange={e => setStockSearchQuery(e.target.value)}
                />
              </div>

              {filteredStockProducts.map(prod => {
                const rawList = prod.rawSizes || [];
                const corGroupsMap = new Map<string, any[]>();

                const categoriaEncontrada = categoriasList.find(c => c.nome === prod.category);
                const categoriaInativa = categoriaEncontrada?.ativo === false;
                const temEstoqueAtivoLocal = rawList.length > 0 ? rawList.some((item: any) => item.ativo !== false) : true;
                const isProdutoDesativado = categoriaInativa || prod.ativo === 0 || prod.ativo === false || (prod as any).ativoGeral === false || !temEstoqueAtivoLocal;

                if (rawList.length > 0) {
                  rawList.forEach(item => {
                    const cId = item.corId || 'padrao';
                    if (!corGroupsMap.has(cId)) {
                      corGroupsMap.set(cId, []);
                    }
                    corGroupsMap.get(cId)!.push(item);
                  });
                }

                return (
                  <div
                    key={prod.id}
                    className={isProdutoDesativado ? styles.stockProductBlockCardInativo : styles.stockProductBlockCard}
                  >
                    {isProdutoDesativado && (
                      <span className={styles.badgeDisabledProduct}>
                        DESATIVADO
                      </span>
                    )}

                    <div className={styles.stockProductHeaderInfo}>
                      <img src={resolveImageUrl(prod.images[0])} alt="" className={styles.stockProductThumb} />
                      <div>
                        <h4 className={styles.stockProductTitleHeading}>{prod.name}</h4>
                        <span className={styles.stockProductSubtitleSpan}>{prod.category} — ID: {prod.id.slice(0, 8)}</span>
                      </div>
                    </div>

                    {rawList.length > 0 ? (
                      <div className={styles.stockVariationMatrix}>
                        {Array.from(corGroupsMap.entries()).map(([corId, items]) => {
                          const corObj = coresList.find(c => c.id === corId);
                          const colorName = items[0]?.cor?.nome || corObj?.nome || 'Padrão';
                          const colorHex = corObj?.hex || '#cccccc';

                          const corIsDesativada = corObj?.ativo === false || items[0]?.cor?.ativo === false || items.every((item: any) => item.ativo === false);

                          return (
                            <div
                              key={corId}
                              className={styles.stockColorGroupCard}
                              style={corIsDesativada ? { opacity: 0.65, backgroundColor: '#f1f5f9', borderColor: '#cbd5e1' } : undefined}
                            >
                              <div className={styles.stockColorHeaderRow}>
                                <span
                                  className={`${styles.stockColorDotBox} ${corIsDesativada ? styles.corInativada : ''}`}
                                  style={{ backgroundColor: colorHex }}
                                />
                                <span
                                  className={styles.stockColorNameHeading}
                                  style={corIsDesativada ? { textDecoration: 'line-through', color: '#94a3b8' } : undefined}
                                >
                                  Cor: {colorName}
                                </span>
                                {corIsDesativada && (
                                  <span style={{ fontSize: '0.7rem', background: '#fee2e2', color: '#991b1b', padding: '2px 6px', borderRadius: '4px', fontWeight: 'bold', marginLeft: '6px' }}>
                                    Cor Desativada
                                  </span>
                                )}
                              </div>

                              <div className={styles.stockSizesGridUX}>
                                {items
                                  .sort((a: any, b: any) => {
                                    const ordA = a.tamanho?.ordem ?? tamanhosList.find(t => t.id === a.tamanhoId)?.ordem ?? 0;
                                    const ordB = b.tamanho?.ordem ?? tamanhosList.find(t => t.id === b.tamanhoId)?.ordem ?? 0;
                                    return ordA - ordB;
                                  })
                                  .map((item, idx) => {
                                    const sizeName = item.tamanho?.nome || item.tamanhoId || 'Único';
                                    const baseEstoque = item.estoque ?? 0;
                                    const currentStockVal = getAvailableStockByColorAndSize(prod.id, colorName, sizeName, baseEstoque);

                                    const itemIsDesativado = corIsDesativada || item.ativo === false || item.tamanho?.ativo === false;

                                    const inputKey = `${prod.id}-${corId}-${item.tamanhoId || sizeName}`;
                                    const tipoKey = `tipo-${inputKey}`;
                                    const motivoKey = `motivo-${inputKey}`;

                                    const selectedType = (stockInputValues[tipoKey] as 'ENTRADA' | 'SAIDA') || 'ENTRADA';
                                    const selectedMotivo = stockInputValues[motivoKey] || '';
                                    const inputValue = stockInputValues[inputKey] || '1';
                                    const isLoading = loadingMovimentacao[inputKey] || false;

                                    let badgeClass = styles.greenStock;
                                    if (currentStockVal === 0) {
                                      badgeClass = styles.redStock;
                                    } else if (currentStockVal <= 3) {
                                      badgeClass = styles.yellowStock;
                                    }

                                    return (
                                      <div
                                        key={idx}
                                        className={`${styles.stockSizeCardItem} ${styles.stockSizeCardBoxWhite}`}
                                        style={itemIsDesativado ? { opacity: 0.65, backgroundColor: '#f1f5f9', borderColor: '#cbd5e1' } : undefined}
                                      >
                                        <div className={styles.stockSizeCardHeader}>
                                          <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                            <span
                                              className={styles.stockSizeBadgeLabel}
                                              style={itemIsDesativado ? { textDecoration: 'line-through', color: '#94a3b8' } : undefined}
                                            >
                                              {sizeName}
                                            </span>
                                            {itemIsDesativado && !corIsDesativada && (
                                              <span className={styles.badgeInativoTamanho}>Desativado</span>
                                            )}
                                          </div>
                                          <span className={`${styles.stockCurrentQuantityText} ${badgeClass}`}>
                                            {currentStockVal} un
                                          </span>
                                        </div>

                                        {itemIsDesativado ? (
                                          <div style={{ marginTop: '8px', fontSize: '0.75rem', color: '#dc2626', fontStyle: 'italic', textAlign: 'center', padding: '6px', background: '#fef2f2', borderRadius: '4px' }}>
                                            {corIsDesativada ? '⚠️ Cor desativada no sistema' : '⚠️ Tamanho desativado no sistema'}
                                          </div>
                                        ) : (
                                          <>
                                            <div className={styles.stockRadioRow}>
                                              <label className={styles.stockRadioLabelGreen}>
                                                <input
                                                  type="radio"
                                                  name={tipoKey}
                                                  checked={selectedType === 'ENTRADA'}
                                                  onChange={() => setStockInputValues(prev => ({ ...prev, [tipoKey]: 'ENTRADA', [motivoKey]: '' }))}
                                                /> Entrada
                                              </label>
                                              <label className={styles.stockRadioLabelRed}>
                                                <input
                                                  type="radio"
                                                  name={tipoKey}
                                                  checked={selectedType === 'SAIDA'}
                                                  onChange={() => setStockInputValues(prev => ({ ...prev, [tipoKey]: 'SAIDA', [motivoKey]: '' }))}
                                                /> Saída
                                              </label>
                                            </div>

                                            <select
                                              value={selectedMotivo}
                                              onChange={e => setStockInputValues(prev => ({ ...prev, [motivoKey]: e.target.value }))}
                                              className={styles.stockSelectMotivo}
                                            >
                                              <option value="">Selecione o motivo...</option>
                                              {motivosEstoqueList
                                                .filter(m => m.tipo === selectedType && m.ativo !== false)
                                                .map(m => (
                                                  <option key={m.id} value={m.id}>{m.nome}</option>
                                                ))}
                                            </select>

                                            <div className={styles.stockInlineActionToolbar}>
                                              <div className={styles.quantityControlGroup}>
                                                <input
                                                  type="number"
                                                  min="1"
                                                  value={inputValue}
                                                  onChange={e => setStockInputValues(prev => ({ ...prev, [inputKey]: e.target.value }))}
                                                  className={styles.stockQuickInputNumber}
                                                />
                                                <button
                                                  type="button"
                                                  disabled={isLoading}
                                                  onClick={async () => {
                                                    const qtd = parseInt(inputValue, 10);
                                                    if (isNaN(qtd) || qtd <= 0) {
                                                      alert('Informe uma quantidade válida.');
                                                      return;
                                                    }
                                                    if (!selectedMotivo) {
                                                      alert('Por favor, selecione o motivo da movimentação.');
                                                      return;
                                                    }

                                                    setLoadingMovimentacao(prev => ({ ...prev, [inputKey]: true }));
                                                    try {
                                                      const response = await adminFetch(`${API_URL}/movimentacoes`, {
                                                        method: 'POST',
                                                        headers: { 'Content-Type': 'application/json' },
                                                        body: JSON.stringify({
                                                          produtoId: prod.id,
                                                          corId: corId !== 'padrao' ? corId : undefined,
                                                          corNome: colorName,
                                                          tamanhoId: item.tamanhoId,
                                                          tamanho: sizeName,
                                                          tipo: selectedType,
                                                          quantidade: qtd,
                                                          motivoId: selectedMotivo
                                                        }),
                                                      });

                                                      const data = await response.json();
                                                      if (!response.ok) throw new Error(data.message || 'Erro ao registrar movimentação.');

                                                      setStockInputValues(prev => ({
                                                        ...prev,
                                                        [inputKey]: '1',
                                                        [motivoKey]: ''
                                                      }));
                                                      await carregarProdutos();
                                                      await carregarMovimentacoes();
                                                      alert('Movimentação registrada com sucesso!');
                                                    } catch (err: any) {
                                                      if (err instanceof AdminSessionExpiredError) return;
                                                      alert(err.message || 'Erro ao conectar com o servidor.');
                                                    } finally {
                                                      setLoadingMovimentacao(prev => ({ ...prev, [inputKey]: false }));
                                                    }
                                                  }}
                                                  className={styles.qtyButton}
                                                  style={{ width: 'auto', padding: '0 10px', fontSize: '0.8rem', backgroundColor: selectedType === 'ENTRADA' ? '#10b981' : '#ef4444' }}
                                                >
                                                  {isLoading ? '...' : 'Confirmar'}
                                                </button>
                                              </div>
                                            </div>
                                          </>
                                        )}
                                      </div>
                                    );
                                  })}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className={styles.stockSizesGridUX}>
                        {prod.sizes.map(sz => {
                          const currentStockVal = getAvailableStockByColorAndSize(prod.id, 'Padrão', sz, 0);
                          let badgeClass = styles.greenStock;
                          if (currentStockVal === 0) {
                            badgeClass = styles.redStock;
                          } else if (currentStockVal <= 3) {
                            badgeClass = styles.yellowStock;
                          }

                          return (
                            <div key={sz} className={styles.stockSizeCardItem}>
                              <div className={styles.stockSizeCardHeader}>
                                <span className={styles.stockSizeBadgeLabel}>{sz}</span>
                                <span className={`${styles.stockCurrentQuantityText} ${badgeClass}`}>{currentStockVal} un</span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </section>
          </div>
        )}

        {activeTab === 'historico-estoque' && (
          <div className={styles.singleContainer}>
            <section className={styles.card}>
              <h3>Histórico de Movimentações</h3>

              <div className={styles.searchSection}>
                <input
                  type="text"
                  className={styles.searchInput}
                  placeholder="🔍 Pesquisar histórico por nome ou ID do produto..."
                  value={historySearchQuery}
                  onChange={e => setHistorySearchQuery(e.target.value)}
                />
              </div>

              <table className={styles.table}>
                <thead>
                  <tr><th>Data</th><th>Produto</th><th>Cor</th><th>Tam</th><th>Tipo</th><th>Qtd</th><th>Motivo</th><th>Responsável</th></tr>
                </thead>
                <tbody>
                  {filteredMovements.map(mov => (
                    <tr key={mov.id}>
                      <td>{mov.date}</td>
                      <td>{products.find(p => p.id === mov.productId)?.name || 'Produto'}</td>
                      <td>{mov.colorName}</td>
                      <td>{mov.size}</td>
                      <td>{mov.type}</td>
                      <td>{mov.type === 'ENTRADA' ? `+${mov.quantity}` : `-${mov.quantity}`}</td>
                      <td>{mov.reason}</td>
                      <td>{mov.admin?.nome || 'Administrador'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          </div>
        )}
      </main>

      {selectedProductDetails && (
        <div className={styles.modalOverlay} onClick={() => setSelectedProductDetails(null)}>
          <div className={styles.modalContentBox} onClick={e => e.stopPropagation()}>
            <button className={styles.modalCloseButton} onClick={() => setSelectedProductDetails(null)}>✕</button>

            <div className={styles.modalGridContainer}>
              <div>
                {(() => {
                  const imagensFiltradas = selectedColorForDetails && selectedProductDetails.rawImages
                    ? selectedProductDetails.rawImages
                        .filter((img: any) => img.corId === selectedColorForDetails || img.cor?.id === selectedColorForDetails)
                        .sort((a: any, b: any) => (a.ordem ?? 0) - (b.ordem ?? 0))
                        .map((img: any) => resolveImageUrl(img.url))
                    : selectedProductDetails.images;

                  const listaImagensFinal = imagensFiltradas.length > 0 ? imagensFiltradas : selectedProductDetails.images;

                  return (
                    <>
                      <img
                        src={resolveImageUrl(listaImagensFinal[activeImageIndex] || listaImagensFinal[0])}
                        alt={selectedProductDetails.name}
                        className={styles.modalMainImage}
                      />

                      {listaImagensFinal.length > 1 && (
                        <div className={styles.modalThumbnailsList}>
                          {listaImagensFinal.map((imgUrl: string, idx: number) => (
                            <img
                              key={idx}
                              src={resolveImageUrl(imgUrl)}
                              alt={`Miniatura ${idx + 1}`}
                              onClick={() => setActiveImageIndex(idx)}
                              className={`${styles.modalThumbItem} ${activeImageIndex === idx ? styles.modalThumbActive : styles.modalThumbInactive}`}
                            />
                          ))}
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>

              <div>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '8px' }}>
                  <span className={styles.modalCategoryBadge} style={{ marginBottom: 0 }}>
                    {selectedProductDetails.category}
                  </span>
                  {selectedProductDetails.gender && (
                    <span className={styles.modalCategoryBadge} style={{ background: '#f3e8ff', color: '#6b21a8', marginBottom: 0 }}>
                      {selectedProductDetails.gender}
                    </span>
                  )}
                  <span className={styles.modalCategoryBadge} style={{ background: '#e0f2fe', color: '#0369a1', fontFamily: 'monospace', marginBottom: 0 }}>
                    NCM {selectedProductDetails.ncm || NCM_PADRAO}
                  </span>
                </div>
                <h2 className={styles.modalProductTitle}>{selectedProductDetails.name}</h2>

                <div className={styles.modalPriceBlock}>
                  {selectedProductDetails.hasOffer ? (
                    <div className={styles.modalOfferFlex}>
                      <span className={styles.modalOldPrice}>De R$ {selectedProductDetails.originalPrice.toFixed(2)}</span>
                      <span className={styles.modalNewPrice}>Por R$ {selectedProductDetails.offerPrice.toFixed(2)}</span>
                    </div>
                  ) : (
                    <span className={styles.modalNormalPrice}>R$ {selectedProductDetails.originalPrice.toFixed(2)}</span>
                  )}
                </div>

                <div
                  className={styles.modalDescriptionText}
                  dangerouslySetInnerHTML={{
                    __html: selectedProductDetails.description || 'Nenhuma descrição informada.'
                  }}
                />

                {selectedProductDetails.colors && selectedProductDetails.colors.length > 0 && (
                  <div className={styles.modalSectionGroup}>
                    <label className={styles.modalSectionLabel}>Cores Disponíveis:</label>
                    <div className={styles.modalColorsList}>
                      {selectedProductDetails.colors.map((c: any, idx: number) => {
                        const cId = c.id || selectedProductDetails.rawSizes?.find(s => s.cor?.nome === c.nome)?.corId || null;
                        const isSelected = selectedColorForDetails === cId;
                        const corIsDesativada = c.ativo === false || coresList.find(core => core.id === cId)?.ativo === false;

                        return (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => {
                              setSelectedColorForDetails(cId);
                              setActiveImageIndex(0);
                            }}
                            className={`${styles.modalColorButton} ${isSelected ? styles.modalColorButtonSelected : styles.modalColorButtonUnselected}`}
                            style={corIsDesativada ? { opacity: 0.55, textDecoration: 'line-through', backgroundColor: '#f1f5f9' } : undefined}
                          >
                            {c.hex && (
                              <span
                                className={`${styles.modalColorDot} ${corIsDesativada ? styles.corInativada : ''}`}
                                style={{ backgroundColor: c.hex }}
                              />
                            )}
                            {c.nome}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className={styles.modalSectionGroup}>
                  <label className={styles.modalSectionLabel}>Estoque Disponível por Tamanho:</label>

                  <div className={styles.modalSizesGrid}>
                    {(() => {
                      const rawSizes = selectedProductDetails.rawSizes || [];
                      const tamanhosFiltrados = selectedColorForDetails
                        ? rawSizes.filter(item => item.corId === selectedColorForDetails)
                        : rawSizes;

                      if (tamanhosFiltrados.length === 0) {
                        return <p className={styles.emptyNotice}>Nenhuma variação de tamanho cadastrada.</p>;
                      }

                      return tamanhosFiltrados
                        .sort((a: any, b: any) => {
                          const ordA = a.tamanho?.ordem ?? tamanhosList.find(t => t.id === a.tamanhoId)?.ordem ?? 0;
                          const ordB = b.tamanho?.ordem ?? tamanhosList.find(t => t.id === b.tamanhoId)?.ordem ?? 0;
                          return ordA - ordB;
                        })
                        .map((item, idx) => {
                          const sizeName = item.tamanho?.nome || item.tamanhoId || 'Único';
                          const colorName = item.cor?.nome || 'Padrão';
                          const baseEstoque = item.estoque ?? 0;
                          const qtdReal = getAvailableStockByColorAndSize(selectedProductDetails.id, colorName, sizeName, baseEstoque);

                          const corIsDesativada = item.cor?.ativo === false || coresList.find(c => c.id === item.corId)?.ativo === false;
                          const itemIsDesativado = corIsDesativada || item.ativo === false || item.tamanho?.ativo === false;

                          return (
                            <div
                              key={idx}
                              className={`${styles.modalSizeItemBox} ${qtdReal > 0 ? styles.sizeBoxAvailable : styles.sizeBoxSoldOut}`}
                              style={itemIsDesativado ? { opacity: 0.5, backgroundColor: '#f1f5f9', borderColor: '#cbd5e1' } : undefined}
                            >
                              <div
                                className={styles.modalSizeName}
                                style={itemIsDesativado ? { textDecoration: 'line-through', color: '#94a3b8' } : undefined}
                              >
                                {sizeName}
                              </div>
                              <div className={`${styles.modalSizeStockQty} ${qtdReal > 0 && !itemIsDesativado ? styles.textGreen : styles.textRed}`}>
                                {itemIsDesativado ? 'Desativado' : qtdReal > 0 ? `${qtdReal} un` : 'Esgotado'}
                              </div>
                            </div>
                          );
                        });
                    })()}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      <ClienteFichaModal
        isOpen={fichaModalOpen}
        clienteId={fichaClienteId}
        onClose={fecharFichaCliente}
      />

      <VendaBalcaoModal
        isOpen={vendaBalcaoOpen}
        onClose={async () => {
          setVendaBalcaoOpen(false);
          await handleVendaBalcaoConcluida();
        }}
        apiBaseUrl={API_URL}
        produtos={produtosParaVendaBalcao}
        clientes={clientesCrmList.map((cli) => ({
          id: cli.id,
          nome: cli.nome,
          sobrenome: cli.sobrenome ?? '',
          email: cli.email,
          telefone: cli.telefone ?? undefined,
          cpf: cli.cpf ?? undefined,
          ativo: cli.ativo ?? true,
          empresa: cli.empresa
            ? {
                cnpj: cli.empresa.cnpj,
                razaoSocial: cli.empresa.razaoSocial,
                nomeFantasia: cli.empresa.nomeFantasia ?? undefined,
              }
            : undefined,
        }))}
      />
    </div>
  );
};