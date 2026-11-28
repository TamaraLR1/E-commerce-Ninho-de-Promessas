import React, { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import styles from './AuthModal.module.css';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  message?: string;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  message = 'Para adicionar produtos ao carrinho e acompanhar seus pedidos, faça login na sua conta.',
}) => {
  const navigate = useNavigate();

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div className={styles.overlay} onClick={onClose}>
      <div
        className={styles.modal}
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className={styles.closeButton}
          onClick={onClose}
          aria-label="Fechar janela de acesso"
        >
          ✕
        </button>

        <div className={styles.iconContainer} aria-hidden="true">
          🛍️
        </div>

        <h3 id="auth-modal-title">Acesse sua Conta</h3>
        <p>{message}</p>

        <div className={styles.actions}>
          <button
            type="button"
            className={styles.loginButton}
            onClick={() => {
              onClose();
              navigate('/login');
            }}
          >
            Entrar na Minha Conta
          </button>

          <button
            type="button"
            className={styles.registerButton}
            onClick={() => {
              onClose();
              navigate('/cadastro');
            }}
          >
            Criar uma Conta Rápida
          </button>
        </div>
      </div>
    </div>
  );
};