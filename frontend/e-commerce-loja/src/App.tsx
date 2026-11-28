import { useEffect } from 'react';
import { BrowserRouter, Routes, Route, useLocation } from 'react-router-dom';
import ReactGA from 'react-ga4';

import { CartProvider } from './features/ecommerce/components/CartContext/CartContext'; // 👈 Importação do Provider do Carrinho
import { Home } from './features/ecommerce/components/Home/Home';
import { LoginForm } from './features/auth/components/LoginForm/LoginForm';
import { RegisterForm } from './features/auth/components/LoginForm/RegisterForm';
import { ForgotPasswordForm } from './features/auth/components/LoginForm/ForgotPasswordForm';
import { ResetPasswordForm } from './features/auth/components/LoginForm/ResetPasswordForm';
import { Perfil } from './features/ecommerce/components/Perfil/Perfil';
import { ProductDetail } from './features/ecommerce/components/ProductDetail/ProductDetail';
import './index.css';

const GA_TRACKING_ID = 'G-RE1HWQNZY4';

ReactGA.initialize(GA_TRACKING_ID);

function PageTracker() {
  const location = useLocation();

  useEffect(() => {
    ReactGA.send({
      hitType: 'pageview',
      page: location.pathname + location.search,
    });
  }, [location]);

  return null;
}

function App() {
  return (
    <CartProvider>
      <BrowserRouter>
        <PageTracker />
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/produto/:id" element={<ProductDetail />} />
          <Route path="/login" element={<LoginForm />} />
          <Route path="/cadastro" element={<RegisterForm />} />
          <Route path="/esqueci-senha" element={<ForgotPasswordForm />} />
          <Route path="/redefinir-senha" element={<ResetPasswordForm />} />
          <Route path="/perfil" element={<Perfil />} />
        </Routes>
      </BrowserRouter>
    </CartProvider>
  );
}

export default App;