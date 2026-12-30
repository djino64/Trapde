import React, { useEffect, useState } from 'react';

import { accommodationService } from '../../services/accommodationService';
import {
  createAccommodationPayment,
  getAvailablePaymentMethods,
} from '../../services/paymentService';
import type {
  AvailablePaymentMethod,
  PaymentProvider,
  TranzakPaymentMethod,
} from '../../services/paymentService';

declare global {
  interface Window {
    TranzakCard?: {
      mount: (options: {
        containerId: string;
        clientSecret: string;
        publishableKey: string;
      }) => void;
      confirm: (callbacks: {
        onSuccess: (paymentIntent: unknown) => void;
        onError: (error: { message?: string }) => void;
      }) => void;
    };
  }
}

interface BookingPaymentProps {
  bookingId: number;
  currency?: string;
}

const BookingPayment: React.FC<BookingPaymentProps> = ({
  bookingId,
  currency = 'HTG',
}) => {
  const [amount, setAmount] = useState<number | null>(null);
  const [loadingBooking, setLoadingBooking] = useState(true);
  const [methods, setMethods] = useState<AvailablePaymentMethod[]>([]);
  const [loadingMethods, setLoadingMethods] = useState(true);
  const [selectedProvider, setSelectedProvider] = useState<PaymentProvider | null>(null);
  const [selectedPaymentMethod, setSelectedPaymentMethod] =
    useState<TranzakPaymentMethod | null>(null);
  const [payerPhoneNumber, setPayerPhoneNumber] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cardCredentials, setCardCredentials] = useState<{
    clientSecret: string;
    publishableKey: string;
  } | null>(null);

  useEffect(() => {
    let active = true;

    accommodationService.getBooking(bookingId)
      .then((booking) => {
        const total = Number(booking.total_price);
        if (!Number.isFinite(total) || total <= 0) {
          throw new Error('Le montant de cette réservation est invalide.');
        }
        if (active) setAmount(total);
      })
      .catch((bookingError: unknown) => {
        console.error('Unable to load booking amount:', bookingError);
        if (active) {
          const errorMessage = bookingError as {
            response?: { data?: { detail?: string } };
            message?: string;
          };
          setError(
            errorMessage.response?.data?.detail ||
            errorMessage.message ||
            'Impossible de charger le montant de la réservation.'
          );
        }
      })
      .finally(() => {
        if (active) setLoadingBooking(false);
      });

    return () => {
      active = false;
    };
  }, [bookingId]);

  useEffect(() => {
    let active = true;

    getAvailablePaymentMethods()
      .then((response) => {
        if (!active) return;
        setMethods(response.methods);
        setSelectedProvider(
          response.methods.find((method) => method.provider === 'tranzak')?.provider ||
          response.methods[0]?.provider ||
          null
        );
        setSelectedPaymentMethod(
          response.methods
            .find((method) => method.provider === 'tranzak')
            ?.channels[0]?.code as TranzakPaymentMethod || null
        );
        if (response.methods.length === 0) {
          setError(
            response.unavailable.map((method) => method.message).join(' ') ||
            'Aucun moyen de paiement n’est disponible pour le moment.'
          );
        }
      })
      .catch((methodsError: unknown) => {
        console.error('Unable to load payment methods:', methodsError);
        if (active) {
          const errorMessage = methodsError as {
            response?: { data?: { unavailable?: Array<{ message: string }> } };
            message?: string;
          };
          setError(
            errorMessage.response?.data?.unavailable?.map((method) => method.message).join(' ') ||
            errorMessage.message ||
            'Impossible de charger les moyens de paiement.'
          );
        }
      })
      .finally(() => {
        if (active) setLoadingMethods(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const importTranzakCardWidget = async () => {
    if (window.TranzakCard) return;
    await new Promise<void>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://api.tranzak.co/js/tranzak-card.js';
      script.onload = () => resolve();
      script.onerror = () => reject(
        new Error('Impossible de charger le widget carte Tranzak.')
      );
      document.head.appendChild(script);
    });
  };

  const confirmCardPayment = () => {
    if (!window.TranzakCard || !cardCredentials) return;
    window.TranzakCard.confirm({
      onSuccess: () => {
        window.location.href = '/payment/success';
      },
      onError: (cardError) => {
        setError(cardError.message || 'Le paiement par carte a échoué.');
      },
    });
  };

  const handlePayment = async () => {
    if (amount === null || amount <= 0) {
      setError('Le montant de la réservation est indisponible.');
      return;
    }
    if (!selectedProvider) {
      setError('Aucun moyen de paiement n’est disponible.');
      return;
    }

    try {
      setLoading(true);
      setError(null);

      const payment = await createAccommodationPayment(
        bookingId,
        amount,
        selectedProvider,
        payerPhoneNumber,
        selectedProvider === 'tranzak'
          ? selectedPaymentMethod || undefined
          : undefined
      );
      localStorage.setItem('trapde_pending_payment_id', String(payment.id));
      localStorage.setItem('trapde_pending_booking_id', String(bookingId));
      if (selectedPaymentMethod === 'card') {
        const clientSecret = payment.provider_response?.client_secret;
        const publishableKey = payment.provider_response?.publishable_key;
        if (!clientSecret || !publishableKey) {
          throw new Error('Le widget Tranzak pour carte n’est pas disponible.');
        }
        setCardCredentials({ clientSecret, publishableKey });
        await importTranzakCardWidget();
        window.TranzakCard?.mount({
          containerId: 'tranzak-card-element',
          clientSecret,
          publishableKey,
        });
        return;
      }
      if (!payment.payment_url) {
        throw new Error('Le prestataire n’a pas retourné une URL de paiement.');
      }

      window.location.href = payment.payment_url;
    } catch (paymentError: unknown) {
      console.error('Payment error:', paymentError);
      const errorResponse = paymentError as {
        response?: { data?: { detail?: string; message?: string; error?: string } };
        message?: string;
      };

      setError(
        errorResponse.response?.data?.detail ||
        errorResponse.response?.data?.message ||
        errorResponse.response?.data?.error ||
        errorResponse.message ||
        'Impossible de démarrer le paiement.'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6 p-6">
      <section className="rounded-xl border bg-white p-6">
        <h2 className="text-xl font-semibold">Paiement de la réservation</h2>
        <p className="mt-4 text-gray-500">Montant à payer</p>
        <p className="text-2xl font-bold">
          {loadingBooking
            ? 'Chargement…'
            : amount === null
              ? 'Montant indisponible'
              : `${amount.toLocaleString()} ${currency}`}
        </p>
      </section>

      <section className="rounded-xl border bg-white p-6">
        <h3 className="text-lg font-semibold">Choisissez votre méthode de paiement</h3>
        {loadingMethods ? (
          <p className="mt-4 text-sm text-gray-600">Chargement des moyens de paiement…</p>
        ) : (
          <div className="mt-4 space-y-3">
            {methods.map((method) => (
              <label
                key={method.provider}
                className={`flex cursor-pointer items-start gap-3 rounded-lg border p-4 ${
                  selectedProvider === method.provider
                    ? 'border-[#0000AA] bg-blue-50'
                    : 'border-gray-200'
                }`}
              >
                <input
                  type="radio"
                  name="payment-method"
                  value={method.provider}
                  checked={selectedProvider === method.provider}
                  onChange={() => setSelectedProvider(method.provider)}
                  className="mt-1"
                />
                <span className="min-w-0">
                  <span className="block font-semibold">{method.label}</span>
                  {method.provider === 'moncash' && (
                    <span className="mt-1 block text-sm text-gray-600">
                      Vous serez redirigé vers le paiement sécurisé MonCash.
                    </span>
                  )}
                  {method.provider === 'tranzak' && (
                    <>
                      <span className="mt-1 block text-sm text-gray-600">
                        Choisissez votre canal sur la page sécurisée TRANZAK.
                      </span>
                      <span className="mt-2 flex flex-wrap gap-2">
                        {method.channels.map((channel) => (
                          <button
                            type="button"
                            key={channel.code}
                            onClick={() => setSelectedPaymentMethod(
                              channel.code as TranzakPaymentMethod
                            )}
                            className={`rounded-full px-3 py-1 text-xs ring-1 ${
                              selectedPaymentMethod === channel.code
                                ? 'bg-blue-700 text-white ring-blue-700'
                                : 'bg-white text-gray-700 ring-gray-200'
                            }`}
                          >
                            {channel.label}
                          </button>
                        ))}
                      </span>
                    </>
                  )}

                  {cardCredentials && (
                    <div className="mt-5">
                      <div id="tranzak-card-element" />
                      <button
                        type="button"
                        onClick={confirmCardPayment}
                        className="mt-4 w-full rounded-lg bg-[#0000AA] px-4 py-3 font-semibold text-white"
                      >
                        Confirmer le paiement par carte
                      </button>
                    </div>
                  )}
                </span>
              </label>
            ))}
          </div>
        )}

        {selectedProvider === 'tranzak' && (
          <label className="mt-5 block text-sm font-medium text-gray-700">
            Numéro de téléphone avec indicatif pays
            <input
              type="tel"
              autoComplete="tel"
              value={payerPhoneNumber}
              onChange={(event) => setPayerPhoneNumber(event.target.value)}
              placeholder="+509 0000 0000"
              className="mt-2 w-full rounded-lg border border-gray-300 px-4 py-3"
              required
            />
          </label>
        )}
      </section>

      {error && (
        <div role="alert" className="rounded-lg bg-red-50 p-4 text-red-700">
          {error}
        </div>
      )}

      <button
        type="button"
        onClick={handlePayment}
        disabled={
          loading ||
          loadingBooking ||
          loadingMethods ||
          amount === null ||
          !selectedProvider ||
          (selectedProvider === 'tranzak' && !payerPhoneNumber.trim())
        }
        className="w-full rounded-xl bg-[#0000AA] px-6 py-4 font-semibold text-white transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {loading
          ? 'Connexion au paiement sécurisé…'
          : amount === null
            ? 'Continuer vers le paiement'
            : `Continuer vers ${methods.find((method) => method.provider === selectedProvider)?.label || 'le paiement'} — ${amount.toLocaleString()} ${currency}`}
      </button>
    </div>
  );
};

export default BookingPayment;
