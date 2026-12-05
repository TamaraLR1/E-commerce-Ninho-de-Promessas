import React, { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import styles from './VendaBalcaoModal.module.css';
import { formatarCnpjAlfanumerico } from '../../../../utils/documento';

const isDev = import.meta.env.VITE_APP_ENV === 'development';

const RAW_API_URL: string =
  (isDev ? import.meta.env.VITE_API_URL_DEV : import.meta.env.VITE_API_URL) ||
  import.meta.env.VITE_API_URL ||
  'https://api.ninhodepromessas.com.br';

const ASSETS_BASE_URL: string = RAW_API_URL.replace(/\/+$/, '').replace(/\/api$/, '');
const DEFAULT_API_URL: string = `${ASSETS_BASE_URL}/api`;

export type TipoEnderecoBanco = 'FISCAL' | 'ENTREGA' | 'AMBOS';

export interface EnderecoBalcao {
  id?: string | number;
  tipo?: TipoEnderecoBanco | string;
  principal?: boolean;
  createdAt?: string;
  cep?: string;
  rua?: string;
  logradouro?: string;
  numero?: string;
  complemento?: string | null;
  bairro?: string;
  cidade?: string;
  estado?: string;
  uf?: string;
  codigoIbge?: string | null;
}

export interface ClienteBalcaoOpcao {
  id: number | string;
  nome?: string;
  sobrenome?: string;
  email?: string;
  telefone?: string;
  cpf?: string;
  ativo?: boolean;
  enderecos?: EnderecoBalcao[];
  endereco?: EnderecoBalcao | null;
  empresa?: {
    razaoSocial?: string;
    nomeFantasia?: string;
    cnpj?: string;
    enderecoFiscalId?: string | null;
    enderecoFiscal?: EnderecoBalcao | null;
  } | null;
}

export interface VariacaoEstoqueBalcao {
  id: string;
  estoque: number;
  ativo?: boolean;
  corId?: string | null;
  tamanhoId?: string | null;
  cor?: { id?: string; nome?: string; hex?: string } | null;
  tamanho?: { id?: string; nome?: string } | null;
}

export interface ProdutoBalcaoOpcao {
  id: string;
  nome: string;
  preco: number | string;
  temOferta?: boolean;
  precoPromocional?: number | null;
  ativo?: boolean;
  imagens?: { url: string }[];
  tamanhos?: VariacaoEstoqueBalcao[];
  estoques?: VariacaoEstoqueBalcao[];
}

interface ItemCarrinhoBalcao {
  chaveUnica: string;
  produtoId: string;
  nomeProduto: string;
  corId: string | null;
  corNome: string;
  tamanhoId: string | null;
  tamanho: string;
  quantidade: number;
  precoUnitario: number;
  estoqueDisponivel: number;
}

interface OpcaoFreteCotada {
  id: string;
  nome: string;
  empresa?: string;
  preco: number;
  prazo?: string;
}

interface VendaBalcaoModalProps {
  isOpen: boolean;
  onClose: () => void;
  apiBaseUrl?: string;
  authToken?: string | null;
  clientes: ClienteBalcaoOpcao[];
  produtos: ProdutoBalcaoOpcao[];
  onPedidoCriado?: (pedido: any) => void;
  onClienteCadastrado?: (cliente: any) => void;
}

type FormaPagamentoBalcao = 'PAGO_BALCAO' | 'PIX_MP' | 'LINK_MP';
type TipoFaturamentoBalcao = 'PF' | 'PJ';
type IndicadorIEBalcao = 'CONTRIBUINTE' | 'ISENTO' | 'NAO_CONTRIBUINTE';
type TipoDescontoBalcao = 'NENHUM' | 'CUPOM' | 'VALOR' | 'PERCENTUAL';

function formatarMoeda(valor: number): string {
  return valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function apenasDigitos(valor: string): string {
  return valor.replace(/\D/g, '');
}

function formatarCep(valor: string): string {
  const d = apenasDigitos(valor).slice(0, 8);
  if (d.length <= 5) return d;
  return `${d.slice(0, 5)}-${d.slice(5)}`;
}

function formatarCpf(valor: string): string {
  const d = apenasDigitos(valor).slice(0, 11);
  if (d.length <= 3) return d;
  if (d.length <= 6) return `${d.slice(0, 3)}.${d.slice(3)}`;
  if (d.length <= 9) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`;
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
}

function normalizarTextoBusca(valor: string): string {
  return valor
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function formatarTelefone(valor: string): string {
  const d = apenasDigitos(valor).slice(0, 11);
  if (d.length === 0) return '';
  if (d.length <= 2) return `(${d}`;
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

function normalizarTipoEndereco(tipo?: string | null): TipoEnderecoBanco {
  const upper = String(tipo || '').trim().toUpperCase();
  if (upper === 'FISCAL') return 'FISCAL';
  if (upper === 'ENTREGA') return 'ENTREGA';
  return 'AMBOS';
}

function extrairEnderecosDoCliente(cliente?: ClienteBalcaoOpcao | null): EnderecoBalcao[] {
  if (!cliente) return [];
  const lista: EnderecoBalcao[] = [];

  if (Array.isArray(cliente.enderecos)) {
    lista.push(...cliente.enderecos);
  }
  if (cliente.empresa?.enderecoFiscal) {
    lista.push({
      tipo: normalizarTipoEndereco(cliente.empresa.enderecoFiscal.tipo) || 'FISCAL',
      ...cliente.empresa.enderecoFiscal,
    });
  }
  if (cliente.endereco) {
    lista.push(cliente.endereco);
  }

  const unicos = new Map<string, EnderecoBalcao>();
  lista.forEach((end, idx) => {
    if (!end) return;
    const rua = String(end.rua || end.logradouro || '').trim();
    const cep = apenasDigitos(String(end.cep || ''));
    const num = String(end.numero || '').trim();
    if (!rua && !cep) return;
    const tipoNorm = normalizarTipoEndereco(end.tipo);
    const chave = end.id ? String(end.id) : `${tipoNorm}-${cep}-${rua}-${num}-${idx}`;
    if (!unicos.has(chave)) {
      unicos.set(chave, { ...end, tipo: tipoNorm });
    }
  });

  return Array.from(unicos.values());
}

function formatarEnderecoResumo(end?: EnderecoBalcao | null): string {
  if (!end) return '';
  const rua = String(end.rua || end.logradouro || '').trim();
  const numero = String(end.numero || '').trim();
  const bairro = String(end.bairro || '').trim();
  const cidade = String(end.cidade || '').trim();
  const uf = String(end.estado || end.uf || '').trim().toUpperCase();
  const cep = apenasDigitos(String(end.cep || ''));
  const comp = String(end.complemento || '').trim();

  const linhaRua = [rua, numero ? `nº ${numero}` : '', comp ? `(${comp})` : '']
    .filter(Boolean)
    .join(', ');
  const linhaCidade = [bairro, cidade && uf ? `${cidade}/${uf}` : cidade || uf]
    .filter(Boolean)
    .join(' — ');
  const cepFmt = cep.length === 8 ? `CEP ${formatarCep(cep)}` : '';

  return [linhaRua, linhaCidade, cepFmt].filter(Boolean).join(' • ');
}

export const VendaBalcaoModal: React.FC<VendaBalcaoModalProps> = ({
  isOpen,
  onClose,
  apiBaseUrl,
  authToken,
  clientes,
  produtos,
  onPedidoCriado,
  onClienteCadastrado,
}) => {
  const resolvedApiUrl = useMemo(() => {
    const base = (apiBaseUrl || DEFAULT_API_URL).replace(/\/+$/, '');
    return base.endsWith('/api') ? base : `${base}/api`;
  }, [apiBaseUrl]);

  const axiosConfig = useMemo(() => {
    const headers: Record<string, string> = {};
    if (authToken) {
      headers.Authorization = `Bearer ${authToken}`;
    }
    return {
      withCredentials: true,
      headers,
    };
  }, [authToken]);

  const [modoCliente, setModoCliente] = useState<'EXISTENTE' | 'NOVO'>('EXISTENTE');
  const [buscaCliente, setBuscaCliente] = useState('');
  const [clienteIdSelecionado, setClienteIdSelecionado] = useState<string>('');
  const [clientesExtras, setClientesExtras] = useState<ClienteBalcaoOpcao[]>([]);
  const [carregandoClientes, setCarregandoClientes] = useState(false);

  // Cadastro completo para NF-e (PF/PJ + Endereço Fiscal / Principal)
  const [tipoFaturamento, setTipoFaturamento] = useState<TipoFaturamentoBalcao>('PF');
  const [novoNome, setNovoNome] = useState('');
  const [novoSobrenome, setNovoSobrenome] = useState('');
  const [novoCpf, setNovoCpf] = useState('');
  const [novoEmail, setNovoEmail] = useState('');
  const [novoTelefone, setNovoTelefone] = useState('');
  const [novaSenha, setNovaSenha] = useState('');
  const [confirmarNovaSenha, setConfirmarNovaSenha] = useState('');

  // Dados PJ
  const [novoCnpj, setNovoCnpj] = useState('');
  const [novaRazaoSocial, setNovaRazaoSocial] = useState('');
  const [novoNomeFantasia, setNovoNomeFantasia] = useState('');
  const [novoIndicadorIE, setNovoIndicadorIE] = useState<IndicadorIEBalcao>('NAO_CONTRIBUINTE');
  const [novaInscricaoEstadual, setNovaInscricaoEstadual] = useState('');

  // Endereço do Cadastro (FISCAL | ENTREGA | AMBOS)
  const [cadTipoEndereco, setCadTipoEndereco] = useState<TipoEnderecoBanco>('AMBOS');
  const [cadCep, setCadCep] = useState('');
  const [cadRua, setCadRua] = useState('');
  const [cadNumero, setCadNumero] = useState('');
  const [cadComplemento, setCadComplemento] = useState('');
  const [cadBairro, setCadBairro] = useState('');
  const [cadCidade, setCadCidade] = useState('');
  const [cadEstado, setCadEstado] = useState('SC');
  const [cadCodigoIbge, setCadCodigoIbge] = useState('');
  const [buscandoCepCadastro, setBuscandoCepCadastro] = useState(false);

  // Salvar cliente no banco sem fechar venda
  const [salvandoCliente, setSalvandoCliente] = useState(false);
  const [erroCadastroRapido, setErroCadastroRapido] = useState<string | null>(null);
  const [sucessoCadastroRapido, setSucessoCadastroRapido] = useState<string | null>(null);

  // Produtos e Carrinho
  const [idProdutoRapido, setIdProdutoRapido] = useState<string>('');
  const [feedbackIdRapido, setFeedbackIdRapido] = useState<string | null>(null);
  const [produtoSelecionadoId, setProdutoSelecionadoId] = useState<string>('');
  const [variacaoSelecionadaId, setVariacaoSelecionadaId] = useState<string>('');
  const [quantidadeAdd, setQuantidadeAdd] = useState<number>(1);
  const [itensCarrinho, setItensCarrinho] = useState<ItemCarrinhoBalcao[]>([]);

  // Entrega (Etapa 3 -> tipo: 'ENTREGA'), Cotação de Frete, Desconto e Pagamento
  const [retiradaNoBalcao, setRetiradaNoBalcao] = useState<boolean>(true);
  const [cadastrarEnderecoEntregaDiferente, setCadastrarEnderecoEntregaDiferente] =
    useState<boolean>(false);
  const [valorFrete, setValorFrete] = useState<string>('0');
  const [servicoFrete, setServicoFrete] = useState<string>('Retirar na Loja');
  const [cepEntrega, setCepEntrega] = useState('');
  const [ruaEntrega, setRuaEntrega] = useState('');
  const [numeroEntrega, setNumeroEntrega] = useState('');
  const [complementoEntrega, setComplementoEntrega] = useState('');
  const [bairroEntrega, setBairroEntrega] = useState('');
  const [cidadeEntrega, setCidadeEntrega] = useState('');
  const [ufEntrega, setUfEntrega] = useState('SC');
  const [ibgeEntrega, setIbgeEntrega] = useState('');
  const [buscandoCepEntrega, setBuscandoCepEntrega] = useState(false);
  const [buscandoUltimoEntrega, setBuscandoUltimoEntrega] = useState(false);

  const [cotandoFrete, setCotandoFrete] = useState(false);
  const [erroFrete, setErroFrete] = useState<string | null>(null);
  const [opcoesFrete, setOpcoesFrete] = useState<OpcaoFreteCotada[]>([]);
  const [opcaoFreteSelecionadaId, setOpcaoFreteSelecionadaId] = useState<string>('');

  // Desconto (Cupom da loja ou Desconto manual da loja)
  const [tipoDesconto, setTipoDesconto] = useState<TipoDescontoBalcao>('NENHUM');
  const [codigoCupom, setCodigoCupom] = useState('');
  const [cupomAplicado, setCupomAplicado] = useState<{
    codigo: string;
    descricao?: string;
    valorCalculado: number;
  } | null>(null);
  const [valorDescontoManual, setValorDescontoManual] = useState<string>('');
  const [aplicandoCupom, setAplicandoCupom] = useState(false);
  const [erroDesconto, setErroDesconto] = useState<string | null>(null);

  const [formaPagamento, setFormaPagamento] = useState<FormaPagamentoBalcao>('PAGO_BALCAO');
  const [observacao, setObservacao] = useState('');

  const [enviando, setEnviando] = useState(false);
  const [erroMsg, setErroMsg] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  const [resultadoVenda, setResultadoVenda] = useState<{
    pedidoId: string;
    codigoPedido: string;
    total: number;
    formaPagamento: FormaPagamentoBalcao;
    qrCodePix?: string;
    qrCodeBase64Pix?: string;
    paymentLink?: string;
  } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (produtos.length > 0 && !produtoSelecionadoId) {
      setProdutoSelecionadoId(String(produtos[0].id));
    }
  }, [produtos, produtoSelecionadoId]);

  useEffect(() => {
    if (!isOpen || (clientes.length > 0 && clientesExtras.length > 0)) return;

    let cancelado = false;
    const carregarClientesFallback = async () => {
      setCarregandoClientes(true);
      try {
        const rotas = [`${resolvedApiUrl}/clientes/crm`, `${resolvedApiUrl}/clientes`];
        for (const rota of rotas) {
          try {
            const res = await axios.get(rota, axiosConfig);
            const data: any = res.data;
            const lista = Array.isArray(data)
              ? data
              : Array.isArray(data?.clientes)
              ? data.clientes
              : Array.isArray(data?.data)
              ? data.data
              : [];
            if (!cancelado && lista.length > 0) {
              setClientesExtras(lista);
              break;
            }
          } catch {
            // tenta próxima rota
          }
        }
      } finally {
        if (!cancelado) setCarregandoClientes(false);
      }
    };

    carregarClientesFallback();
    return () => {
      cancelado = true;
    };
  }, [isOpen, clientes.length, clientesExtras.length, resolvedApiUrl, axiosConfig]);

  const todosClientes = useMemo(() => {
    const mapa = new Map<string, ClienteBalcaoOpcao>();
    for (const c of clientes) {
      mapa.set(String(c.id), c);
    }
    for (const c of clientesExtras) {
      const anterior = mapa.get(String(c.id));
      mapa.set(String(c.id), anterior ? { ...anterior, ...c } : c);
    }
    return Array.from(mapa.values());
  }, [clientes, clientesExtras]);

  const clienteSelecionado = useMemo(
    () => todosClientes.find((c) => String(c.id) === String(clienteIdSelecionado)) || null,
    [todosClientes, clienteIdSelecionado]
  );

  useEffect(() => {
    if (!isOpen || !clienteIdSelecionado || modoCliente !== 'EXISTENTE') return;

    let cancelado = false;
    const buscarEnderecosCliente = async () => {
      try {
        const rotas = [
          `${resolvedApiUrl}/clientes/${clienteIdSelecionado}`,
          `${resolvedApiUrl}/clientes/${clienteIdSelecionado}/enderecos`,
          `${resolvedApiUrl}/enderecos/usuario/${clienteIdSelecionado}`,
          `${resolvedApiUrl}/enderecos`,
        ];

        for (const rota of rotas) {
          try {
            const res = await axios.get(rota, axiosConfig);
            const data: any = res.data;
            const userObj = data?.cliente || data?.user || data?.data || null;

            let listaEnderecos: EnderecoBalcao[] = Array.isArray(data?.enderecos)
              ? data.enderecos
              : Array.isArray(userObj?.enderecos)
              ? userObj.enderecos
              : Array.isArray(data)
              ? data
              : [];

            if (rota.endsWith('/enderecos') && Array.isArray(listaEnderecos)) {
              listaEnderecos = listaEnderecos.filter(
                (item: any) =>
                  String(item?.userId ?? item?.usuarioId ?? '') === String(clienteIdSelecionado)
              );
            }

            if (!cancelado && (listaEnderecos.length > 0 || userObj?.empresa?.enderecoFiscal)) {
              const combinados = [
                ...listaEnderecos,
                ...(userObj?.empresa?.enderecoFiscal
                  ? [
                      {
                        tipo:
                          normalizarTipoEndereco(userObj.empresa.enderecoFiscal.tipo) || 'FISCAL',
                        ...userObj.empresa.enderecoFiscal,
                      },
                    ]
                  : []),
              ];
              setClientesExtras((prev) => {
                const existente =
                  prev.find((item) => String(item.id) === String(clienteIdSelecionado)) ||
                  clientes.find((item) => String(item.id) === String(clienteIdSelecionado));
                if (!existente && !userObj) return prev;
                const base: ClienteBalcaoOpcao = existente || {
                  id: clienteIdSelecionado,
                  ...(userObj || {}),
                };
                const atualizado: ClienteBalcaoOpcao = {
                  ...base,
                  ...(userObj || {}),
                  enderecos: combinados,
                  endereco: combinados[0] || base.endereco || null,
                  empresa: userObj?.empresa
                    ? { ...(base.empresa || {}), ...userObj.empresa }
                    : base.empresa,
                };
                return [
                  ...prev.filter((item) => String(item.id) !== String(clienteIdSelecionado)),
                  atualizado,
                ];
              });
              break;
            }
          } catch {
            // tenta próxima rota
          }
        }
      } catch {
        // ignora
      }
    };

    buscarEnderecosCliente();
    return () => {
      cancelado = true;
    };
  }, [isOpen, clienteIdSelecionado, modoCliente, resolvedApiUrl, axiosConfig, clientes]);

  const enderecosClienteSelecionado = useMemo(
    () => extrairEnderecosDoCliente(clienteSelecionado),
    [clienteSelecionado]
  );

  const enderecoFiscalCliente = useMemo(() => {
    if (!clienteSelecionado) return null;
    if (clienteSelecionado.empresa?.enderecoFiscal) {
      return {
        tipo: normalizarTipoEndereco(clienteSelecionado.empresa.enderecoFiscal.tipo) || 'FISCAL',
        ...clienteSelecionado.empresa.enderecoFiscal,
      };
    }
    return (
      enderecosClienteSelecionado.find((e) => {
        const t = normalizarTipoEndereco(e.tipo);
        return t === 'FISCAL' || t === 'AMBOS';
      }) || null
    );
  }, [clienteSelecionado, enderecosClienteSelecionado]);

  const ultimoEnderecoEntregaCliente = useMemo(() => {
    if (!clienteSelecionado) return null;
    const entregas = enderecosClienteSelecionado.filter(
      (e) => normalizarTipoEndereco(e.tipo) === 'ENTREGA'
    );
    if (entregas.length > 0) {
      return entregas[entregas.length - 1];
    }
    const ambos = enderecosClienteSelecionado.filter(
      (e) => normalizarTipoEndereco(e.tipo) === 'AMBOS'
    );
    return ambos.length > 0 ? ambos[ambos.length - 1] : null;
  }, [clienteSelecionado, enderecosClienteSelecionado]);

  const limparCamposEntrega = () => {
    setCepEntrega('');
    setRuaEntrega('');
    setNumeroEntrega('');
    setComplementoEntrega('');
    setBairroEntrega('');
    setCidadeEntrega('');
    setUfEntrega('SC');
    setIbgeEntrega('');
    setOpcoesFrete([]);
    setOpcaoFreteSelecionadaId('');
    setErroFrete(null);
  };

  const preencherCamposEntregaComEndereco = (end?: EnderecoBalcao | null) => {
    if (!end) {
      limparCamposEntrega();
      return;
    }
    setCepEntrega(formatarCep(String(end.cep || '')));
    setRuaEntrega(String(end.rua || end.logradouro || ''));
    setNumeroEntrega(String(end.numero || ''));
    setComplementoEntrega(String(end.complemento || ''));
    setBairroEntrega(String(end.bairro || ''));
    setCidadeEntrega(String(end.cidade || ''));
    setUfEntrega(String(end.estado || end.uf || 'SC').toUpperCase());
    setIbgeEntrega(apenasDigitos(String(end.codigoIbge || '')));
  };

  useEffect(() => {
    if (!cadastrarEnderecoEntregaDiferente) return;

    let cancelado = false;
    const carregarUltimoEnderecoEntrega = async () => {
      if (modoCliente === 'EXISTENTE' && clienteIdSelecionado) {
        setBuscandoUltimoEntrega(true);
        try {
          const rotas = [
            `${resolvedApiUrl}/clientes/${clienteIdSelecionado}/enderecos?tipo=ENTREGA`,
            `${resolvedApiUrl}/enderecos/usuario/${clienteIdSelecionado}?tipo=ENTREGA`,
            `${resolvedApiUrl}/clientes/${clienteIdSelecionado}/enderecos`,
            `${resolvedApiUrl}/enderecos/usuario/${clienteIdSelecionado}`,
            `${resolvedApiUrl}/enderecos`,
          ];

          for (const rota of rotas) {
            try {
              const res = await axios.get(rota, axiosConfig);
              const data: any = res.data;
              let lista: EnderecoBalcao[] = Array.isArray(data?.enderecos)
                ? data.enderecos
                : Array.isArray(data?.endereco)
                ? data.endereco
                : Array.isArray(data)
                ? data
                : data?.id
                ? [data]
                : [];

              if (rota.endsWith('/enderecos') && Array.isArray(lista)) {
                lista = lista.filter(
                  (item: any) =>
                    String(item?.userId ?? item?.usuarioId ?? '') === String(clienteIdSelecionado)
                );
              }

              const apenasEntrega = lista.filter(
                (e) => normalizarTipoEndereco(e.tipo) === 'ENTREGA'
              );
              if (!cancelado && apenasEntrega.length > 0) {
                preencherCamposEntregaComEndereco(apenasEntrega[apenasEntrega.length - 1]);
                return;
              }
            } catch {
              // tenta próxima rota
            }
          }
        } finally {
          if (!cancelado) setBuscandoUltimoEntrega(false);
        }
      }

      if (!cancelado) {
        if (ultimoEnderecoEntregaCliente) {
          preencherCamposEntregaComEndereco(ultimoEnderecoEntregaCliente);
        } else if (modoCliente === 'NOVO' && apenasDigitos(cadCep).length === 8) {
          setCepEntrega(formatarCep(cadCep));
          setRuaEntrega(cadRua);
          setNumeroEntrega(cadNumero);
          setComplementoEntrega(cadComplemento);
          setBairroEntrega(cadBairro);
          setCidadeEntrega(cadCidade);
          setUfEntrega(cadEstado.toUpperCase());
          setIbgeEntrega(apenasDigitos(cadCodigoIbge));
        } else {
          limparCamposEntrega();
        }
      }
    };

    carregarUltimoEnderecoEntrega();
    return () => {
      cancelado = true;
    };
  }, [
    cadastrarEnderecoEntregaDiferente,
    modoCliente,
    clienteIdSelecionado,
    resolvedApiUrl,
    axiosConfig,
    ultimoEnderecoEntregaCliente,
    cadCep,
    cadRua,
    cadNumero,
    cadComplemento,
    cadBairro,
    cadCidade,
    cadEstado,
    cadCodigoIbge,
  ]);

  const consultarViaCep = async (cepLimpo: string, destino: 'CADASTRO' | 'ENTREGA') => {
    if (cepLimpo.length !== 8) return;
    if (destino === 'CADASTRO') setBuscandoCepCadastro(true);
    else setBuscandoCepEntrega(true);

    try {
      const response = await fetch(`https://viacep.com.br/ws/${cepLimpo}/json/`);
      const data: any = await response.json();
      if (!data?.erro) {
        if (destino === 'CADASTRO') {
          setCadRua(data.logradouro || '');
          setCadBairro(data.bairro || '');
          setCadCidade(data.localidade || '');
          setCadEstado((data.uf || 'SC').toUpperCase());
          setCadCodigoIbge(data.ibge || '');
        } else {
          setRuaEntrega(data.logradouro || '');
          setBairroEntrega(data.bairro || '');
          setCidadeEntrega(data.localidade || '');
          setUfEntrega((data.uf || 'SC').toUpperCase());
          setIbgeEntrega(data.ibge || '');
        }
      }
    } catch {
      // Falha silenciosa; usuário pode preencher manualmente
    } finally {
      if (destino === 'CADASTRO') setBuscandoCepCadastro(false);
      else setBuscandoCepEntrega(false);
    }
  };

  const handleCepCadastroChange = (valor: string) => {
    const cepFormatado = formatarCep(valor);
    setCadCep(cepFormatado);
    const digits = apenasDigitos(cepFormatado);
    if (digits.length === 8) {
      consultarViaCep(digits, 'CADASTRO');
    }
  };

  const handleCepEntregaChange = (valor: string) => {
    const cepFormatado = formatarCep(valor);
    setCepEntrega(cepFormatado);
    setOpcoesFrete([]);
    setOpcaoFreteSelecionadaId('');
    setErroFrete(null);
    const digits = apenasDigitos(cepFormatado);
    if (digits.length === 8) {
      consultarViaCep(digits, 'ENTREGA');
    }
  };

  const produtoAtual = useMemo(
    () => produtos.find((p) => String(p.id) === String(produtoSelecionadoId)) || null,
    [produtos, produtoSelecionadoId]
  );

  const variacoesDisponiveis = useMemo(() => {
    const lista = produtoAtual?.estoques || produtoAtual?.tamanhos || [];
    return lista.filter((est) => est.ativo !== false && Number(est.estoque) > 0);
  }, [produtoAtual]);

  useEffect(() => {
    if (variacoesDisponiveis.length > 0) {
      const existeAtual = variacoesDisponiveis.some(
        (v) => String(v.id) === String(variacaoSelecionadaId)
      );
      if (!existeAtual) {
        setVariacaoSelecionadaId(String(variacoesDisponiveis[0].id));
      }
    } else {
      setVariacaoSelecionadaId('');
    }
  }, [variacoesDisponiveis, variacaoSelecionadaId]);

  const clientesFiltrados = useMemo(() => {
    const termoNorm = normalizarTextoBusca(buscaCliente);
    const termoDigitos = apenasDigitos(buscaCliente);
    const termoAlfanum = buscaCliente.replace(/[^A-Za-z0-9]/g, '').toLowerCase();

    if (!termoNorm && !termoDigitos) return todosClientes;

    return todosClientes.filter((c) => {
      const nomeCompleto = normalizarTextoBusca(
        `${c.nome || ''} ${c.sobrenome || ''} ${c.empresa?.razaoSocial || ''} ${
          c.empresa?.nomeFantasia || ''
        }`
      );
      const email = normalizarTextoBusca(String(c.email || ''));
      const idStr = String(c.id || '').toLowerCase();

      const cpfDigitos = apenasDigitos(String(c.cpf || ''));
      const cnpjAlfanum = String(c.empresa?.cnpj || '')
        .replace(/[^A-Za-z0-9]/g, '')
        .toLowerCase();
      const foneDigitos = apenasDigitos(String(c.telefone || ''));

      const bateTexto =
        termoNorm.length > 0 &&
        (nomeCompleto.includes(termoNorm) || email.includes(termoNorm) || idStr === termoNorm);

      const bateDigitos =
        termoDigitos.length > 0 &&
        (cpfDigitos.includes(termoDigitos) ||
          foneDigitos.includes(termoDigitos) ||
          cnpjAlfanum.includes(termoDigitos));

      const bateCnpjAlfa =
        termoAlfanum.length >= 4 && cnpjAlfanum.includes(termoAlfanum);

      return bateTexto || bateDigitos || bateCnpjAlfa;
    });
  }, [todosClientes, buscaCliente]);

  const handleBuscaClienteChange = (valor: string) => {
    setBuscaCliente(valor);
    const termoNorm = normalizarTextoBusca(valor);
    const termoDigitos = apenasDigitos(valor);

    if (!termoNorm && !termoDigitos) return;

    const correspondencias = todosClientes.filter((c) => {
      const nomeCompleto = normalizarTextoBusca(
        `${c.nome || ''} ${c.sobrenome || ''} ${c.empresa?.razaoSocial || ''} ${
          c.empresa?.nomeFantasia || ''
        }`
      );
      const email = normalizarTextoBusca(String(c.email || ''));
      const cpfDigitos = apenasDigitos(String(c.cpf || ''));
      const cnpjAlfanum = String(c.empresa?.cnpj || '')
        .replace(/[^A-Za-z0-9]/g, '')
        .toLowerCase();
      const foneDigitos = apenasDigitos(String(c.telefone || ''));

      return (
        (termoNorm.length > 0 &&
          (nomeCompleto.includes(termoNorm) || email.includes(termoNorm))) ||
        (termoDigitos.length > 0 &&
          (cpfDigitos.includes(termoDigitos) ||
            foneDigitos.includes(termoDigitos) ||
            cnpjAlfanum.includes(termoDigitos)))
      );
    });

    if (correspondencias.length === 1) {
      setClienteIdSelecionado(String(correspondencias[0].id));
    }
  };

  const getPrecoEfetivoProduto = (prod: ProdutoBalcaoOpcao): number => {
    if (
      prod.temOferta &&
      prod.precoPromocional !== null &&
      prod.precoPromocional !== undefined &&
      Number(prod.precoPromocional) > 0
    ) {
      return Number(prod.precoPromocional);
    }
    return Number(prod.preco || 0);
  };

  const adicionarProdutoAoCarrinho = (
    prod: ProdutoBalcaoOpcao,
    variacao: VariacaoEstoqueBalcao,
    qtdDesejada: number
  ): string | null => {
    const estoqueMax = Number(variacao.estoque || 0);
    const corNome = variacao.cor?.nome || 'Padrão';
    const tamanhoNome = variacao.tamanho?.nome || 'Único';
    const chaveUnica = `${prod.id}-${variacao.id}`;

    const existente = itensCarrinho.find((i) => i.chaveUnica === chaveUnica);
    const novaQtdTotal = (existente?.quantidade || 0) + qtdDesejada;

    if (novaQtdTotal > estoqueMax) {
      return `Estoque insuficiente para ${prod.nome} (${corNome}/${tamanhoNome}). Disponível: ${estoqueMax}.`;
    }

    const precoUnit = getPrecoEfetivoProduto(prod);

    if (existente) {
      setItensCarrinho((prev) =>
        prev.map((i) =>
          i.chaveUnica === chaveUnica ? { ...i, quantidade: novaQtdTotal } : i
        )
      );
    } else {
      setItensCarrinho((prev) => [
        ...prev,
        {
          chaveUnica,
          produtoId: String(prod.id),
          nomeProduto: prod.nome,
          corId: variacao.corId || variacao.cor?.id || null,
          corNome,
          tamanhoId: variacao.tamanhoId || variacao.tamanho?.id || null,
          tamanho: tamanhoNome,
          quantidade: qtdDesejada,
          precoUnitario: precoUnit,
          estoqueDisponivel: estoqueMax,
        },
      ]);
    }
    return null;
  };

  const handleAdicionarPorId = () => {
    setErroMsg(null);
    setFeedbackIdRapido(null);

    const idLimpo = idProdutoRapido.trim();
    if (!idLimpo) {
      setErroMsg('Digite ou cole o ID do produto para localizar.');
      return;
    }

    const encontrado = produtos.find(
      (p) => String(p.id).trim().toLowerCase() === idLimpo.toLowerCase()
    );

    if (!encontrado) {
      setErroMsg(`Nenhum produto encontrado com o ID "${idLimpo}".`);
      return;
    }

    setProdutoSelecionadoId(String(encontrado.id));

    const listaVariacoes = (encontrado.estoques || encontrado.tamanhos || []).filter(
      (est) => est.ativo !== false && Number(est.estoque) > 0
    );

    if (listaVariacoes.length === 0) {
      setErroMsg(`O produto "${encontrado.nome}" está sem variação com estoque disponível.`);
      return;
    }

    const primeiraVar = listaVariacoes[0];
    setVariacaoSelecionadaId(String(primeiraVar.id));

    const erroAdd = adicionarProdutoAoCarrinho(
      encontrado,
      primeiraVar,
      Math.max(1, Number(quantidadeAdd || 1))
    );

    if (erroAdd) {
      setErroMsg(erroAdd);
      return;
    }

    setQuantidadeAdd(1);
    setIdProdutoRapido('');
    setFeedbackIdRapido(
      `Adicionado: ${encontrado.nome} (${primeiraVar.cor?.nome || 'Padrão'} / ${
        primeiraVar.tamanho?.nome || 'Único'
      }).`
    );
  };

  const handleAdicionarItem = () => {
    setErroMsg(null);
    setFeedbackIdRapido(null);

    if (!produtoAtual) {
      setErroMsg('Selecione um produto.');
      return;
    }
    const variacao = variacoesDisponiveis.find(
      (v) => String(v.id) === String(variacaoSelecionadaId)
    );
    if (!variacao) {
      setErroMsg('Selecione uma variação (cor/tamanho) com estoque disponível.');
      return;
    }

    const erroAdd = adicionarProdutoAoCarrinho(
      produtoAtual,
      variacao,
      Math.max(1, Number(quantidadeAdd || 1))
    );

    if (erroAdd) {
      setErroMsg(erroAdd);
      return;
    }

    setQuantidadeAdd(1);
  };

  const handleRemoverItem = (chaveUnica: string) => {
    setItensCarrinho((prev) => prev.filter((i) => i.chaveUnica !== chaveUnica));
  };

  const subtotal = useMemo(
    () => itensCarrinho.reduce((acc, item) => acc + item.quantidade * item.precoUnitario, 0),
    [itensCarrinho]
  );

  const freteNumerico = useMemo(() => {
    if (retiradaNoBalcao) return 0;
    const parsed = Number(String(valorFrete).replace(',', '.'));
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }, [retiradaNoBalcao, valorFrete]);

  const descontoNumerico = useMemo(() => {
    if (tipoDesconto === 'NENHUM' || subtotal <= 0) return 0;

    if (tipoDesconto === 'CUPOM') {
      if (!cupomAplicado) return 0;
      const val = Number(cupomAplicado.valorCalculado || 0);
      return Number.isFinite(val) && val > 0 ? Math.min(val, subtotal) : 0;
    }

    const parsed = Number(String(valorDescontoManual).replace(',', '.'));
    if (!Number.isFinite(parsed) || parsed <= 0) return 0;

    if (tipoDesconto === 'PERCENTUAL') {
      const pct = Math.min(100, parsed);
      return Number(((subtotal * pct) / 100).toFixed(2));
    }

    return Math.min(Number(parsed.toFixed(2)), subtotal);
  }, [tipoDesconto, cupomAplicado, valorDescontoManual, subtotal]);

  const totalGeral = useMemo(
    () => Math.max(0, Number((subtotal + freteNumerico - descontoNumerico).toFixed(2))),
    [subtotal, freteNumerico, descontoNumerico]
  );

  const handleAplicarCupomLoja = async () => {
    setErroDesconto(null);
    const limpo = codigoCupom.trim().toUpperCase();

    if (!limpo) {
      setErroDesconto('Digite o código do cupom.');
      return;
    }
    if (subtotal <= 0) {
      setErroDesconto('Adicione ao menos um item antes de aplicar o cupom.');
      return;
    }

    setAplicandoCupom(true);
    try {
      const res = await axios.post(
        `${resolvedApiUrl}/cupons/validar`,
        {
          codigo: limpo,
          subtotal,
          valorPedido: subtotal,
          clienteId:
            modoCliente === 'EXISTENTE' && clienteIdSelecionado
              ? clienteIdSelecionado
              : undefined,
        },
        axiosConfig
      );

      const data: any = res.data;
      const cupomObj = data?.cupom || data;
      let calculado = Number(
        data?.desconto ?? data?.valorDesconto ?? data?.descontoValor ?? 0
      );

      if (!calculado && cupomObj) {
        const tipo = String(cupomObj.tipo || cupomObj.tipoDesconto || '').toUpperCase();
        const rawVal = Number(cupomObj.valor ?? cupomObj.desconto ?? 0);
        if (tipo.includes('PERC') || tipo === '%') {
          calculado = Number(((subtotal * rawVal) / 100).toFixed(2));
        } else {
          calculado = rawVal;
        }
      }

      calculado = Math.max(0, Math.min(Number(calculado.toFixed(2)), subtotal));

      setCupomAplicado({
        codigo: cupomObj?.codigo || limpo,
        descricao: cupomObj?.descricao || undefined,
        valorCalculado: calculado,
      });
    } catch (err: any) {
      setCupomAplicado(null);
      setErroDesconto(
        err?.response?.data?.message ||
          err?.response?.data?.error ||
          'Cupom inválido ou não aplicável.'
      );
    } finally {
      setAplicandoCupom(false);
    }
  };

  const cepEfetivoEntrega = useMemo(() => {
    const cepEntDigits = apenasDigitos(cepEntrega);
    if (cepEntDigits.length === 8) return cepEntDigits;
    const cepFiscalDigits = apenasDigitos(String(enderecoFiscalCliente?.cep || ''));
    if (cepFiscalDigits.length === 8) return cepFiscalDigits;
    const cepCadDigits = apenasDigitos(cadCep);
    if (modoCliente === 'NOVO' && cepCadDigits.length === 8) {
      return cepCadDigits;
    }
    return '';
  }, [cepEntrega, enderecoFiscalCliente, cadCep, modoCliente]);

  const normalizarOpcoesFrete = (rawData: any): OpcaoFreteCotada[] => {
    const listaBruta = Array.isArray(rawData)
      ? rawData
      : Array.isArray(rawData?.opcoes)
      ? rawData.opcoes
      : Array.isArray(rawData?.fretes)
      ? rawData.fretes
      : Array.isArray(rawData?.cotacoes)
      ? rawData.cotacoes
      : Array.isArray(rawData?.data)
      ? rawData.data
      : [];

    return listaBruta
      .filter(
        (op: any) =>
          !op?.error &&
          (op?.price !== undefined || op?.valor !== undefined || op?.preco !== undefined)
      )
      .map((op: any, idx: number) => {
        const valorRaw = op.valor ?? op.preco ?? op.price ?? op.custom_price ?? 0;
        const precoNum = Number(String(valorRaw).replace(',', '.')) || 0;
        const prazoRaw =
          op.prazo ||
          op.prazoEntrega ||
          (op.custom_delivery_time
            ? `Até ${op.custom_delivery_time} dias úteis`
            : op.delivery_time
            ? `${op.delivery_time} dia(s) úteis`
            : op.delivery_range?.max
            ? `Até ${op.delivery_range.max} dia(s) úteis`
            : undefined);

        const nomeServico = String(
          op.servico || op.servicoFrete || op.name || op.nome || `Opção ${idx + 1}`
        );
        const empresaNome = op.empresa || op.company?.name || op.transportadora || '';

        return {
          id: String(op.id ?? `${nomeServico}-${idx}`),
          nome:
            empresaNome && !nomeServico.toLowerCase().includes(empresaNome.toLowerCase())
              ? `${empresaNome} — ${nomeServico}`
              : nomeServico,
          empresa: empresaNome || undefined,
          preco: Number(precoNum.toFixed(2)),
          prazo: prazoRaw ? String(prazoRaw) : undefined,
        };
      });
  };

  const handleCotarFreteCheckout = async () => {
    setErroFrete(null);
    setOpcoesFrete([]);

    if (itensCarrinho.length === 0) {
      setErroFrete('Adicione ao menos um produto antes de cotar o frete.');
      return;
    }

    if (cepEfetivoEntrega.length !== 8) {
      setErroFrete('Informe um CEP válido com 8 dígitos para calcular o frete.');
      return;
    }

    setCotandoFrete(true);
    try {
      const produtosParaEnvio = itensCarrinho.map((item) => ({
        produtoId: item.produtoId,
        quantidade: item.quantidade,
      }));

      const res = await axios.post(
        `${resolvedApiUrl}/frete/calcular`,
        {
          cepDestino: cepEfetivoEntrega,
          itens: produtosParaEnvio,
          products: produtosParaEnvio,
        },
        axiosConfig
      );

      const opcoesEncontradas = normalizarOpcoesFrete(res.data);
      if (opcoesEncontradas.length === 0) {
        setErroFrete(
          'Nenhuma transportadora retornou cotação para este CEP. Preencha o frete manualmente se necessário.'
        );
        return;
      }

      setOpcoesFrete(opcoesEncontradas);
      const primeira = opcoesEncontradas[0];
      setOpcaoFreteSelecionadaId(primeira.id);
      setServicoFrete(primeira.nome);
      setValorFrete(primeira.preco.toFixed(2));
    } catch (err: any) {
      setErroFrete(err?.response?.data?.message || err?.message || 'Erro ao consultar /frete/calcular.');
    } finally {
      setCotandoFrete(false);
    }
  };

  const handleSelecionarOpcaoFrete = (opcao: OpcaoFreteCotada) => {
    setOpcaoFreteSelecionadaId(opcao.id);
    setServicoFrete(opcao.nome);
    setValorFrete(opcao.preco.toFixed(2));
    setErroFrete(null);
  };

  const validarCadastroCompleto = (exigirSenha = true): string | null => {
    if (!novoNome.trim()) return 'Informe o primeiro nome do cliente.';
    if (!novoSobrenome.trim()) return 'Informe o sobrenome do cliente.';

    const cpfDigits = apenasDigitos(novoCpf);
    if (cpfDigits.length !== 11) {
      return 'Informe um CPF válido com 11 dígitos (obrigatório no cadastro).';
    }

    const emailLimpo = novoEmail.trim();
    if (!emailLimpo || !emailLimpo.includes('@')) {
      return 'Informe um e-mail válido para o cadastro e envio da NF-e.';
    }

    const foneDigits = apenasDigitos(novoTelefone);
    if (foneDigits.length < 10) {
      return 'Informe um telefone/WhatsApp válido com DDD.';
    }

    if (exigirSenha || novaSenha.length > 0 || confirmarNovaSenha.length > 0) {
      if (novaSenha.length < 8) {
        return 'A senha deve ter no mínimo 8 dígitos.';
      }
      if (novaSenha !== confirmarNovaSenha) {
        return 'As senhas não conferem.';
      }
    }

    if (tipoFaturamento === 'PJ') {
      const cnpjLimpo = novoCnpj.replace(/[^A-Za-z0-9]/g, '');
      if (cnpjLimpo.length !== 14) {
        return 'Informe um CNPJ válido com 14 caracteres.';
      }
      if (!novaRazaoSocial.trim()) {
        return 'Informe a Razão Social da empresa.';
      }
      if (novoIndicadorIE === 'CONTRIBUINTE' && !novaInscricaoEstadual.trim()) {
        return 'Para contribuinte de ICMS, informe a Inscrição Estadual.';
      }
    }

    if (apenasDigitos(cadCep).length !== 8) {
      return 'Informe um CEP válido com 8 dígitos no endereço fiscal (NF-e).';
    }
    if (!cadRua.trim()) return 'Informe a rua/logradouro do endereço fiscal.';
    if (!cadNumero.trim()) return 'Informe o número do endereço fiscal (ou "S/N").';
    if (!cadBairro.trim()) return 'Informe o bairro do endereço fiscal.';
    if (!cadCidade.trim()) return 'Informe a cidade do endereço fiscal.';
    if (cadEstado.trim().length !== 2) return 'Informe a UF com 2 letras (ex: SC).';

    return null;
  };

  const montarEnderecoFiscalPayload = () => ({
    tipo: cadTipoEndereco,
    cep: apenasDigitos(cadCep),
    rua: cadRua.trim(),
    numero: cadNumero.trim(),
    complemento: cadComplemento.trim() || null,
    bairro: cadBairro.trim(),
    cidade: cadCidade.trim(),
    estado: cadEstado.trim().toUpperCase(),
    codigoIbge: apenasDigitos(cadCodigoIbge) || null,
  });

  const montarEnderecoEntregaPayload = () => ({
    tipo: 'ENTREGA' as TipoEnderecoBanco,
    cep: apenasDigitos(cepEntrega),
    rua: ruaEntrega.trim(),
    numero: numeroEntrega.trim() || 'S/N',
    complemento: complementoEntrega.trim() || null,
    bairro: bairroEntrega.trim(),
    cidade: cidadeEntrega.trim(),
    estado: ufEntrega.trim().toUpperCase(),
    codigoIbge: apenasDigitos(ibgeEntrega) || null,
  });

  const handleSalvarClienteNoBanco = async () => {
    setErroCadastroRapido(null);
    setSucessoCadastroRapido(null);

    const erroValidacao = validarCadastroCompleto(true);
    if (erroValidacao) {
      setErroCadastroRapido(erroValidacao);
      return;
    }

    setSalvandoCliente(true);
    try {
      const enderecoFiscalObj = montarEnderecoFiscalPayload();

      const payloadCliente = {
        tipoPessoa: tipoFaturamento,
        tipoFaturamento,
        nome: novoNome.trim(),
        sobrenome: novoSobrenome.trim(),
        cpf: apenasDigitos(novoCpf),
        email: novoEmail.trim().toLowerCase(),
        telefone: apenasDigitos(novoTelefone),
        senha: novaSenha,
        confirmarSenha: confirmarNovaSenha,
        ...(tipoFaturamento === 'PJ'
          ? {
              cnpj: novoCnpj.replace(/[^A-Za-z0-9]/g, '').toUpperCase(),
              razaoSocial: novaRazaoSocial.trim(),
              nomeFantasia: novoNomeFantasia.trim() || null,
              indicadorIE: novoIndicadorIE,
              inscricaoEstadual:
                novoIndicadorIE === 'CONTRIBUINTE'
                  ? novaInscricaoEstadual.trim()
                  : null,
              empresa: {
                cnpj: novoCnpj.replace(/[^A-Za-z0-9]/g, '').toUpperCase(),
                razaoSocial: novaRazaoSocial.trim(),
                nomeFantasia: novoNomeFantasia.trim() || null,
                indicadorIE: novoIndicadorIE,
                inscricaoEstadual:
                  novoIndicadorIE === 'CONTRIBUINTE'
                    ? novaInscricaoEstadual.trim()
                    : null,
              },
            }
          : {}),
        ...enderecoFiscalObj,
        endereco: enderecoFiscalObj,
        enderecoFiscal: enderecoFiscalObj,
      };

      const rotasCandidatas = [
        `${resolvedApiUrl}/clientes`,
        `${resolvedApiUrl}/admin/clientes`,
        `${resolvedApiUrl}/register`,
      ];

      let clienteCriado: any = null;
      let ultimoErro = 'Não foi possível cadastrar a pessoa no banco.';

      for (const rota of rotasCandidatas) {
        try {
          const res = await axios.post(rota, payloadCliente, axiosConfig);
          const data: any = res.data;
          clienteCriado = data?.cliente || data?.user || data?.data || data;
          break;
        } catch (err: any) {
          if (err?.response?.status === 404) continue;
          ultimoErro = err?.response?.data?.error || err?.response?.data?.message || ultimoErro;
        }
      }

      if (!clienteCriado) {
        setErroCadastroRapido(ultimoErro);
        return;
      }

      const enderecosRetornados = Array.isArray(clienteCriado?.enderecos)
        ? clienteCriado.enderecos
        : clienteCriado?.endereco
        ? [clienteCriado.endereco]
        : [enderecoFiscalObj];

      const clienteNormalizado: ClienteBalcaoOpcao = {
        id: clienteCriado?.id ?? Date.now(),
        nome: clienteCriado?.nome || novoNome.trim(),
        sobrenome: clienteCriado?.sobrenome || novoSobrenome.trim(),
        email: clienteCriado?.email || novoEmail.trim().toLowerCase(),
        telefone: clienteCriado?.telefone || apenasDigitos(novoTelefone),
        cpf: clienteCriado?.cpf || apenasDigitos(novoCpf),
        ativo: true,
        enderecos: enderecosRetornados,
        endereco: enderecosRetornados[0] || enderecoFiscalObj,
        empresa:
          clienteCriado?.empresa ||
          (tipoFaturamento === 'PJ'
            ? {
                razaoSocial: novaRazaoSocial.trim(),
                nomeFantasia: novoNomeFantasia.trim() || undefined,
                cnpj: novoCnpj.replace(/[^A-Za-z0-9]/g, '').toUpperCase(),
                enderecoFiscal: enderecoFiscalObj,
              }
            : null),
      };

      setClientesExtras((prev) => [
        ...prev.filter((item) => String(item.id) !== String(clienteNormalizado.id)),
        clienteNormalizado,
      ]);

      if (clienteNormalizado.id !== undefined) {
        setClienteIdSelecionado(String(clienteNormalizado.id));
      }

      if (onClienteCadastrado) {
        onClienteCadastrado({ ...clienteCriado, enderecos: enderecosRetornados });
      }

      setSucessoCadastroRapido(
        `Cadastro de "${
          clienteNormalizado.empresa?.razaoSocial ||
          `${clienteNormalizado.nome || ''} ${clienteNormalizado.sobrenome || ''}`.trim()
        }" salvo com endereço ${cadTipoEndereco}!`
      );
    } catch (err: any) {
      setErroCadastroRapido(
        err?.response?.data?.message || err?.message || 'Erro ao salvar cliente no banco.'
      );
    } finally {
      setSalvandoCliente(false);
    }
  };

  const handleConfirmarVenda = async (e: React.FormEvent) => {
    e.preventDefault();
    setErroMsg(null);
    setCopiado(false);

    if (itensCarrinho.length === 0) {
      setErroMsg('Adicione pelo menos um item ao pedido antes de registrar.');
      return;
    }

    if (modoCliente === 'EXISTENTE' && !clienteIdSelecionado) {
      setErroMsg('Selecione um cliente existente ou mude para "Novo cadastro (NF-e)".');
      return;
    }

    if (modoCliente === 'NOVO') {
      const erroValidacao = validarCadastroCompleto(false);
      if (erroValidacao) {
        setErroMsg(erroValidacao);
        return;
      }
    }

    if (cadastrarEnderecoEntregaDiferente) {
      if (
        apenasDigitos(cepEntrega).length !== 8 ||
        !ruaEntrega.trim() ||
        !bairroEntrega.trim() ||
        !cidadeEntrega.trim() ||
        ufEntrega.trim().length !== 2
      ) {
        setErroMsg(
          'Preencha o endereço completo de entrega (CEP, Rua, Bairro, Cidade e UF) para salvar como ENTREGA.'
        );
        return;
      }
    }

    setEnviando(true);
    try {
      const enderecoFiscalObj = montarEnderecoFiscalPayload();
      const enderecoEntregaObj = montarEnderecoEntregaPayload();

      const payload: any = {
        ...(modoCliente === 'EXISTENTE'
          ? {
              clienteId: Number(clienteIdSelecionado) || clienteIdSelecionado,
              ...(cadastrarEnderecoEntregaDiferente
                ? {
                    enderecoEntrega: enderecoEntregaObj,
                    enderecoCliente: enderecoEntregaObj,
                  }
                : {}),
            }
          : {
              cadastroCompleto: {
                tipoFaturamento,
                nome: novoNome.trim(),
                sobrenome: novoSobrenome.trim(),
                cpf: apenasDigitos(novoCpf),
                email: novoEmail.trim().toLowerCase(),
                telefone: apenasDigitos(novoTelefone),
                ...(novaSenha ? { senha: novaSenha, confirmarSenha: confirmarNovaSenha } : {}),
                ...(tipoFaturamento === 'PJ'
                  ? {
                      empresa: {
                        cnpj: novoCnpj.replace(/[^A-Za-z0-9]/g, '').toUpperCase(),
                        razaoSocial: novaRazaoSocial.trim(),
                        nomeFantasia: novoNomeFantasia.trim() || null,
                        indicadorIE: novoIndicadorIE,
                        inscricaoEstadual:
                          novoIndicadorIE === 'CONTRIBUINTE'
                            ? novaInscricaoEstadual.trim()
                            : null,
                        enderecoFiscal: enderecoFiscalObj,
                      },
                    }
                  : {}),
                endereco: enderecoFiscalObj,
                enderecoFiscal: enderecoFiscalObj,
              },
              ...(cadastrarEnderecoEntregaDiferente ? { enderecoEntrega: enderecoEntregaObj } : {}),
            }),
        itens: itensCarrinho.map((item) => ({
          produtoId: item.produtoId,
          nomeProduto: item.nomeProduto,
          corId: item.corId,
          corNome: item.corNome,
          tamanhoId: item.tamanhoId,
          tamanho: item.tamanho,
          quantidade: item.quantidade,
          precoUnitario: item.precoUnitario,
        })),
        retiradaNoBalcao,
        valorFrete: freteNumerico,
        servicoFrete: retiradaNoBalcao
          ? 'Retirar na Loja'
          : servicoFrete.trim() || 'Entrega Combinada / WhatsApp',
        descontoValor: descontoNumerico,
        tipoDesconto,
        cupomCodigo:
          tipoDesconto === 'CUPOM' && cupomAplicado ? cupomAplicado.codigo : null,
        formaPagamentoBalcao: formaPagamento,
        observacaoBalcao: observacao.trim(),
      };

      const res = await axios.post(`${resolvedApiUrl}/pedidos/balcao`, payload, axiosConfig);
      const data: any = res.data;
      const pedidoCriado = data?.pedido;

      setResultadoVenda({
        pedidoId: String(pedidoCriado.id),
        codigoPedido: String(pedidoCriado.codigoPedido || pedidoCriado.id.slice(0, 8)),
        total: Number(pedidoCriado.valorTotal ?? totalGeral),
        formaPagamento,
        qrCodePix: data?.pagamento?.qrCodePix || pedidoCriado.qrCodePix,
        qrCodeBase64Pix: data?.pagamento?.qrCodeBase64Pix || pedidoCriado.qrCodeBase64Pix,
        paymentLink: data?.pagamento?.paymentLink || pedidoCriado.paymentLink,
      });

      if (onPedidoCriado) {
        onPedidoCriado(pedidoCriado);
      }
    } catch (err: any) {
      const msgErro =
        err?.response?.data?.message || err?.message || 'Erro ao enviar venda no balcão.';
      setErroMsg(msgErro);
    } finally {
      setEnviando(false);
    }
  };

  const handleCopiarTexto = async (texto: string) => {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2500);
    } catch {
      setCopiado(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className={styles.overlay} onClick={onClose}>
      <div className={`${styles.modal} ${styles.vendaBalcaoModal}`} onClick={(e) => e.stopPropagation()}>
        <div className={styles.header}>
          <div className={styles.headerTitleGroup}>
            <h2 className={styles.title}>Venda no Balcão / WhatsApp</h2>
            <p className={styles.subtitle}>
              Registre pedidos assistidos com cadastro fiscal completo (NF-e), baixe estoque e gere PIX ou Link Mercado Pago.
            </p>
          </div>
          <button
            type="button"
            className={styles.closeButton}
            onClick={onClose}
            aria-label="Fechar modal"
          >
            ×
          </button>
        </div>

        <form className={styles.body} onSubmit={handleConfirmarVenda}>
          {erroMsg && <div className={styles.errorBox}>{erroMsg}</div>}

          {resultadoVenda ? (
            <div className={styles.resultBox}>
              <strong>
                Pedido #{resultadoVenda.codigoPedido} registrado ({formatarMoeda(resultadoVenda.total)})!
              </strong>
              <span>
                {resultadoVenda.formaPagamento === 'PAGO_BALCAO'
                  ? 'Pagamento confirmado no balcão. O estoque foi abatido e o pedido entrou no fluxo de NF-e.'
                  : 'Pedido criado com estoque reservado. Envie os dados abaixo para a cliente no WhatsApp:'}
              </span>

              {resultadoVenda.paymentLink && (
                <div className={styles.linkActionRow}>
                  <a
                    href={resultadoVenda.paymentLink}
                    target="_blank"
                    rel="noreferrer"
                    className={styles.secondaryButton}
                  >
                    Abrir Link de Pagamento
                  </a>
                  <button
                    type="button"
                    className={styles.secondaryButton}
                    onClick={() => handleCopiarTexto(resultadoVenda.paymentLink!)}
                  >
                    {copiado ? 'Link copiado!' : 'Copiar Link'}
                  </button>
                </div>
              )}

              {resultadoVenda.qrCodeBase64Pix && (
                <img
                  src={`data:image/png;base64,${resultadoVenda.qrCodeBase64Pix}`}
                  alt="QR Code PIX"
                  className={styles.qrImage}
                />
              )}

              {resultadoVenda.qrCodePix && (
                <>
                  <span className={styles.label}>PIX Copia e Cola:</span>
                  <div className={styles.pixCodeBlock}>{resultadoVenda.qrCodePix}</div>
                  <div className={styles.linkActionRow}>
                    <button
                      type="button"
                      className={styles.secondaryButton}
                      onClick={() => handleCopiarTexto(resultadoVenda.qrCodePix!)}
                    >
                      {copiado ? 'PIX copiado!' : 'Copiar código PIX'}
                    </button>
                  </div>
                </>
              )}
            </div>
          ) : (
            <>
              {/* 1. Cliente */}
              <div className={styles.section}>
                <div className={styles.sectionHeader}>
                  <h3 className={styles.sectionTitle}>1. Cliente (Dados Obrigatórios para NF-e)</h3>
                  <div className={styles.modeSwitch}>
                    <button
                      type="button"
                      className={`${styles.modeButton} ${
                        modoCliente === 'EXISTENTE' ? styles.modeButtonActive : ''
                      }`}
                      onClick={() => setModoCliente('EXISTENTE')}
                    >
                      Cliente existente
                    </button>
                    <button
                      type="button"
                      className={`${styles.modeButton} ${
                        modoCliente === 'NOVO' ? styles.modeButtonActive : ''
                      }`}
                      onClick={() => setModoCliente('NOVO')}
                    >
                      Novo cadastro (NF-e)
                    </button>
                  </div>
                </div>

                {modoCliente === 'EXISTENTE' ? (
                  <>
                    <div className={`${styles.grid2} ${styles.vendaBalcaoClienteBox}`}>
                      <div className={styles.field}>
                        <label className={styles.label}>
                          Buscar cliente ({todosClientes.length} na base)
                        </label>
                        <input
                          type="text"
                          className={styles.input}
                          placeholder="Nome, e-mail, CPF/CNPJ ou WhatsApp..."
                          value={buscaCliente}
                          onChange={(e) => handleBuscaClienteChange(e.target.value)}
                        />
                      </div>
                      <div className={styles.field}>
                        <label className={styles.label}>
                          Selecionar na lista ({clientesFiltrados.length}{' '}
                          {clientesFiltrados.length === 1 ? 'encontrado' : 'encontrados'})
                        </label>
                        <select
                          className={styles.select}
                          value={clienteIdSelecionado}
                          onChange={(e) => setClienteIdSelecionado(e.target.value)}
                          disabled={carregandoClientes}
                        >
                          <option value="">
                            {carregandoClientes
                              ? 'Carregando clientes...'
                              : clientesFiltrados.length === 0
                              ? 'Nenhum cliente encontrado para a busca'
                              : 'Escolha um cliente...'}
                          </option>
                          {clientesFiltrados.map((c) => {
                            const rotulo =
                              c.empresa?.razaoSocial ||
                              `${c.nome || ''} ${c.sobrenome || ''}`.trim() ||
                              c.email ||
                              `Cliente #${c.id}`;
                            return (
                              <option key={String(c.id)} value={String(c.id)}>
                                {rotulo} {c.telefone ? `— ${c.telefone}` : ''}
                              </option>
                            );
                          })}
                        </select>
                      </div>
                    </div>

                    {buscaCliente.trim().length > 0 && clientesFiltrados.length > 0 && (
                      <div className={`${styles.searchMatchesList} ${styles.vendaBalcaoClienteLista}`}>
                        {clientesFiltrados.slice(0, 6).map((c) => {
                          const selecionado = String(c.id) === String(clienteIdSelecionado);
                          const rotulo =
                            c.empresa?.razaoSocial ||
                            `${c.nome || ''} ${c.sobrenome || ''}`.trim() ||
                            c.email ||
                            `Cliente #${c.id}`;
                          return (
                            <button
                              key={String(c.id)}
                              type="button"
                              className={`${styles.searchMatchItem} ${styles.vendaBalcaoClienteItem} ${
                                selecionado ? styles.searchMatchItemActive : ''
                              }`}
                              onClick={() => setClienteIdSelecionado(String(c.id))}
                            >
                              <span>
                                <strong>{rotulo}</strong>
                                {c.email ? ` • ${c.email}` : ''}
                              </span>
                              <span className={styles.helperHint}>
                                {c.empresa?.cnpj
                                  ? formatarCnpjAlfanumerico(c.empresa.cnpj)
                                  : c.cpf
                                  ? formatarCpf(c.cpf)
                                  : c.telefone || 'Selecionar'}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {clienteSelecionado && (
                      <div className={styles.selectedClienteCard}>
                        <span>
                          <strong>Cliente:</strong>{' '}
                          {clienteSelecionado.empresa?.razaoSocial ||
                            `${clienteSelecionado.nome || ''} ${clienteSelecionado.sobrenome || ''}`.trim()}
                        </span>
                        <span>
                          <strong>WhatsApp:</strong> {clienteSelecionado.telefone || 'Não informado'}
                        </span>
                        <span>
                          <strong>Doc:</strong>{' '}
                          {clienteSelecionado.empresa?.cnpj
                            ? formatarCnpjAlfanumerico(clienteSelecionado.empresa.cnpj)
                            : clienteSelecionado.cpf
                            ? formatarCpf(clienteSelecionado.cpf)
                            : 'Não informado'}
                        </span>
                        {enderecoFiscalCliente && (
                          <span>
                            <strong>Endereço Fiscal:</strong>{' '}
                            {formatarEnderecoResumo(enderecoFiscalCliente)}
                          </span>
                        )}
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <div className={styles.subSectionHeader}>
                      <span className={styles.subSectionTitle}>Tipo de Faturamento / Nota Fiscal</span>
                      <div className={styles.modeSwitch}>
                        <button
                          type="button"
                          className={`${styles.modeButton} ${
                            tipoFaturamento === 'PF' ? styles.modeButtonActive : ''
                          }`}
                          onClick={() => setTipoFaturamento('PF')}
                        >
                          Pessoa Física (PF)
                        </button>
                        <button
                          type="button"
                          className={`${styles.modeButton} ${
                            tipoFaturamento === 'PJ' ? styles.modeButtonActive : ''
                          }`}
                          onClick={() => setTipoFaturamento('PJ')}
                        >
                          Pessoa Jurídica (PJ)
                        </button>
                      </div>
                    </div>

                    <div className={styles.grid3}>
                      <div className={styles.field}>
                        <label className={styles.label}>
                          {tipoFaturamento === 'PJ' ? 'Nome do Responsável *' : 'Nome *'}
                        </label>
                        <input
                          type="text"
                          className={styles.input}
                          placeholder="Ex: Mariana"
                          value={novoNome}
                          onChange={(e) => setNovoNome(e.target.value)}
                        />
                      </div>
                      <div className={styles.field}>
                        <label className={styles.label}>
                          {tipoFaturamento === 'PJ' ? 'Sobrenome do Responsável *' : 'Sobrenome *'}
                        </label>
                        <input
                          type="text"
                          className={styles.input}
                          placeholder="Ex: Souza"
                          value={novoSobrenome}
                          onChange={(e) => setNovoSobrenome(e.target.value)}
                        />
                      </div>
                      <div className={styles.field}>
                        <label className={styles.label}>
                          {tipoFaturamento === 'PJ' ? 'CPF do Responsável *' : 'CPF *'}
                        </label>
                        <input
                          type="text"
                          className={styles.input}
                          placeholder="000.000.000-00"
                          value={novoCpf}
                          onChange={(e) => setNovoCpf(formatarCpf(e.target.value))}
                        />
                      </div>
                    </div>

                    <div className={styles.grid2}>
                      <div className={styles.field}>
                        <label className={styles.label}>E-mail (envio de NF-e e acesso) *</label>
                        <input
                          type="email"
                          className={styles.input}
                          placeholder="cliente@exemplo.com"
                          value={novoEmail}
                          onChange={(e) => setNovoEmail(e.target.value)}
                        />
                      </div>
                      <div className={styles.field}>
                        <label className={styles.label}>WhatsApp / Telefone com DDD *</label>
                        <input
                          type="text"
                          className={styles.input}
                          placeholder="(48) 99999-9999"
                          value={novoTelefone}
                          onChange={(e) => setNovoTelefone(formatarTelefone(e.target.value))}
                        />
                      </div>
                    </div>

                    <div className={styles.grid2}>
                      <div className={styles.field}>
                        <label className={styles.label}>Senha de acesso (mín. 8 caracteres) *</label>
                        <input
                          type="password"
                          className={styles.input}
                          placeholder="Mínimo 8 caracteres"
                          value={novaSenha}
                          onChange={(e) => setNovaSenha(e.target.value)}
                        />
                      </div>
                      <div className={styles.field}>
                        <label className={styles.label}>Confirmar senha *</label>
                        <input
                          type="password"
                          className={styles.input}
                          placeholder="Repita a senha"
                          value={confirmarNovaSenha}
                          onChange={(e) => setConfirmarNovaSenha(e.target.value)}
                        />
                      </div>
                    </div>

                    {tipoFaturamento === 'PJ' && (
                      <div className={styles.subSectionBox}>
                        <div className={styles.subSectionHeader}>
                          <h4 className={styles.subSectionTitle}>Dados da Empresa (NF-e PJ)</h4>
                          <span className={styles.helperHint}>
                            Será emitido em nome da Razão Social / CNPJ abaixo
                          </span>
                        </div>

                        <div className={styles.grid3}>
                          <div className={styles.field}>
                            <label className={styles.label}>CNPJ *</label>
                            <input
                              type="text"
                              className={styles.input}
                              placeholder="00.000.000/0000-00"
                              value={novoCnpj}
                              onChange={(e) => setNovoCnpj(formatarCnpjAlfanumerico(e.target.value))}
                            />
                          </div>
                          <div className={styles.field}>
                            <label className={styles.label}>Razão Social *</label>
                            <input
                              type="text"
                              className={styles.input}
                              placeholder="Razão Social Ltda"
                              value={novaRazaoSocial}
                              onChange={(e) => setNovaRazaoSocial(e.target.value)}
                            />
                          </div>
                          <div className={styles.field}>
                            <label className={styles.label}>Nome Fantasia</label>
                            <input
                              type="text"
                              className={styles.input}
                              placeholder="Opcional"
                              value={novoNomeFantasia}
                              onChange={(e) => setNovoNomeFantasia(e.target.value)}
                            />
                          </div>
                        </div>

                        <div className={styles.grid2}>
                          <div className={styles.field}>
                            <label className={styles.label}>Indicador de Inscrição Estadual *</label>
                            <select
                              className={styles.select}
                              value={novoIndicadorIE}
                              onChange={(e) => {
                                const val = e.target.value as IndicadorIEBalcao;
                                setNovoIndicadorIE(val);
                                if (val !== 'CONTRIBUINTE') {
                                  setNovaInscricaoEstadual('');
                                }
                              }}
                            >
                              <option value="NAO_CONTRIBUINTE">9 — Não Contribuinte</option>
                              <option value="ISENTO">2 — Contribuinte Isento de IE</option>
                              <option value="CONTRIBUINTE">1 — Contribuinte ICMS</option>
                            </select>
                          </div>
                          <div className={styles.field}>
                            <label className={styles.label}>
                              Inscrição Estadual {novoIndicadorIE === 'CONTRIBUINTE' ? '*' : '(se aplicável)'}
                            </label>
                            <input
                              type="text"
                              className={styles.input}
                              placeholder={
                                novoIndicadorIE === 'CONTRIBUINTE'
                                  ? 'Número da IE'
                                  : 'Habilitado apenas para Contribuinte ICMS'
                              }
                              disabled={novoIndicadorIE !== 'CONTRIBUINTE'}
                              value={novaInscricaoEstadual}
                              onChange={(e) => setNovaInscricaoEstadual(e.target.value)}
                            />
                          </div>
                        </div>
                      </div>
                    )}

                    <div className={styles.subSectionBox}>
                      <div className={styles.subSectionHeader}>
                        <h4 className={styles.subSectionTitle}>Endereço do Cadastro *</h4>
                        <select
                          className={styles.select}
                          value={cadTipoEndereco}
                          onChange={(e) =>
                            setCadTipoEndereco(normalizarTipoEndereco(e.target.value))
                          }
                        >
                          <option value="AMBOS">AMBOS (Fiscal + Entrega)</option>
                          <option value="FISCAL">FISCAL</option>
                          <option value="ENTREGA">ENTREGA</option>
                        </select>
                      </div>

                      <div className={styles.gridAddressTop}>
                        <div className={styles.field}>
                          <label className={styles.label}>CEP *</label>
                          <input
                            type="text"
                            className={styles.input}
                            placeholder="00000-000"
                            maxLength={9}
                            value={cadCep}
                            onChange={(e) => handleCepCadastroChange(e.target.value)}
                          />
                        </div>
                        <div className={styles.field}>
                          <label className={styles.label}>Rua / Logradouro *</label>
                          <input
                            type="text"
                            className={styles.input}
                            placeholder="Ex: Rua das Flores"
                            value={cadRua}
                            onChange={(e) => setCadRua(e.target.value)}
                          />
                        </div>
                        <div className={styles.field}>
                          <label className={styles.label}>Número *</label>
                          <input
                            type="text"
                            className={styles.input}
                            placeholder="123"
                            value={cadNumero}
                            onChange={(e) => setCadNumero(e.target.value)}
                          />
                        </div>
                      </div>

                      <div className={styles.gridAddressBottom}>
                        <div className={styles.field}>
                          <label className={styles.label}>Bairro *</label>
                          <input
                            type="text"
                            className={styles.input}
                            placeholder="Centro"
                            value={cadBairro}
                            onChange={(e) => setCadBairro(e.target.value)}
                          />
                        </div>
                        <div className={styles.field}>
                          <label className={styles.label}>Cidade *</label>
                          <input
                            type="text"
                            className={styles.input}
                            placeholder="Palhoça"
                            value={cadCidade}
                            onChange={(e) => setCadCidade(e.target.value)}
                          />
                        </div>
                        <div className={styles.field}>
                          <label className={styles.label}>UF *</label>
                          <input
                            type="text"
                            maxLength={2}
                            className={styles.input}
                            placeholder="SC"
                            value={cadEstado}
                            onChange={(e) => setCadEstado(e.target.value.toUpperCase())}
                          />
                        </div>
                        <div className={styles.field}>
                          <label className={styles.label}>Cód. IBGE</label>
                          <input
                            type="text"
                            maxLength={7}
                            className={styles.input}
                            placeholder="4211900"
                            value={cadCodigoIbge}
                            onChange={(e) => setCadCodigoIbge(apenasDigitos(e.target.value))}
                          />
                        </div>
                      </div>

                      <div className={styles.field}>
                        <label className={styles.label}>Complemento (opcional)</label>
                        <input
                          type="text"
                          className={styles.input}
                          placeholder="Apto, bloco, sala, ponto de referência..."
                          value={cadComplemento}
                          onChange={(e) => setCadComplemento(e.target.value)}
                        />
                      </div>

                      <div className={styles.saveClientBar}>
                        <span className={styles.helperHint}>
                          {buscandoCepCadastro
                            ? 'Consultando CEP...'
                            : 'A pessoa ainda não fechou o pedido? Você já pode salvar os dados no banco agora.'}
                        </span>
                        <button
                          type="button"
                          className={styles.secondaryButton}
                          disabled={salvandoCliente}
                          onClick={handleSalvarClienteNoBanco}
                        >
                          {salvandoCliente ? 'Salvando no banco...' : 'Salvar cliente no banco'}
                        </button>
                      </div>

                      {erroCadastroRapido && (
                        <div className={styles.errorBox}>{erroCadastroRapido}</div>
                      )}
                      {sucessoCadastroRapido && (
                        <div className={styles.feedbackSuccess}>{sucessoCadastroRapido}</div>
                      )}
                    </div>
                  </>
                )}
              </div>

              {/* 2. Produtos e Variações */}
              <div className={styles.section}>
                <h3 className={styles.sectionTitle}>2. Produtos e Variações (Cor + Tamanho)</h3>

                <div className={styles.quickIdBox}>
                  <div className={styles.quickIdRow}>
                    <div className={styles.field}>
                      <label className={styles.label}>Inserir rápido por ID do produto</label>
                      <input
                        type="text"
                        className={styles.input}
                        placeholder="Cole ou digite o ID do produto e pressione Enter ou Adicionar..."
                        value={idProdutoRapido}
                        onChange={(e) => setIdProdutoRapido(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAdicionarPorId();
                          }
                        }}
                      />
                    </div>
                    <button
                      type="button"
                      className={styles.secondaryButton}
                      onClick={handleAdicionarPorId}
                    >
                      Buscar e Adicionar ID
                    </button>
                  </div>
                  {feedbackIdRapido && (
                    <span className={styles.feedbackSuccess}>{feedbackIdRapido}</span>
                  )}
                </div>

                <div className={styles.addItemRow}>
                  <div className={styles.field}>
                    <label className={styles.label}>Produto</label>
                    <select
                      className={styles.select}
                      value={produtoSelecionadoId}
                      onChange={(e) => setProdutoSelecionadoId(e.target.value)}
                    >
                      {produtos.map((p) => (
                        <option key={String(p.id)} value={String(p.id)}>
                          {p.nome} — {formatarMoeda(getPrecoEfetivoProduto(p))} (ID: {String(p.id).slice(0, 8)})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className={styles.field}>
                    <label className={styles.label}>Variação em estoque</label>
                    <select
                      className={styles.select}
                      value={variacaoSelecionadaId}
                      onChange={(e) => setVariacaoSelecionadaId(e.target.value)}
                      disabled={variacoesDisponiveis.length === 0}
                    >
                      {variacoesDisponiveis.length === 0 ? (
                        <option value="">Sem estoque disponível</option>
                      ) : (
                        variacoesDisponiveis.map((v) => {
                          const cor = v.cor?.nome || 'Padrão';
                          const tam = v.tamanho?.nome || 'Único';
                          return (
                            <option key={String(v.id)} value={String(v.id)}>
                              {cor} / {tam} ({v.estoque} un.)
                            </option>
                          );
                        })
                      )}
                    </select>
                  </div>

                  <div className={styles.field}>
                    <label className={styles.label}>Qtd.</label>
                    <input
                      type="number"
                      min={1}
                      className={styles.input}
                      value={quantidadeAdd}
                      onChange={(e) => setQuantidadeAdd(Math.max(1, Number(e.target.value || 1)))}
                    />
                  </div>

                  <button
                    type="button"
                    className={styles.addButton}
                    onClick={handleAdicionarItem}
                    disabled={variacoesDisponiveis.length === 0}
                  >
                    + Adicionar
                  </button>
                </div>

                {itensCarrinho.length > 0 && (
                  <div className={styles.itemsTableWrapper}>
                    <table className={styles.itemsTable}>
                      <thead>
                        <tr>
                          <th>Produto</th>
                          <th>Cor / Tam</th>
                          <th>Qtd</th>
                          <th>Unitário</th>
                          <th>Subtotal</th>
                          <th>Ação</th>
                        </tr>
                      </thead>
                      <tbody>
                        {itensCarrinho.map((item) => (
                          <tr key={item.chaveUnica}>
                            <td>{item.nomeProduto}</td>
                            <td>
                              {item.corNome} / {item.tamanho}
                            </td>
                            <td>{item.quantidade}</td>
                            <td>{formatarMoeda(item.precoUnitario)}</td>
                            <td>{formatarMoeda(item.quantidade * item.precoUnitario)}</td>
                            <td>
                              <button
                                type="button"
                                className={styles.removeButton}
                                onClick={() => handleRemoverItem(item.chaveUnica)}
                              >
                                Remover
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* 3. Entrega, Desconto e Pagamento */}
              <div className={styles.section}>
                <h3 className={styles.sectionTitle}>3. Entrega, Desconto e Pagamento</h3>

                <label className={styles.checkboxLabel}>
                  <input
                    type="checkbox"
                    checked={retiradaNoBalcao}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setRetiradaNoBalcao(checked);
                      if (checked) {
                        setValorFrete('0');
                        setServicoFrete('Retirar na Loja');
                        setOpcoesFrete([]);
                        setErroFrete(null);
                      }
                    }}
                  />
                  Retirar na loja (sem frete)
                </label>

                <label className={styles.checkboxLabel}>
                  <input
                    type="checkbox"
                    checked={cadastrarEnderecoEntregaDiferente}
                    onChange={(e) => setCadastrarEnderecoEntregaDiferente(e.target.checked)}
                  />
                  Cadastrar/informar endereço diferente para entrega (salva como ENTREGA)
                </label>

                {!retiradaNoBalcao && (
                  <>
                    <div className={styles.freteQuoteBar}>
                      <div className={styles.freteQuoteInfo}>
                        <span className={styles.subSectionTitle}>Cotação de Frete (igual ao Checkout)</span>
                        <span className={styles.helperHint}>
                          {cepEfetivoEntrega.length === 8
                            ? `CEP de destino: ${formatarCep(cepEfetivoEntrega)}`
                            : 'Preencha um CEP com 8 dígitos para cotar'}
                        </span>
                      </div>
                      <button
                        type="button"
                        className={styles.secondaryButton}
                        disabled={
                          cotandoFrete ||
                          itensCarrinho.length === 0 ||
                          cepEfetivoEntrega.length !== 8
                        }
                        onClick={handleCotarFreteCheckout}
                      >
                        {cotandoFrete ? 'Cotando frete...' : 'Calcular Frete'}
                      </button>
                    </div>

                    {erroFrete && <div className={styles.errorBox}>{erroFrete}</div>}

                    {opcoesFrete.length > 0 && (
                      <div className={styles.freteOptionsList}>
                        {opcoesFrete.map((op) => {
                          const selecionada = opcaoFreteSelecionadaId === op.id;
                          return (
                            <button
                              key={op.id}
                              type="button"
                              className={`${styles.freteOptionCard} ${
                                selecionada ? styles.freteOptionCardActive : ''
                              }`}
                              onClick={() => handleSelecionarOpcaoFrete(op)}
                            >
                              <div className={styles.freteOptionMain}>
                                <strong>{op.nome}</strong>
                                {op.prazo && <span className={styles.helperHint}>{op.prazo}</span>}
                              </div>
                              <strong>{formatarMoeda(op.preco)}</strong>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    <div className={styles.grid2}>
                      <div className={styles.field}>
                        <label className={styles.label}>Serviço de entrega</label>
                        <input
                          type="text"
                          className={styles.input}
                          value={servicoFrete}
                          onChange={(e) => setServicoFrete(e.target.value)}
                          placeholder="Ex: Motoboy / Jadlog / Loggi"
                        />
                      </div>
                      <div className={styles.field}>
                        <label className={styles.label}>Valor do frete cobrado (R$)</label>
                        <input
                          type="text"
                          className={styles.input}
                          value={valorFrete}
                          onChange={(e) => setValorFrete(e.target.value)}
                          placeholder="0.00"
                        />
                      </div>
                    </div>
                  </>
                )}

                {cadastrarEnderecoEntregaDiferente && (
                  <div className={styles.subSectionBox}>
                    <div className={styles.subSectionHeader}>
                      <h4 className={styles.subSectionTitle}>Endereço de Entrega (ENTREGA)</h4>
                      <div className={styles.linkActionRow}>
                        <span className={styles.helperHint}>
                          {buscandoUltimoEntrega
                            ? 'Buscando último endereço ENTREGA...'
                            : buscandoCepEntrega
                            ? 'Consultando CEP...'
                            : 'Preenchido com o último endereço ENTREGA'}
                        </span>
                        <button
                          type="button"
                          className={styles.secondaryButton}
                          onClick={limparCamposEntrega}
                        >
                          Limpar endereço
                        </button>
                      </div>
                    </div>

                    <div className={styles.gridAddressTop}>
                      <div className={styles.field}>
                        <label className={styles.label}>CEP *</label>
                        <input
                          type="text"
                          className={styles.input}
                          maxLength={9}
                          value={cepEntrega}
                          onChange={(e) => handleCepEntregaChange(e.target.value)}
                          placeholder="00000-000"
                        />
                      </div>
                      <div className={styles.field}>
                        <label className={styles.label}>Rua / Logradouro *</label>
                        <input
                          type="text"
                          className={styles.input}
                          value={ruaEntrega}
                          onChange={(e) => setRuaEntrega(e.target.value)}
                        />
                      </div>
                      <div className={styles.field}>
                        <label className={styles.label}>Número *</label>
                        <input
                          type="text"
                          className={styles.input}
                          value={numeroEntrega}
                          onChange={(e) => setNumeroEntrega(e.target.value)}
                        />
                      </div>
                    </div>

                    <div className={styles.gridAddressBottom}>
                      <div className={styles.field}>
                        <label className={styles.label}>Bairro *</label>
                        <input
                          type="text"
                          className={styles.input}
                          value={bairroEntrega}
                          onChange={(e) => setBairroEntrega(e.target.value)}
                        />
                      </div>
                      <div className={styles.field}>
                        <label className={styles.label}>Cidade *</label>
                        <input
                          type="text"
                          className={styles.input}
                          value={cidadeEntrega}
                          onChange={(e) => setCidadeEntrega(e.target.value)}
                        />
                      </div>
                      <div className={styles.field}>
                        <label className={styles.label}>UF *</label>
                        <input
                          type="text"
                          maxLength={2}
                          className={styles.input}
                          value={ufEntrega}
                          onChange={(e) => setUfEntrega(e.target.value.toUpperCase())}
                        />
                      </div>
                      <div className={styles.field}>
                        <label className={styles.label}>Cód. IBGE</label>
                        <input
                          type="text"
                          maxLength={7}
                          className={styles.input}
                          value={ibgeEntrega}
                          onChange={(e) => setIbgeEntrega(apenasDigitos(e.target.value))}
                        />
                      </div>
                    </div>

                    <div className={styles.field}>
                      <label className={styles.label}>Complemento (opcional)</label>
                      <input
                        type="text"
                        className={styles.input}
                        value={complementoEntrega}
                        onChange={(e) => setComplementoEntrega(e.target.value)}
                      />
                    </div>
                  </div>
                )}

                <div className={styles.subSectionBox}>
                  <div className={styles.subSectionHeader}>
                    <h4 className={styles.subSectionTitle}>Desconto (Cupom ou Desconto da Loja)</h4>
                    <div className={styles.modeSwitch}>
                      <button
                        type="button"
                        className={`${styles.modeButton} ${
                          tipoDesconto === 'NENHUM' ? styles.modeButtonActive : ''
                        }`}
                        onClick={() => {
                          setTipoDesconto('NENHUM');
                          setErroDesconto(null);
                        }}
                      >
                        Sem desconto
                      </button>
                      <button
                        type="button"
                        className={`${styles.modeButton} ${
                          tipoDesconto === 'CUPOM' ? styles.modeButtonActive : ''
                        }`}
                        onClick={() => {
                          setTipoDesconto('CUPOM');
                          setErroDesconto(null);
                        }}
                      >
                        Cupom
                      </button>
                      <button
                        type="button"
                        className={`${styles.modeButton} ${
                          tipoDesconto === 'VALOR' ? styles.modeButtonActive : ''
                        }`}
                        onClick={() => {
                          setTipoDesconto('VALOR');
                          setCupomAplicado(null);
                          setErroDesconto(null);
                        }}
                      >
                        Desconto R$
                      </button>
                      <button
                        type="button"
                        className={`${styles.modeButton} ${
                          tipoDesconto === 'PERCENTUAL' ? styles.modeButtonActive : ''
                        }`}
                        onClick={() => {
                          setTipoDesconto('PERCENTUAL');
                          setCupomAplicado(null);
                          setErroDesconto(null);
                        }}
                      >
                        Desconto %
                      </button>
                    </div>
                  </div>

                  {tipoDesconto === 'CUPOM' && (
                    <div className={styles.discountRow}>
                      <div className={styles.field}>
                        <label className={styles.label}>Código do cupom</label>
                        <input
                          type="text"
                          className={styles.input}
                          placeholder="Ex: BEMVINDO10"
                          value={codigoCupom}
                          onChange={(e) => {
                            setCodigoCupom(e.target.value.toUpperCase());
                            if (cupomAplicado) setCupomAplicado(null);
                          }}
                        />
                      </div>
                      <button
                        type="button"
                        className={styles.secondaryButton}
                        disabled={aplicandoCupom}
                        onClick={handleAplicarCupomLoja}
                      >
                        {aplicandoCupom ? 'Validando...' : 'Aplicar cupom'}
                      </button>
                      {cupomAplicado && (
                        <button
                          type="button"
                          className={styles.removeButton}
                          onClick={() => {
                            setCupomAplicado(null);
                            setCodigoCupom('');
                          }}
                        >
                          Remover
                        </button>
                      )}
                    </div>
                  )}

                  {(tipoDesconto === 'VALOR' || tipoDesconto === 'PERCENTUAL') && (
                    <div className={styles.grid2}>
                      <div className={styles.field}>
                        <label className={styles.label}>
                          {tipoDesconto === 'PERCENTUAL'
                            ? 'Percentual de desconto da loja (%)'
                            : 'Valor do desconto da loja (R$)'}
                        </label>
                        <input
                          type="text"
                          className={styles.input}
                          placeholder={tipoDesconto === 'PERCENTUAL' ? 'Ex: 10' : 'Ex: 15.00'}
                          value={valorDescontoManual}
                          onChange={(e) => setValorDescontoManual(e.target.value)}
                        />
                      </div>
                      <div className={styles.field}>
                        <label className={styles.label}>Desconto calculado</label>
                        <span
                          className={styles.helperHint}
                          style={{ paddingTop: '8px', fontWeight: 700, color: '#22543d' }}
                        >
                          -{formatarMoeda(descontoNumerico)} sobre {formatarMoeda(subtotal)}
                        </span>
                      </div>
                    </div>
                  )}

                  {cupomAplicado && tipoDesconto === 'CUPOM' && (
                    <span className={styles.feedbackSuccess}>
                      Cupom {cupomAplicado.codigo} aplicado: -{formatarMoeda(descontoNumerico)}
                      {cupomAplicado.descricao ? ` (${cupomAplicado.descricao})` : ''}
                    </span>
                  )}

                  {erroDesconto && <div className={styles.errorBox}>{erroDesconto}</div>}
                </div>

                <div className={styles.grid2}>
                  <div className={styles.field}>
                    <label className={styles.label}>Forma de pagamento</label>
                    <select
                      className={styles.select}
                      value={formaPagamento}
                      onChange={(e) => setFormaPagamento(e.target.value as FormaPagamentoBalcao)}
                    >
                      <option value="PAGO_BALCAO">Confirmado no balcão (já pago)</option>
                      <option value="PIX_MP">Gerar PIX na hora (Mercado Pago)</option>
                      <option value="LINK_MP">Gerar Link de Pagamento (Mercado Pago)</option>
                    </select>
                  </div>
                  <div className={styles.field}>
                    <label className={styles.label}>Observação interna / WhatsApp</label>
                    <input
                      type="text"
                      className={styles.input}
                      placeholder="Ex: Cliente pediu para embalar para presente"
                      value={observacao}
                      onChange={(e) => setObservacao(e.target.value)}
                    />
                  </div>
                </div>

                <div className={styles.summaryBox}>
                  <div className={styles.summaryRow}>
                    <span>Subtotal dos itens:</span>
                    <span>{formatarMoeda(subtotal)}</span>
                  </div>
                  <div className={styles.summaryRow}>
                    <span>
                      Frete ({retiradaNoBalcao ? 'Retirar na Loja' : servicoFrete || 'Entrega'}):
                    </span>
                    <span>{formatarMoeda(freteNumerico)}</span>
                  </div>
                  {descontoNumerico > 0 && (
                    <div className={styles.summaryRow} style={{ color: '#22543d', fontWeight: 600 }}>
                      <span>
                        Desconto{' '}
                        {tipoDesconto === 'CUPOM' && cupomAplicado
                          ? `(Cupom ${cupomAplicado.codigo})`
                          : tipoDesconto === 'PERCENTUAL'
                          ? '(Loja %)'
                          : '(Loja R$)'}
                        :
                      </span>
                      <span>-{formatarMoeda(descontoNumerico)}</span>
                    </div>
                  )}
                  <div className={styles.summaryTotal}>
                    <span>Total do pedido:</span>
                    <span>{formatarMoeda(totalGeral)}</span>
                  </div>
                </div>
              </div>
            </>
          )}
        </form>

        <div className={styles.footer}>
          <button type="button" className={styles.cancelButton} onClick={onClose}>
            {resultadoVenda ? 'Concluir e Fechar' : 'Cancelar'}
          </button>
          {!resultadoVenda && (
            <button
              type="button"
              className={styles.submitButton}
              disabled={enviando || itensCarrinho.length === 0}
              onClick={handleConfirmarVenda}
            >
              {enviando ? 'Registrando...' : 'Registrar Venda'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};