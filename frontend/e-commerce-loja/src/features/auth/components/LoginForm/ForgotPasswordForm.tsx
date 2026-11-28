import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import styles from './ForgotPasswordForm.module.css';

axios.defaults.withCredentials = true;

const isDev = import.meta.env.VITE_APP_ENV === 'development';

const RAW_API_URL: string =
  (isDev ? import.meta.env.VITE_API_URL_DEV : import.meta.env.VITE_API_URL) ||
  import.meta.env.VITE_API_URL ||
  'https://api.ninhodepromessas.com.br';

const ASSETS_BASE_URL: string = RAW_API_URL.replace(/\/+$/, '').replace(/\/api$/, '');
const API_URL: string = `${ASSETS_BASE_URL}/api`;

export const ForgotPasswordForm: React.FC = () => {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);
    setLoading(true);

    try {
      const response = await axios.post(`${API_URL}/forgot-password`, {
        email: email.trim(),
      });

      setSuccessMessage(
        response.data?.message ||
          'Se este e-mail estiver cadastrado, enviaremos um link para redefinir sua senha.'
      );
    } catch (error: any) {
      setErrorMessage(
        error.response?.data?.error ||
          error.response?.data?.message ||
          'Não foi possível processar a solicitação. Tente novamente.'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={styles.container}>
      <div className={styles.leftSide}>
        <span className={styles.backLink} onClick={() => navigate('/login')}>
          ← Voltar para o login
        </span>

        <h2 className={styles.title}>Esqueci minha senha</h2>
        <p className={styles.subtitle}>
          Informe o e-mail da sua conta para receber o link de redefinição (válido por 30 minutos).
        </p>

        <form onSubmit={handleSubmit}>
          <div className={styles.formGroup}>
            <label htmlFor="forgot-email" className={styles.label}>
              E-mail
            </label>
            <input
              type="email"
              id="forgot-email"
              className={styles.input}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="seu-email@exemplo.com"
              required
            />
          </div>

          {errorMessage && (
            <p className={styles.errorText} role="alert">
              {errorMessage}
            </p>
          )}

          {successMessage && (
            <div className={styles.successBox} role="status">
              {successMessage}
            </div>
          )}

          <button type="submit" className={styles.submitButton} disabled={loading}>
            {loading ? 'Enviando...' : 'Enviar link de recuperação'}
          </button>
        </form>

        <p className={styles.footerText}>
          Lembrou sua senha?{' '}
          <span className={styles.linkText} onClick={() => navigate('/login')}>
            Fazer login
          </span>
        </p>
      </div>

      <div className={styles.rightSide}>
        <div className={styles.brandLogoContainer}>
          <img
            src="/banner.png"
            alt="Ninho de Promessas"
            className={styles.brandLogoImage}
          />
          <p className={styles.brandTagline}>
            Vestindo seu bebê com amor, cuidado e propósito.
          </p>
        </div>

        <div className={styles.contactFooter}>
          <p className={styles.contactLabel}>Precisa de ajuda ou suporte?</p>
          <p className={styles.contactPhone}>📞 (48) 99179-4486</p>
        </div>
      </div>
    </div>
  );
};