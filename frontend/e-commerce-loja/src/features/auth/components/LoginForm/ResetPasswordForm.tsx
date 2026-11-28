import React, { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import styles from './ResetPasswordForm.module.css';

axios.defaults.withCredentials = true;

const isDev = import.meta.env.VITE_APP_ENV === 'development';

const RAW_API_URL: string =
  (isDev ? import.meta.env.VITE_API_URL_DEV : import.meta.env.VITE_API_URL) ||
  import.meta.env.VITE_API_URL ||
  'https://api.ninhodepromessas.com.br';

const ASSETS_BASE_URL: string = RAW_API_URL.replace(/\/+$/, '').replace(/\/api$/, '');
const API_URL: string = `${ASSETS_BASE_URL}/api`;

export const ResetPasswordForm: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const token = (searchParams.get('token') || '').trim();

  const [novaSenha, setNovaSenha] = useState('');
  const [confirmarSenha, setConfirmarSenha] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    if (!token) {
      setErrorMessage('Link de recuperação inválido ou token ausente. Solicite um novo link.');
      return;
    }

    if (novaSenha.length < 8) {
      setErrorMessage('A nova senha deve ter no mínimo 8 dígitos.');
      return;
    }

    if (novaSenha !== confirmarSenha) {
      setErrorMessage('As senhas não conferem.');
      return;
    }

    setLoading(true);

    try {
      const response = await axios.post(`${API_URL}/reset-password`, {
        token,
        novaSenha,
        confirmarSenha,
      });

      setSuccessMessage(
        response.data?.message || 'Senha redefinida com sucesso! Você já pode fazer login.'
      );
      setNovaSenha('');
      setConfirmarSenha('');
    } catch (error: any) {
      setErrorMessage(
        error.response?.data?.error ||
          error.response?.data?.message ||
          'Este link de recuperação é inválido ou já expirou.'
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

        <h2 className={styles.title}>Redefinir senha</h2>
        <p className={styles.subtitle}>
          Crie uma nova senha com no mínimo 8 caracteres para acessar sua conta.
        </p>

        {!token && !successMessage ? (
          <div className={styles.alertBox} role="alert">
            <p className={styles.errorText}>
              Token de recuperação não encontrado na URL. Solicite um novo link de recuperação.
            </p>
            <button
              type="button"
              className={styles.submitButton}
              onClick={() => navigate('/esqueci-senha')}
            >
              Solicitar novo link
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit}>
            <div className={styles.formGroup}>
              <label htmlFor="nova-senha" className={styles.label}>
                Nova senha *
              </label>
              <input
                type="password"
                id="nova-senha"
                className={styles.input}
                value={novaSenha}
                onChange={(e) => setNovaSenha(e.target.value)}
                placeholder="Mínimo 8 dígitos"
                minLength={8}
                required
              />
            </div>

            <div className={styles.formGroup}>
              <label htmlFor="confirmar-senha" className={styles.label}>
                Confirmar nova senha *
              </label>
              <input
                type="password"
                id="confirmar-senha"
                className={styles.input}
                value={confirmarSenha}
                onChange={(e) => setConfirmarSenha(e.target.value)}
                placeholder="Repita a nova senha"
                minLength={8}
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
                <p className={styles.successText}>{successMessage}</p>
                <button
                  type="button"
                  className={styles.loginNowButton}
                  onClick={() => navigate('/login')}
                >
                  Ir para o login
                </button>
              </div>
            )}

            {!successMessage && (
              <button type="submit" className={styles.submitButton} disabled={loading}>
                {loading ? 'Salvando nova senha...' : 'Salvar nova senha'}
              </button>
            )}
          </form>
        )}

        <p className={styles.footerText}>
          Precisa de outro link?{' '}
          <span className={styles.linkText} onClick={() => navigate('/esqueci-senha')}>
            Solicitar novamente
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