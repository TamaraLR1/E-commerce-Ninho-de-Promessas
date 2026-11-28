import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import styles from './Navbar.module.css';
import { useCart } from '../../components/CartContext/CartContext';

interface Category {
  id: string;
  nome: string;
  slug: string;
}

interface NavbarProps {
  user: any;
  categories: Category[];
  selectedCategory: string;
  onSelectCategory: (categoryName: string) => void;
  searchTerm: string;
  onSearchChange: (term: string) => void;
  cartItemCount?: number;
  onOpenCart: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  user,
  categories,
  selectedCategory,
  onSelectCategory,
  searchTerm,
  onSearchChange,
  onOpenCart,
}) => {
  const navigate = useNavigate();
  const { quantidadeTotal } = useCart();
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);

  const primeiroNome = user?.nome ? String(user.nome).trim().split(' ')[0] : 'Cliente';

  const handleSelecionarCategoria = (nomeCategoria: string) => {
    onSelectCategory(nomeCategoria);
    setIsDropdownOpen(false);
  };

  return (
    <header>
      {/* Linha Superior: Pesquisa, Logo e Ações (Login / Carrinho) */}
      <div className={styles.headerTop}>
        {/* Barra de Pesquisa */}
        <div className={styles.searchContainer}>
          <span className={styles.searchIcon}>🔍</span>
          <input
            type="text"
            placeholder="Pesquisar produtos..."
            value={searchTerm}
            onChange={(e) => onSearchChange(e.target.value)}
            className={styles.searchInput}
          />
        </div>

        {/* Logo Centralizada */}
        <div
          className={styles.logo}
          onClick={() => {
            setIsDropdownOpen(false);
            navigate('/');
          }}
        >
          Ninho de Promessas
        </div>

        {/* Ações de Conta e Carrinho */}
        <div className={styles.userActions}>
          {user ? (
            <button
              type="button"
              className={styles.iconButton}
              onClick={() => {
                setIsDropdownOpen(false);
                navigate('/perfil');
              }}
            >
              👤 Olá, {primeiroNome}
            </button>
          ) : (
            <button
              type="button"
              className={styles.loginButton}
              onClick={() => {
                setIsDropdownOpen(false);
                navigate('/login');
              }}
            >
              Entrar
            </button>
          )}

          <button
            type="button"
            className={styles.iconButton}
            onClick={() => {
              setIsDropdownOpen(false);
              onOpenCart();
            }}
          >
            🛒 ({quantidadeTotal})
          </button>
        </div>
      </div>

      {/* Linha Inferior: Botão de Categorias Dropdown e Atalhos */}
      <div className={styles.headerBottom}>
        <div className={styles.categoryDropdownWrapper}>
          <button
            type="button"
            className={styles.categoryDropdownButton}
            onClick={() => setIsDropdownOpen((prev) => !prev)}
          >
            📂 Categorias ▼
          </button>

          {isDropdownOpen && (
            <div className={styles.dropdownContent}>
              <button
                type="button"
                className={styles.dropdownItem}
                onClick={() => handleSelecionarCategoria('Todos')}
              >
                Todos
              </button>
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  className={styles.dropdownItem}
                  onClick={() => handleSelecionarCategoria(cat.nome)}
                >
                  {cat.nome}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Atalhos rápidos opcionais na barra */}
        <div className={styles.activeCategoryBar}>
          <span className={styles.activeCategoryText}>
            Categoria ativa: <strong>{selectedCategory}</strong>
          </span>
        </div>
      </div>
    </header>
  );
};