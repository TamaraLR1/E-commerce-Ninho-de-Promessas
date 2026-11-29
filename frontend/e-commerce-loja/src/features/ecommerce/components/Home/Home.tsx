import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import { io } from 'socket.io-client';
import styles from './Home.module.css';
import { CheckoutModal } from '../CheckoutModal/CheckoutModal';
import { CartDrawer } from '../../components/CartContext/CartDrawer';
import { useCart } from '../../components/CartContext/CartContext';
import { AuthModal } from '../../../ecommerce/components/AuthModal/AuthModal';
import { OrdersModal } from '../../components/OrdersModal/OrdersModal';

axios.defaults.withCredentials = true;

const isDev = import.meta.env.VITE_APP_ENV === 'development';

const RAW_API_URL: string =
  (isDev ? import.meta.env.VITE_API_URL_DEV : import.meta.env.VITE_API_URL) ||
  import.meta.env.VITE_API_URL ||
  'https://api.ninhodepromessas.com.br';

const ASSETS_BASE_URL: string = RAW_API_URL.replace(/\/+$/, '').replace(/\/api$/, '');
const API_URL: string = `${ASSETS_BASE_URL}/api`;

const SOCKET_URL: string = (
  (isDev ? import.meta.env.VITE_SOCKET_URL_DEV : import.meta.env.VITE_SOCKET_URL) ||
  import.meta.env.VITE_SOCKET_URL ||
  ASSETS_BASE_URL
)
  .replace(/\/+$/, '')
  .replace(/\/api$/, '');

const getImageUrl = (url?: string) => {
  if (!url) return '';
  if (url.startsWith('blob:') || url.startsWith('data:')) return url;

  let finalUrl = url;

  if (
    finalUrl.includes('localhost:3333') ||
    finalUrl.includes('127.0.0.1:3333') ||
    finalUrl.includes('ninhoback.tamaralr.com.br') ||
    finalUrl.includes('tamaralr.com.br')
  ) {
    try {
      const parsed = new URL(finalUrl);
      finalUrl = `${ASSETS_BASE_URL}${parsed.pathname}${parsed.search}`;
    } catch {
      const relativePath = finalUrl.replace(
        /^https?:\/\/(localhost:3333|127\.0\.0\.1:3333|ninhoback\.tamaralr\.com\.br|tamaralr\.com\.br)/,
        ''
      );
      finalUrl = `${ASSETS_BASE_URL}${relativePath.startsWith('/') ? '' : '/'}${relativePath}`;
    }
  } else if (!finalUrl.startsWith('http://') && !finalUrl.startsWith('https://')) {
    finalUrl = `${ASSETS_BASE_URL}${finalUrl.startsWith('/') ? '' : '/'}${finalUrl}`;
  }

  if (typeof window !== 'undefined' && window.location.protocol === 'https:') {
    return finalUrl.replace(/^http:\/\//, 'https://');
  }

  return finalUrl;
};

const normalizeProductImages = (product: Product): Product => {
  if (!product?.imagens || !Array.isArray(product.imagens)) return product;
  return {
    ...product,
    imagens: product.imagens.map((img) => ({
      ...img,
      url: getImageUrl(img.url),
    })),
  };
};

const sortSizes = (sizes: string[]) => {
  const customOrder: { [key: string]: number } = {
    'RN': 1, 'P': 2, 'M': 3, 'G': 4, 'GG': 5, 'XGG': 6,
    'PP': 1, 'U': 99, 'ÚNICO': 99
  };

  return [...sizes].sort((a, b) => {
    const cleanA = a.toUpperCase().trim();
    const cleanB = b.toUpperCase().trim();

    if (customOrder[cleanA] !== undefined && customOrder[cleanB] !== undefined) {
      return customOrder[cleanA] - customOrder[cleanB];
    }
    if (customOrder[cleanA] !== undefined) return -1;
    if (customOrder[cleanB] !== undefined) return 1;

    const numA = parseFloat(cleanA);
    const numB = parseFloat(cleanB);
    if (!isNaN(numA) && !isNaN(numB)) {
      return numA - numB;
    }

    return cleanA.localeCompare(cleanB);
  });
};

interface Category {
  id: string;
  nome: string;
  slug: string;
}

interface Product {
  id: string;
  nome: string;
  preco: string;
  precoPromocional?: string;
  temOferta?: boolean;
  percentualDesconto?: number;
  descricao: string;
  isVisible: boolean;
  ativo: boolean;
  ativoGeral?: boolean;
  genero?: string;
  isNovidade?: boolean;
  isMaisVendido?: boolean;
  vendas?: number;
  totalVendas?: number;
  categoria: Category;
  imagens: {
    id: string;
    url: string;
    ordem?: number;
    corId?: string;
    cor?: {
      id: string;
      nome: string;
    };
  }[];
  estoques: {
    id: string;
    estoque: number;
    tamanho: {
      id: string;
      nome: string;
      slug: string;
      ordem?: number;
    };
    cor?: {
      id: string;
      nome: string;
      hex: string;
      ativo?: boolean;
    };
  }[];
}

interface User {
  id: number;
  nome: string;
  email: string;
}

export const Home: React.FC = () => {
  const navigate = useNavigate();
  const { quantidadeTotal, subtotalSelecionados, adicionarAoCarrinho } = useCart();
  const [user, setUser] = useState<User | null>(null);
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isCategoryDrawerOpen, setIsCategoryDrawerOpen] = useState(false);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [isOrdersOpen, setIsOrdersOpen] = useState(false);

  const [isFilterDrawerOpen, setIsFilterDrawerOpen] = useState(false);
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);

  const [selectedCategory, setSelectedCategory] = useState<string>('Todos');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [sortBy, setSortBy] = useState<string>('mais-vendidos');
  const [filtroNovidade, setFiltroNovidade] = useState<string>('todos');

  const [precoMin, setPrecoMin] = useState<number>(0);
  const [precoMax, setPrecoMax] = useState<number>(500);
  const [filtroTamanho, setFiltroTamanho] = useState<string>('Todos');
  const [filtroGenero, setFiltroGenero] = useState<string>('Todos');
  const [filtroCor, setFiltroCor] = useState<string>('Todos');

  const [selectedSizes, setSelectedSizes] = useState<{ [productId: string]: string }>({});
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [cardImageIndexes, setCardImageIndexes] = useState<{ [productId: string]: number }>({});

  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);

  useEffect(() => {
    const checkUserSession = async () => {
      try {
        const response = await axios.get<any>(`${API_URL}/perfil`);
        if (response.data && response.data.user) {
          setUser(response.data.user);
        }
      } catch (error) {
        setUser(null);
      }
    };

    const fetchStoreData = async () => {
      try {
        const productsResponse = await axios.get(`${API_URL}/produtos`);
        if (productsResponse.data && Array.isArray(productsResponse.data)) {
          setProducts(productsResponse.data.map(normalizeProductImages));
        }

        const categoriesResponse = await axios.get(`${API_URL}/categorias`);
        if (categoriesResponse.data && Array.isArray(categoriesResponse.data)) {
          setCategories(categoriesResponse.data);
        }
      } catch (error) {
        console.error('Erro ao carregar dados da loja:', error);
      }
    };

    checkUserSession();
    fetchStoreData();

    const socket = io(SOCKET_URL, {
      withCredentials: true,
      transports: ['polling', 'websocket'],
      secure: typeof window !== 'undefined' && window.location.protocol === 'https:',
      rejectUnauthorized: false
    });

    const handleProductUpdate = (produtoAlterado: Product) => {
      const normalized = normalizeProductImages(produtoAlterado);
      setProducts(prevProducts => {
        const index = prevProducts.findIndex(p => String(p.id) === String(normalized.id));

        if (
          normalized.isVisible === false ||
          normalized.ativoGeral === false ||
          normalized.ativo === false
        ) {
          return prevProducts.filter(p => String(p.id) !== String(normalized.id));
        }

        if (index > -1) {
          const updated = [...prevProducts];
          updated[index] = normalized;
          return updated;
        } else {
          return [normalized, ...prevProducts];
        }
      });
    };

    const handleProductDelete = (payload: { id?: string | number } | string | number) => {
      const deletedId = typeof payload === 'object' && payload !== null ? payload.id : payload;
      if (!deletedId) return;

      setProducts(prevProducts =>
        prevProducts.filter(p => String(p.id) !== String(deletedId))
      );
    };

    socket.on('produtoAtualizado', handleProductUpdate);
    socket.on('produto-atualizado', handleProductUpdate);
    socket.on('produtoExcluido', handleProductDelete);
    socket.on('produto-excluido', handleProductDelete);

    return () => {
      socket.off('produtoAtualizado', handleProductUpdate);
      socket.off('produto-atualizado', handleProductUpdate);
      socket.off('produtoExcluido', handleProductDelete);
      socket.off('produto-excluido', handleProductDelete);
      socket.disconnect();
    };
  }, []);

  const handleLogout = async () => {
    try {
      await axios.post(`${API_URL}/logout`);
    } catch (err) {
      console.error('Erro ao fazer logout', err);
    } finally {
      setUser(null);
      setIsUserMenuOpen(false);
      navigate('/');
    }
  };

  const showToast = (message: string) => {
    setToastMessage(message);
    setTimeout(() => {
      setToastMessage(null);
    }, 3000);
  };

  const handleShare = async (product: Product, e: React.MouseEvent) => {
    e.stopPropagation();
    const productUrl = `${window.location.origin}/produto/${product.id}?utm_source=whatsapp&utm_medium=social&utm_campaign=compartilhamento_vitrine`;
    const precoEfetivo = product.temOferta && product.precoPromocional && Number(product.precoPromocional) > 0
      ? Number(product.precoPromocional)
      : (parseFloat(product.preco) || 0);

    const imagemCapa = product.imagens?.find((img: any) => img.ordem === 0);
    const imagemUrl = getImageUrl(imagemCapa?.url || product.imagens?.[0]?.url);

    const descricaoLimpa = (product.descricao || '')
      .replace(/<[^>]*>/g, '')
      .substring(0, 100);

    const textoCompartilhamento = `👶 *${product.nome}*\n\n` +
      (descricaoLimpa ? `${descricaoLimpa}...\n\n` : '') +
      `💰 *Preço:* R$ ${precoEfetivo.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}\n` +
      `🔗 ${productUrl}`;

    try {
      let fileToShare: File | undefined = undefined;

      if (imagemUrl && typeof navigator.canShare === 'function') {
        try {
          const response = await fetch(imagemUrl);
          const blob = await response.blob();
          const file = new File([blob], 'produto.jpg', { type: blob.type || 'image/jpeg' });

          if (navigator.canShare({ files: [file] })) {
            fileToShare = file;
          }
        } catch (imgErr) {
          console.log('Não foi possível carregar a imagem para anexo.');
        }
      }

      const shareData: ShareData = {
        title: product.nome,
        text: textoCompartilhamento,
        url: productUrl,
        ...(fileToShare ? { files: [fileToShare] } : {})
      };

      if (navigator.share) {
        await navigator.share(shareData);
      } else {
        await navigator.clipboard.writeText(textoCompartilhamento);
        showToast('Informações e link do produto copiados para a área de transferência!');
      }
    } catch (err: any) {
      if (err.name !== 'AbortError') {
        try {
          await navigator.clipboard.writeText(textoCompartilhamento);
          showToast('Link e dados copiados para a área de transferência!');
        } catch (clipErr) {
          showToast('Não foi possível compartilhar o produto.');
        }
      }
    }
  };

  const handleAddToCart = async (product: Product, size?: string, corId?: string) => {
    if (!size) {
      showToast('Por favor, selecione um tamanho!');
      return false;
    }

    if (!corId) {
      showToast('Por favor, selecione uma cor!');
      return false;
    }

    if (!user) {
      setIsAuthModalOpen(true);
      return false;
    }

    try {
      const estoqueItem = product.estoques?.find((e: any) =>
        e.tamanho?.nome === size && e.cor?.id === corId
      );

      const targetTamanhoId = estoqueItem?.tamanho?.id;
      const targetCorId = estoqueItem?.cor?.id || corId;
      const estoqueDisponivel = Number(estoqueItem?.estoque || 0);

      if (!targetTamanhoId || !targetCorId) {
        showToast('Combinação de cor e tamanho indisponível.');
        return false;
      }

      if (estoqueDisponivel <= 0) {
        showToast('Desculpe, este item está esgotado no momento.');
        return false;
      }

      await adicionarAoCarrinho({
        produtoId: product.id,
        tamanhoId: targetTamanhoId,
        corId: targetCorId,
        quantidade: 1,
      });

      showToast('Produto adicionado ao carrinho!');
      setIsCartOpen(true);
      return true;
    } catch (error: any) {
      console.error('Erro ao adicionar produto:', error);
      const mensagemErro = error.response?.data?.message || 'Erro ao adicionar item ao carrinho.';
      showToast(mensagemErro);
      return false;
    }
  };

  const dbSizesList = Array.from(new Set(products.flatMap(p => p.estoques?.map(e => e.tamanho?.nome).filter(Boolean) || []))) as string[];
  const sortedDbSizes = sortSizes(dbSizesList);

  const dbColorsMap = new Map();
  products.forEach(p => {
    p.estoques?.forEach((e: any) => {
      if (e.cor && e.cor.id) {
        dbColorsMap.set(e.cor.id, e.cor);
      }
    });
  });
  const dbColorsList = Array.from(dbColorsMap.values());

  const filteredProducts = products.filter(p => {
    if (p.isVisible !== true) return false;
    if (p.ativoGeral === false || p.ativo === false) return false;

    const matchesSearch = p.nome.toLowerCase().includes(searchTerm.toLowerCase()) ||
                          (p.descricao && p.descricao.toLowerCase().includes(searchTerm.toLowerCase()));
    if (!matchesSearch) return false;

    if (selectedCategory !== 'Todos') {
      const matchCat = p.categoria && p.categoria.nome.toLowerCase().trim() === selectedCategory.toLowerCase().trim();
      if (!matchCat) return false;
    }

    if (filtroNovidade === 'novidades' && !p.isNovidade) return false;
    if (filtroNovidade === 'regulares' && p.isNovidade) return false;

    const precoEfetivo = p.temOferta && p.precoPromocional && Number(p.precoPromocional) > 0
      ? Number(p.precoPromocional)
      : (parseFloat(p.preco) || 0);
    if (precoEfetivo < precoMin || precoEfetivo > precoMax) return false;

    if (filtroTamanho !== 'Todos') {
      const temTamanho = p.estoques?.some(e => e.tamanho?.nome?.toLowerCase() === filtroTamanho.toLowerCase());
      if (!temTamanho) return false;
    }

    if (filtroGenero !== 'Todos') {
      const generoProd = (p.genero || '').toLowerCase();
      const catProd = (p.categoria?.nome || '').toLowerCase();
      const descProd = (p.descricao || '').toLowerCase();
      const termo = filtroGenero.toLowerCase();

      const matchGenero = generoProd.includes(termo) || catProd.includes(termo) || descProd.includes(termo);
      if (!matchGenero) return false;
    }

    if (filtroCor !== 'Todos') {
      const temCor = p.estoques?.some(e => e.cor?.id === filtroCor || e.cor?.nome?.toLowerCase() === filtroCor.toLowerCase());
      if (!temCor) return false;
    }

    return true;
  });

  const sortedAndFilteredProducts = [...filteredProducts].sort((a, b) => {
    if (sortBy === 'mais-vendidos') {
      const vendasA = a.vendas ?? a.totalVendas ?? 0;
      const vendasB = b.vendas ?? b.totalVendas ?? 0;
      return vendasB - vendasA;
    }

    if (sortBy === 'novidades') {
      return b.id.localeCompare(a.id);
    }

    const precoA = a.temOferta && a.precoPromocional && Number(a.precoPromocional) > 0 ? Number(a.precoPromocional) : (parseFloat(a.preco) || 0);
    const precoB = b.temOferta && b.precoPromocional && Number(b.precoPromocional) > 0 ? Number(b.precoPromocional) : (parseFloat(b.preco) || 0);

    if (sortBy === 'preco-asc') return precoA - precoB;
    if (sortBy === 'preco-desc') return precoB - precoA;
    if (sortBy === 'nome-asc') return a.nome.localeCompare(b.nome);
    if (sortBy === 'nome-desc') return b.nome.localeCompare(a.nome);
    return 0;
  });

  const hasActiveFilters =
    filtroTamanho !== 'Todos' ||
    filtroGenero !== 'Todos' ||
    filtroCor !== 'Todos' ||
    filtroNovidade !== 'todos' ||
    precoMin > 0 ||
    precoMax < 500;

  return (
    <div className={styles.container}>
      <div className={styles.bannerContainer}>
        <div className={styles.bannerLeftActions}>
          <button
            type="button"
            className={`${styles.desktopCartButton} ${styles.desktopTopButton} ${styles.bannerActionBtn}`}
            onClick={() => setIsCategoryDrawerOpen(true)}
          >
            ☰ Menu
          </button>
        </div>

        <img src="/banner.png" alt="Ninho de Promessas" className={styles.bannerLogo} />

        <div className={styles.bannerRightActions}>
          <button
            type="button"
            className={`${styles.desktopCartButton} ${styles.desktopCartTopButton} ${styles.bannerCartBtn}`}
            onClick={() => {
              if (!user) {
                setIsAuthModalOpen(true);
              } else {
                setIsCartOpen(true);
              }
            }}
          >
            🛒 ({quantidadeTotal})
          </button>

          {user ? (
            <div className={styles.userMenuWrapper}>
              <button
                type="button"
                className={`${styles.desktopCartButton} ${styles.desktopTopButton} ${styles.bannerUserBtn}`}
                onClick={() => setIsUserMenuOpen(!isUserMenuOpen)}
              >
                {user.nome.split(' ')[0]} ▼
              </button>

              {isUserMenuOpen && (
                <div className={styles.userDropdownMenu}>
                  <button
                    type="button"
                    onClick={() => {
                      setIsUserMenuOpen(false);
                      setIsOrdersOpen(true);
                    }}
                    className={styles.userDropdownItemOrders}
                  >
                    📦 Meus Pedidos
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsUserMenuOpen(false);
                      navigate('/perfil');
                    }}
                    className={styles.userDropdownItemProfile}
                  >
                    ⚙️ Meu Perfil
                  </button>

                  <button
                    type="button"
                    onClick={handleLogout}
                    className={styles.userDropdownItemLogout}
                  >
                    🚪 Sair da conta
                  </button>
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              className={`${styles.desktopCartButton} ${styles.guestLoginBtn}`}
              onClick={() => navigate('/login')}
              title="Entrar na sua conta"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#171718" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
                <circle cx="12" cy="7" r="4"></circle>
              </svg>
            </button>
          )}
        </div>
      </div>

      <div className={styles.searchBarSection}>
        <div className={styles.searchBox}>
          <span className={styles.searchBoxIcon}>🔍</span>
          <input
            type="text"
            placeholder="O que você está procurando ?"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className={styles.searchBoxInput}
          />
        </div>

        {hasActiveFilters && (
          <div className={styles.activeFiltersBar}>
            <span>Filtros ativos aplicados.</span>
            <button
              type="button"
              onClick={() => {
                setPrecoMin(0);
                setPrecoMax(500);
                setFiltroTamanho('Todos');
                setFiltroGenero('Todos');
                setFiltroCor('Todos');
                setFiltroNovidade('todos');
              }}
              className={styles.clearFiltersBtn}
            >
              Limpar Todos os Filtros
            </button>
          </div>
        )}
      </div>

      {isFilterDrawerOpen && (
        <div className={styles.filterDrawerOverlay} onClick={() => setIsFilterDrawerOpen(false)}>
          <div className={styles.filterDrawerContent} onClick={(e) => e.stopPropagation()}>
            <div className={styles.filterDrawerHeader}>
              <h3>Filtros de Busca</h3>
              <button type="button" onClick={() => setIsFilterDrawerOpen(false)} className={styles.filterCloseBtn}>×</button>
            </div>

            <div className={styles.filterGroup}>
              <label className={styles.filterGroupLabel}>✨ Exibição de Novidades</label>
              <div className={styles.filterSizeGrid}>
                {[
                  { id: 'todos', label: 'Todos' },
                  { id: 'novidades', label: '⭐ Apenas Novidades' },
                  { id: 'regulares', label: '📦 Regulares' }
                ].map(item => (
                  <button
                    key={item.id}
                    type="button"
                    className={`${styles.filterChip} ${filtroNovidade === item.id ? styles.filterChipActive : ''}`}
                    onClick={() => setFiltroNovidade(item.id)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div className={styles.filterGroup}>
              <label className={styles.filterGroupLabel}>
                Faixa de Preço: <strong>R$ {precoMin.toFixed(2)}</strong> até <strong>R$ {precoMax.toFixed(2)}</strong>
              </label>

              <div className={styles.dualSliderContainer}>
                <div className={styles.dualSliderTrack}></div>
                <div
                  className={styles.dualSliderRange}
                  style={{
                    left: `${(precoMin / 500) * 100}%`,
                    right: `${100 - (precoMax / 500) * 100}%`
                  }}
                ></div>
                <input
                  type="range" min="0" max="500" step="10" value={precoMin}
                  onChange={(e) => { const val = Number(e.target.value); if (val <= precoMax - 10) setPrecoMin(val); }}
                  className={`${styles.dualSliderInput} ${precoMin > 400 ? styles.sliderHighZ : styles.sliderBaseZ}`}
                />
                <input
                  type="range" min="0" max="500" step="10" value={precoMax}
                  onChange={(e) => { const val = Number(e.target.value); if (val >= precoMin + 10) setPrecoMax(val); }}
                  className={`${styles.dualSliderInput} ${styles.sliderBaseZ}`}
                />
              </div>
            </div>

            <div className={styles.filterGroup}>
              <label className={styles.filterGroupLabel}>Tamanho</label>
              <div className={styles.filterSizeGrid}>
                <button
                  type="button"
                  className={`${styles.filterChip} ${filtroTamanho === 'Todos' ? styles.filterChipActive : ''}`}
                  onClick={() => setFiltroTamanho('Todos')}
                >
                  Todos
                </button>
                {sortedDbSizes.map(tamanho => (
                  <button
                    key={tamanho}
                    type="button"
                    className={`${styles.filterChip} ${filtroTamanho === tamanho ? styles.filterChipActive : ''}`}
                    onClick={() => setFiltroTamanho(tamanho)}
                  >
                    {tamanho}
                  </button>
                ))}
              </div>
            </div>

            <div className={styles.filterGroup}>
              <label className={styles.filterGroupLabel}>Gênero</label>
              <div className={styles.filterSizeGrid}>
                {['Todos', 'Masculino', 'Feminino', 'Unissex'].map(genero => (
                  <button
                    key={genero}
                    type="button"
                    className={`${styles.filterChip} ${filtroGenero === genero ? styles.filterChipActive : ''}`}
                    onClick={() => setFiltroGenero(genero)}
                  >
                    {genero}
                  </button>
                ))}
              </div>
            </div>

            <div className={styles.filterGroup}>
              <label className={styles.filterGroupLabel}>Cor</label>
              <div className={styles.filterColorList}>
                <button
                  type="button"
                  className={`${styles.filterChip} ${filtroCor === 'Todos' ? styles.filterChipActive : ''}`}
                  onClick={() => setFiltroCor('Todos')}
                >
                  Todas
                </button>
                {dbColorsList.map((cor: any) => {
                  const isSelected = filtroCor === cor.id;
                  return (
                    <button
                      key={cor.id}
                      type="button"
                      className={`${styles.filterColorItem} ${isSelected ? styles.filterChipActive : ''}`}
                      onClick={() => setFiltroCor(cor.id)}
                    >
                      <span className={styles.filterColorDot} style={{ backgroundColor: cor.hex || '#000' }}></span>
                      {cor.nome}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className={styles.filterActionsFooter}>
              <button
                type="button"
                className={styles.actionButton}
                onClick={() => setIsFilterDrawerOpen(false)}
              >
                Ver Produtos ({sortedAndFilteredProducts.length})
              </button>
            </div>
          </div>
        </div>
      )}

      <main className={styles.productsSection}>
        <div className={styles.toolbarRow}>
          <button
            type="button"
            className={styles.filterTriggerBtn}
            onClick={() => setIsFilterDrawerOpen(true)}
          >
            Filtros {filtroNovidade !== 'todos' ? '(1 Ativo)' : ''}
          </button>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            className={styles.sortSelect}
          >
            <option value="mais-vendidos">🔥 Mais Vendidos</option>
            <option value="novidades">✨ Mais Recentes</option>
            <option value="preco-asc">💲 Menor preço</option>
            <option value="preco-desc">💲 Maior preço</option>
            <option value="nome-asc">🔤 Nome A-Z</option>
            <option value="nome-desc">🔤 Nome Z-A</option>
          </select>
        </div>

        <h2>Produtos em Destaque</h2>
        <div className={styles.grid}>
          {sortedAndFilteredProducts.length === 0 ? (
            <p className={styles.emptyProductsMessage}>
              Nenhum produto encontrado com os filtros selecionados.
            </p>
          ) : (
            sortedAndFilteredProducts.map(product => {
              const coresCardMap = new Map();
              product.estoques?.forEach((item: any) => {
                if (item.cor) {
                  coresCardMap.set(item.cor.id, item.cor);
                }
              });
              const coresCardList = Array.from(coresCardMap.values()) as any[];
              const currentCardColor = selectedSizes[`color-${product.id}`];

              const imagensDaCorSelecionada = product.imagens?.filter((img: any) => {
                const imgCorId = img.corId || img.cor?.id;
                return !currentCardColor || imgCorId === currentCardColor;
              }) || [];

              const listaImagensOrdenadas = [...imagensDaCorSelecionada].sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0));
              const listaImagensCard = listaImagensOrdenadas.length > 0
                ? listaImagensOrdenadas
                : [...(product.imagens || [])].sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0));

              const cardImgIndex = cardImageIndexes[product.id] || 0;
              const imagemAtualCardUrl = listaImagensCard[cardImgIndex]?.url || listaImagensCard[0]?.url || '';
              const imageUrl = getImageUrl(imagemAtualCardUrl);

              const tamanhosDoCard = product.estoques?.filter((item: any) => {
                return !currentCardColor || item.cor?.id === currentCardColor;
              }) || [];

              const rawAvailableSizes = tamanhosDoCard.length > 0
                ? Array.from(new Set(tamanhosDoCard.map((e: any) => e.tamanho?.nome).filter(Boolean)))
                : (product.estoques && product.estoques.length > 0
                    ? Array.from(new Set(product.estoques.map((e: any) => e.tamanho?.nome).filter(Boolean)))
                    : ['U']);

              const availableSizes = sortSizes(rawAvailableSizes as string[]);

              const chosenSize = selectedSizes[product.id];
              const numericPrice = parseFloat(product.preco) || 0;
              const precoPromocional = product.precoPromocional ? parseFloat(product.precoPromocional) : 0;
              const emOferta = product.temOferta && precoPromocional > 0;

              return (
                <div key={product.id} className={styles.productCard}>

                  {(() => {
                    const estoqueTotal = product.estoques
                      ?.filter((item: any) => !currentCardColor || item.cor?.id === currentCardColor)
                      .reduce((acc: number, item: any) => acc + Number(item.estoque || 0), 0) ?? 0;

                    const isEsgotado = estoqueTotal <= 0;

                    return (
                      <div className={styles.badgesTopBar}>
                        {isEsgotado ? (
                          <span className={styles.badgeEsgotadoVitrine}>
                            Esgotado
                          </span>
                        ) : product.isNovidade ? (
                          <span className={styles.badgeNovidadeVitrine}>
                            ✨ Novidade
                          </span>
                        ) : <span />}

                        {emOferta && product.percentualDesconto && product.percentualDesconto > 0 && (
                          <span className={styles.badgeOfferBadge}>
                            {product.percentualDesconto}% OFF
                          </span>
                        )}
                      </div>
                    );
                  })()}

                  <div className={styles.imageContainer}>
                    <img
                      src={imageUrl}
                      alt={product.nome}
                      className={styles.productImage}
                      onClick={() => navigate(`/produto/${product.id}`)}
                    />

                    {listaImagensCard.length > 1 && (
                      <>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setCardImageIndexes(prev => ({
                              ...prev,
                              [product.id]: cardImgIndex === 0 ? listaImagensCard.length - 1 : cardImgIndex - 1
                            }));
                          }}
                          className={`${styles.carouselArrowBtn} ${styles.carouselArrowPrev}`}
                        >
                          ‹
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setCardImageIndexes(prev => ({
                              ...prev,
                              [product.id]: cardImgIndex === listaImagensCard.length - 1 ? 0 : cardImgIndex + 1
                            }));
                          }}
                          className={`${styles.carouselArrowBtn} ${styles.carouselArrowNext}`}
                        >
                          ›
                        </button>
                      </>
                    )}
                  </div>

                  <div className={styles.productInfo}>
                    <h3 onClick={() => navigate(`/produto/${product.id}`)}>{product.nome}</h3>

                    <div className={styles.rating}>
                      {Array.from({ length: 5 }).map((_, i) => <span key={i} className={styles.star}>★</span>)}
                      <span className={styles.ratingText}> (5.0)</span>
                    </div>

                    {emOferta ? (
                      <div className={styles.offerPriceBlock}>
                        <span className={styles.oldPriceCard}>
                          R$ {numericPrice.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                        </span>
                        <span className={`${styles.price} ${styles.offerPriceHighlight}`}>
                          R$ {precoPromocional.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                        </span>
                      </div>
                    ) : (
                      <p className={styles.price}>
                        R$ {numericPrice.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                      </p>
                    )}

                    {coresCardList.length > 0 && (
                      <div className={`${styles.sizeContainer} ${styles.cardColorsSpacing}`}>
                        <span className={styles.sizeLabel}>Selecione a cor:</span>
                        <div className={styles.cardColorsRow}>
                          {coresCardList.map((c: any) => {
                            const isSelected = currentCardColor === c.id;
                            return (
                              <button
                                key={c.id}
                                type="button"
                                title={c.nome}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedSizes(prev => ({
                                    ...prev,
                                    [`color-${product.id}`]: c.id
                                  }));
                                  setCardImageIndexes(prev => ({
                                    ...prev,
                                    [product.id]: 0
                                  }));
                                }}
                                className={`${styles.cardColorButton} ${isSelected ? styles.cardColorButtonSelected : styles.cardColorButtonUnselected}`}
                                style={{ backgroundColor: c.hex || '#000' }}
                              />
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <div className={styles.sizeContainer}>
                      <span className={styles.sizeLabel}>Selecione o tamanho:</span>
                      <div className={styles.sizeList}>
                        {availableSizes.map((size, index) => {
                          const isSelected = chosenSize === size;

                          const estoqueItem = product.estoques?.find((e: any) => {
                            const matchTamanho = e.tamanho?.nome === size;
                            const matchCor = !currentCardColor || e.cor?.id === currentCardColor;
                            return matchTamanho && matchCor;
                          });

                          const temEstoque = Number(estoqueItem?.estoque || 0) > 0;

                          return (
                            <button
                              key={index}
                              type="button"
                              disabled={!temEstoque}
                              title={!temEstoque ? 'Tamanho esgotado' : `Selecionar tamanho ${size}`}
                              className={`${styles.sizeBadge} ${isSelected ? styles.selectedSizeBadge : ''} ${!temEstoque ? styles.sizeBadgeDisabled : ''}`}
                              onClick={() => {
                                if (!temEstoque) return;
                                setSelectedSizes(prev => ({
                                  ...prev,
                                  [product.id]: size
                                }));
                              }}
                            >
                              {size}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className={styles.cardActionsRow}>
                      <button
                        className={`${styles.shareButton} ${styles.cardActionHalf}`}
                        type="button"
                        onClick={() => {
                          handleAddToCart(product, chosenSize, currentCardColor);
                        }}
                        title="Adicionar ao Carrinho"
                      >
                        🛒 Carrinho
                      </button>

                      <button
                        className={`${styles.shareButton} ${styles.cardActionHalf}`}
                        type="button"
                        onClick={(e) => handleShare(product, e)}
                        title="Compartilhar produto"
                      >
                        🔗 Compartilhar
                      </button>
                    </div>

                    <button
                      className={styles.buyButton}
                      type="button"
                      onClick={async () => {
                        const success = await handleAddToCart(product, chosenSize, currentCardColor);
                        if (success) {
                          setIsCheckoutOpen(true);
                        }
                      }}
                    >
                      Comprar
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </main>

      {/* DRAWER LATERAL DE NAVEGAÇÃO E MEUS PEDIDOS */}
      {isCategoryDrawerOpen && (
        <div
          onClick={() => setIsCategoryDrawerOpen(false)}
          className={styles.navDrawerOverlay}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={styles.navDrawerPanel}
          >
            <div className={styles.navDrawerHeader}>
              <h3 className={styles.navDrawerTitle}>Menu da Loja</h3>
              <button
                type="button"
                onClick={() => setIsCategoryDrawerOpen(false)}
                className={styles.navDrawerCloseBtn}
              >
                ✕
              </button>
            </div>

            <div className={styles.navDrawerBody}>
              <div className={styles.navOrdersWrapper}>
                <button
                  type="button"
                  onClick={() => {
                    setIsCategoryDrawerOpen(false);
                    if (!user) {
                      setIsAuthModalOpen(true);
                    } else {
                      setIsOrdersOpen(true);
                    }
                  }}
                  className={styles.navOrdersBtn}
                >
                  📦 Meus Pedidos
                </button>
              </div>

              <span className={styles.navSectionHeading}>
                Categorias
              </span>

              <button
                type="button"
                onClick={() => {
                  setSelectedCategory('Todos');
                  setIsCategoryDrawerOpen(false);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className={`${styles.navCategoryItem} ${selectedCategory === 'Todos' ? styles.navCategoryItemActive : ''}`}
              >
                Todos os Produtos
              </button>

              {categories.map((cat) => {
                const isSelected = selectedCategory === cat.nome;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => {
                      setSelectedCategory(cat.nome);
                      setIsCategoryDrawerOpen(false);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className={`${styles.navCategoryItem} ${isSelected ? styles.navCategoryItemActive : ''}`}
                  >
                    {cat.nome}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Pop-up de Autenticação */}
      <AuthModal
        isOpen={isAuthModalOpen}
        onClose={() => setIsAuthModalOpen(false)}
      />

      {/* Modal Acompanhamento de Pedidos */}
      <OrdersModal
        isOpen={isOrdersOpen}
        onClose={() => setIsOrdersOpen(false)}
        apiUrl={API_URL}
        userId={user?.id ? Number(user.id) : undefined}
      />

      {/* CartDrawer Responsivo com Cálculo de Frete */}
      <CartDrawer
        isOpen={isCartOpen}
        onClose={() => setIsCartOpen(false)}
        onOpenCheckout={() => setIsCheckoutOpen(true)}
        user={user}
      />

      {isCheckoutOpen && (
        <CheckoutModal
          onClose={() => setIsCheckoutOpen(false)}
          onPaymentSuccess={() => {
            setIsCheckoutOpen(false);
            setIsOrdersOpen(true);
          }}
          total={subtotalSelecionados}
        />
      )}

      {toastMessage && (
        <div className={styles.toastContainer}>
          <span>🛍️</span>
          <p>{toastMessage}</p>
        </div>
      )}

      {/* BOTÃO FLUTUANTE DO WHATSAPP */}
      <a
        href="https://wa.me/5548991794486?text=Ol%C3%A1%2C%20tudo%20bem%20%3F%20Peguei%20o%20contato%20da%20loja%20no%20site"
        target="_blank"
        rel="noopener noreferrer"
        className={styles.whatsappButton}
        title="Fale conosco no WhatsApp"
      >
        <svg width="32" height="32" viewBox="0 0 24 24" fill="currentColor">
          <path d="M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946.003-6.556 5.338-11.891 11.893-11.891 3.181.001 6.167 1.24 8.413 3.488 2.245 2.248 3.481 5.236 3.48 8.414-.003 6.557-5.338 11.892-11.893 11.892-1.99-.001-3.951-.5-5.688-1.448l-6.305 1.654zm6.597-3.807c1.676.995 3.276 1.591 5.392 1.592 5.448 0 9.886-4.434 9.889-9.885.002-5.462-4.415-9.89-9.881-9.892-5.452 0-9.887 4.434-9.889 9.884-.001 2.225.651 3.891 1.746 5.634l-.999 3.648 3.742-.981zm11.387-5.464c-.074-.124-.272-.198-.57-.347-.297-.149-1.758-.868-2.031-.967-.272-.099-.47-.149-.669.149-.198.297-.768.967-.941 1.165-.173.198-.347.223-.644.074-.297-.149-1.255-.462-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.297-.347.446-.521.151-.172.2-.296.3-.495.099-.198.05-.372-.025-.521-.075-.148-.669-1.611-.916-2.206-.242-.579-.487-.501-.669-.51l-.57-.01c-.198 0-.52.074-.792.372s-1.04 1.016-1.04 2.479 1.065 2.876 1.213 3.074c.149.198 2.095 3.2 5.076 4.487.709.306 1.263.489 1.694.626.712.226 1.36.194 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.695.248-1.29.173-1.414z"/>
        </svg>
      </a>
    </div>
  );
};