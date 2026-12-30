import React, { useEffect, useState } from 'react';
import { FaCcMastercard, FaCcVisa } from 'react-icons/fa';
import { MdCheckCircle } from 'react-icons/md';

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

interface PaymentChoice {
  key: string;
  provider: PaymentProvider;
  paymentMethod?: TranzakPaymentMethod;
  label: string;
}

const PaymentBrand: React.FC<{ method: string }> = ({ method }) => {
  if (method === 'card') {
    return (
      <span className="flex items-center gap-1" aria-label="Visa et Mastercard">
        <FaCcVisa className="text-[#1a1f71]" size={34} />
        <FaCcMastercard className="text-[#eb001b]" size={30} />
      </span>
    );
  }
  if (method === 'natcash') {
    return (
      <span className="whitespace-nowrap text-xl font-black tracking-tight" aria-label="NatCash">
        <span className="text-[#f58220]">nat</span>
        <span className="text-[#1685c7]">cash</span>
      </span>
    );
  }
  if (method === 'moncash') {
    return (
      <svg
        role="img"
        aria-label="Logo MonCash"
        viewBox="0 0 56 40"
        className="h-10 w-14"
      >
        <path d="M3 2 45 12 3 27Z" fill="#c8102e" />
        <text x="8" y="17" fill="white" fontSize="8" fontWeight="700">MON</text>
        <text x="16" y="36" fill="#9ca3af" fontSize="10" fontWeight="700">Cash</text>
      </svg>
    );
  }
  return (
    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
      <span className="text-xs font-bold">{method.slice(0, 2).toUpperCase()}</span>
    </span>
  );
};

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

  const tranzakChannels = methods.find(
    (method) => method.provider === 'tranzak'
  )?.channels ?? [];
  const paymentChoices: PaymentChoice[] = [
    ...tranzakChannels.map((channel) => ({
      key: `tranzak:${channel.code}`,
      provider: 'tranzak' as const,
      paymentMethod: channel.code as TranzakPaymentMethod,
      label: channel.label,
    })),
    ...methods
      .filter((method) => (
        method.provider !== 'tranzak' &&
        !(method.provider === 'moncash' &&
          tranzakChannels.some((channel) => channel.code === 'moncash'))
      ))
      .map((method) => ({
        key: method.provider,
        provider: method.provider,
        label: method.label,
      })),
  ];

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
          <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {paymentChoices.map((choice) => {
              const isSelected = selectedProvider === choice.provider &&
                selectedPaymentMethod === (choice.paymentMethod ?? null);
              return (
                <button
                  type="button"
                  key={choice.key}
                  role="radio"
                  aria-checked={isSelected}
                  onClick={() => {
                    setSelectedProvider(choice.provider);
                    setSelectedPaymentMethod(choice.paymentMethod ?? null);
                    setCardCredentials(null);
                    setError(null);
                  }}
                  className={`relative flex min-h-28 items-center gap-4 rounded-xl border-2 px-4 py-4 text-left transition-colors ${
                    isSelected
                      ? 'border-green-600 bg-green-50'
                      : 'border-slate-200 bg-white hover:border-slate-400'
                  }`}
                >
                  <span className="flex h-12 min-w-20 items-center justify-center">
                    <PaymentBrand method={choice.paymentMethod ?? choice.provider} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold text-slate-900">
                      {choice.label}
                    </span>
                    <span className="mt-1 block text-xs text-slate-500">
                      {choice.paymentMethod === 'card'
                        ? 'Visa / Mastercard'
                        : 'Paiement en ligne'}
                    </span>
                  </span>
                  {isSelected && (
                    <MdCheckCircle
                      aria-hidden="true"
                      size={22}
                      className="shrink-0 text-green-600"
                    />
                  )}
                </button>
              );
            })}
          </div>
        )}

        {selectedProvider === 'tranzak' && selectedPaymentMethod !== 'card' && (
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
        {cardCredentials && selectedPaymentMethod === 'card' && (
            <div className="mt-5 rounded-xl border border-slate-200 p-4">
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
          (selectedProvider === 'tranzak' &&
            selectedPaymentMethod !== 'card' &&
            !payerPhoneNumber.trim())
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
