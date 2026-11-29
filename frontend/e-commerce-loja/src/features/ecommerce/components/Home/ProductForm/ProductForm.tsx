import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import styles from './ProductForm.module.css';
import navStyles from '../Navbar.module.css';

axios.defaults.withCredentials = true;

const isDev = import.meta.env.VITE_APP_ENV === 'development';

const RAW_API_URL: string =
  (isDev ? import.meta.env.VITE_API_URL_DEV : import.meta.env.VITE_API_URL) ||
  import.meta.env.VITE_API_URL ||
  'https://api.ninhodepromessas.com.br';

const ASSETS_BASE_URL: string = RAW_API_URL.replace(/\/+$/, '').replace(/\/api$/, '');
const API_URL: string = `${ASSETS_BASE_URL}/api`;

interface ProductFormState {
  name: string;
  price: string;
  rating: string;
  image: string;
}

const Navbar = () => {
  const navigate = useNavigate();

  return (
    <nav className={navStyles.navbar}>
      <div className={navStyles.logo} onClick={() => navigate('/')}>
        Ninho de Promessas
      </div>
      <div className={navStyles.navLinks}>
        <span className={navStyles.link} onClick={() => navigate('/')}>
          Voltar para a Loja
        </span>
      </div>
    </nav>
  );
};

export const ProductForm: React.FC = () => {
  const navigate = useNavigate();
  const [productData, setProductData] = useState<ProductFormState>({
    name: '',
    price: '',
    rating: '5',
    image: '',
  });
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setProductData((prev) => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFeedback(null);
    setSubmitting(true);

    const precoNormalizado = Number(
      productData.price.replace(/[^\d,.-]/g, '').replace(/\.(?=\d{3}(?:,|$))/g, '').replace(',', '.')
    );

    try {
      await axios.post(`${API_URL}/produtos`, {
        nome: productData.name.trim(),
        preco: Number.isNaN(precoNormalizado) ? productData.price.trim() : precoNormalizado,
        avaliacao: Number(productData.rating) || 5,
        imagemUrl: productData.image.trim(),
        isVisible: true,
        ativo: true,
      });

      setFeedback({ text: 'Produto cadastrado com sucesso!', type: 'success' });
      navigate('/');
    } catch (error: any) {
      if (error?.response?.status === 401) {
        navigate('/login', { replace: true });
        return;
      }
      setFeedback({
        text: error.response?.data?.error || error.response?.data?.message || 'Não foi possível cadastrar o produto.',
        type: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className={styles.container}>
      <Navbar />
      <div className={styles.content}>
        <div className={styles.card}>
          <h2 className={styles.title}>Cadastrar Novo Produto</h2>
          <p className={styles.subtitle}>
            Preencha as informações para exibir a mercadoria na vitrine do Ninho de Promessas
          </p>

          {feedback && (
            <div
              className={`${styles.feedbackBox} ${
                feedback.type === 'success' ? styles.feedbackSuccess : styles.feedbackError
              }`}
            >
              {feedback.text}
            </div>
          )}

          <form onSubmit={handleSubmit}>
            <div className={styles.formGroup}>
              <label htmlFor="name" className={styles.label}>
                Nome do Produto
              </label>
              <input
                type="text"
                id="name"
                name="name"
                className={styles.input}
                value={productData.name}
                onChange={handleChange}
                placeholder="Ex: Macacão Plush Bordado"
                required
              />
            </div>

            <div className={styles.formGroup}>
              <label htmlFor="price" className={styles.label}>
                Preço (R$)
              </label>
              <input
                type="text"
                id="price"
                name="price"
                className={styles.input}
                value={productData.price}
                onChange={handleChange}
                placeholder="Ex: 89,90"
                required
              />
            </div>

            <div className={styles.formGroup}>
              <label htmlFor="rating" className={styles.label}>
                Avaliação Inicial (Estrelas)
              </label>
              <select
                id="rating"
                name="rating"
                className={styles.select}
                value={productData.rating}
                onChange={handleChange}
              >
                <option value="5">5 Estrelas (Excelente)</option>
                <option value="4">4 Estrelas (Ótimo)</option>
                <option value="3">3 Estrelas (Regular)</option>
                <option value="2">2 Estrelas (Ruim)</option>
                <option value="1">1 Estrela (Péssimo)</option>
              </select>
            </div>

            <div className={styles.formGroup}>
              <label htmlFor="image" className={styles.label}>
                URL da Imagem do Produto
              </label>
              <input
                type="text"
                id="image"
                name="image"
                className={styles.input}
                value={productData.image}
                onChange={handleChange}
                placeholder="https://..."
                required
              />
            </div>

            <div className={styles.buttonRow}>
              <button
                type="button"
                className={styles.cancelButton}
                onClick={() => navigate('/')}
                disabled={submitting}
              >
                Cancelar
              </button>
              <button
                type="submit"
                className={styles.saveButton}
                disabled={submitting}
              >
                {submitting ? 'Salvando...' : 'Salvar Produto'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};