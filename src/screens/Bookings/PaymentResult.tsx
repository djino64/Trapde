import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { verifyPayment } from '../../services/paymentService';

const PaymentResult: React.FC = () => {
  const location = useLocation();
  const cancelled = location.pathname.endsWith('/cancel');
  const [message, setMessage] = useState(
    cancelled ? 'Paiement annulé.' : 'Vérification du paiement…'
  );
  const [checking, setChecking] = useState(!cancelled);

  useEffect(() => {
    if (cancelled) return;
    const paymentId = Number(localStorage.getItem('trapde_pending_payment_id'));
    if (!paymentId) {
      setMessage('Impossible d’identifier la transaction.');
      setChecking(false);
      return;
    }

    void verifyPayment(paymentId)
      .then((response) => {
        setMessage(
          response.paid
            ? 'Paiement confirmé.'
            : response.message || 'Paiement en attente de confirmation.'
        );
      })
      .catch(() => {
        setMessage('Impossible de vérifier le paiement pour le moment.');
      })
      .finally(() => setChecking(false));
  }, [cancelled]);

  return (
    <div className="mx-auto max-w-xl px-6 py-16 text-center">
      <h1 className="text-2xl font-bold">Résultat du paiement</h1>
      <p className="mt-4 text-gray-600" role="status">
        {message}
      </p>
      {checking && <p className="mt-2 text-sm text-gray-500">Chargement…</p>}
      <Link to="/bookings" className="mt-6 inline-block font-semibold text-blue-700">
        Voir mes réservations
      </Link>
    </div>
  );
};

export default PaymentResult;
