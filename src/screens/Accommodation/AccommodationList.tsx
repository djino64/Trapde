import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import AccommodationCard from './AccommodationCard';
import AccommodationFilters from './AccommodationFilters';
import Navbar from '../../components/layout/Navbar';
import Footer from '../../components/layout/Footer';
import { MdSearch, MdFilterList } from 'react-icons/md';
import api from '../../services/api';
import {
  accommodationService,
  FAVORITE_UPDATED_EVENT,
} from '../../services/accommodationService';
import { useAuth } from '../../hooks/useAuth';

interface ApiAccommodation {
  id: number;
  name: string;
  property_type: string;
  city: string;
  country: string;
  price_per_night: number | string;
  max_guests: number;
  bedrooms: number;
  bathrooms: number;
  has_wifi: boolean;
  has_pool: boolean;
  has_ac: boolean;
  has_kitchen: boolean;
  has_washing_machine: boolean;
  has_tv: boolean;
  has_jacuzzi: boolean;
  main_photo: string | null;
  average_rating: number | string | null;
  review_count: number;
  status: string;
  created_at: string;
}

interface Accommodation {
  id: number;
  name: string;
  location: string;
  price: number;
  rating: number;
  image: string;
  bedrooms: number;
  bathrooms: number;
  maxGuests: number;
  amenities: string[];
  isVerified: boolean;
  propertyType: string;
}

interface Filters {
  city: string;
  minPrice: number;
  maxPrice: number;
  bedrooms: number;
  bathrooms: number;
  maxGuests: number;
  amenities: string[];
  propertyType: string;
}

interface ApiListResponse {
  results?: ApiAccommodation[];
  count?: number;
  next?: string | null;
  previous?: string | null;
}

const EMPTY_FILTERS: Filters = {
  city: '',
  minPrice: 0,
  maxPrice: 0,
  bedrooms: 0,
  bathrooms: 0,
  maxGuests: 0,
  amenities: [],
  propertyType: '',
};

const AccommodationList: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { isLoggedIn, isLoading: isAuthLoading } = useAuth();
  const [accommodations, setAccommodations] = useState<Accommodation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [favoriteIds, setFavoriteIds] = useState<number[]>([]);
  const [favoritePendingId, setFavoritePendingId] = useState<number | null>(null);
  const [favoriteError, setFavoriteError] = useState('');

  useEffect(() => {
    if (!isLoggedIn) return;

    let active = true;
    accommodationService.getFavorites()
      .then((favorites) => {
        if (active) {
          setFavoriteError('');
          setFavoriteIds(favorites.map(({ accommodation }) => accommodation.id));
        }
      })
      .catch((error: unknown) => {
        console.error('Unable to load accommodation favorites:', error);
        if (active) setFavoriteError(t('favorites.loadError'));
      });

    return () => {
      active = false;
    };
  }, [isLoggedIn, t]);

  useEffect(() => {
    const handleFavoriteUpdated = (event: Event) => {
      const { accommodationId, isFavorite } = (
        event as CustomEvent<{
          accommodationId: number;
          isFavorite: boolean;
        }>
      ).detail;
      setFavoriteIds((current) => isFavorite
        ? [...new Set([...current, accommodationId])]
        : current.filter((id) => id !== accommodationId));
    };
    window.addEventListener(FAVORITE_UPDATED_EVENT, handleFavoriteUpdated);
    return () => {
      window.removeEventListener(FAVORITE_UPDATED_EVENT, handleFavoriteUpdated);
    };
  }, []);

  const handleFavoriteToggle = async (id: number) => {
    if (isAuthLoading) return;
    if (!isLoggedIn) {
      navigate('/login', { state: { from: '/accommodation' } });
      return;
    }

    setFavoritePendingId(id);
    setFavoriteError('');
    try {
      if (favoriteIds.includes(id)) {
        await accommodationService.removeFavorite(id);
        setFavoriteIds((current) => current.filter((favoriteId) => favoriteId !== id));
      } else {
        await accommodationService.addFavorite(id);
        setFavoriteIds((current) => [...current, id]);
      }
    } catch (error: unknown) {
      console.error('Unable to update accommodation favorite:', error);
      setFavoriteError(t('favorites.updateError'));
    } finally {
      setFavoritePendingId(null);
    }
  };

  /*
   * Convertit un objet retourné par Django
   * vers le format utilisé par AccommodationCard.
   */
  const mapAccommodation = (
    item: ApiAccommodation
  ): Accommodation => {
    const amenities: string[] = [];

    if (item.has_wifi) {
      amenities.push('wifi');
    }

    if (item.has_pool) {
      amenities.push('pool');
    }

    if (item.has_ac) {
      amenities.push('ac');
    }
    if (item.has_kitchen) {
      amenities.push('kitchen');
    }
    if (item.has_washing_machine) {
      amenities.push('washingMachine');
    }
    if (item.has_tv) {
      amenities.push('tv');
    }
    if (item.has_jacuzzi) {
      amenities.push('jacuzzi');
    }

    return {
      id: item.id,
      name: item.name,
      location: `${item.city}, ${item.country}`,
      price: Number(item.price_per_night),
      rating: Number(item.average_rating  ?? 0),
      image: item.main_photo || '',
      bedrooms: item.bedrooms,
      bathrooms: item.bathrooms,
      maxGuests: item.max_guests,
      amenities,
      isVerified: item.status === 'active',
      propertyType: item.property_type,
    };
  };

  /*
   * Chargement des logements depuis Django.
   */
  const fetchAccommodations = useCallback(async () => {
    try {
      setLoading(true);
      setError('');

      const params: Record<string, string | number | boolean> = {};

      if (searchTerm.trim()) {
        params.search = searchTerm.trim();
      }

      if (filters.city.trim()) {
        params.city = filters.city.trim();
      }

      if (filters.minPrice > 0) {
        params.min_price = filters.minPrice;
      }

      if (filters.maxPrice > 0) {
        params.max_price = filters.maxPrice;
      }

      if (filters.bedrooms > 0) {
        params.bedrooms = filters.bedrooms;
      }

      if (filters.bathrooms > 0) {
        params.bathrooms = filters.bathrooms;
      }

      if (filters.maxGuests > 0) {
        params.max_guests = filters.maxGuests;
      }

      if (filters.propertyType) {
        params.property_type = filters.propertyType;
      }

      /*
       * Amenities
       *
       * On envoie les options connues par ton backend.
       */
      if (filters.amenities.includes('wifi')) {
        params.has_wifi = true;
      }

      if (filters.amenities.includes('pool')) {
        params.has_pool = true;
      }

      if (filters.amenities.includes('ac')) {
        params.has_ac = true;
      }
      if (filters.amenities.includes('kitchen')) {
        params.has_kitchen = true;
      }
      if (filters.amenities.includes('washingMachine')) {
        params.has_washing_machine = true;
      }
      if (filters.amenities.includes('tv')) {
        params.has_tv = true;
      }
      if (filters.amenities.includes('jacuzzi')) {
        params.has_jacuzzi = true;
      }

      const response = await api.get<ApiAccommodation[] | ApiListResponse>(
        '/accommodations/',
        {
          params,
        }
      );

      /*
       * DRF peut retourner :
       *
       * [
       *   {...},
       *   {...}
       * ]
       *
       * ou avec pagination :
       *
       * {
       *   count: 10,
       *   results: [...]
       * }
       */
      const apiResults: ApiAccommodation[] = [];
      const data = response.data;

      if (Array.isArray(data)) {
        apiResults.push(...data);
      } else {
        apiResults.push(...(data.results || []));
        let next = data.next;

        while (next) {
          const nextResponse = await api.get<ApiListResponse>(next);
          apiResults.push(...(nextResponse.data.results || []));
          next = nextResponse.data.next  ?? null;
        }
      }

      setAccommodations(apiResults.map(mapAccommodation));
    } catch (err: unknown) {
      console.error(
        'Erreur lors du chargement des accommodations:',
        err
      );

      setError(
        axios.isAxiosError(err) && !err.response
          ? t('accommodations.search.networkError')
          : t('accommodations.search.loadError')
      );

      setAccommodations([]);
    } finally {
      setLoading(false);
    }
  }, [filters, searchTerm, t]);

  /*
   * Recherche / filtres.
   *
   * Petit délai pour éviter d'envoyer une requête
   * à chaque caractère tapé.
   */
  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchAccommodations();
    }, 350);

    return () => clearTimeout(timer);
  }, [fetchAccommodations]);

  const handleApplyFilters = (newFilters: Filters) => {
    setFilters(newFilters);
    setShowFilters(false);
  };

  const handleResetFilters = () => {
    setSearchTerm('');
    setFilters(EMPTY_FILTERS);
  };
  const hasActiveFilters =
    Boolean(searchTerm || filters.city || filters.minPrice || filters.maxPrice ||
      filters.bedrooms || filters.bathrooms || filters.maxGuests ||
      filters.amenities.length || filters.propertyType);

  return (
    <div className="min-h-screen bg-gray-50">
      <Navbar />

      <div className="max-w-7xl mx-auto px-4 py-6">

        {/* Header */}
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-gray-800 mb-2">
            {t('accommodations.search.title')}
          </h1>

          <p className="text-sm text-gray-500">
            {loading
              ? t('accommodations.search.loading')
              : t('accommodations.search.count', { count: accommodations.length })}
          </p>
        </div>

        {/* Search and filter bar */}
        <div className="flex gap-3 mb-6">

          <div className="flex-1 relative">
            <MdSearch
              className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400"
              size={18}
            />

            <input
              id="accommodation-search"
              type="text"
              aria-label={t('accommodations.search.searchPlaceholder')}
              placeholder={t('accommodations.search.searchPlaceholder')}
              value={searchTerm}
              onChange={(e) =>
                setSearchTerm(e.target.value)
              }
              className="w-full pl-10 pr-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:border-blue-500"
            />
          </div>

          <button
            type="button"
            onClick={() => setShowFilters(!showFilters)}
            aria-expanded={showFilters}
            aria-controls="accommodation-filter-panel"
            className="flex items-center gap-2 px-4 py-2 bg-white border border-gray-200 rounded-lg hover:bg-gray-50"
          >
            <MdFilterList size={18} />

            <span className="text-sm">
              {t('accommodations.search.filtersButton')}
            </span>
          </button>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="px-3 py-2 text-sm text-blue-700 hover:underline"
            >
              {t('accommodations.search.reset')}
            </button>
          )}
        </div>

        {/* Filters */}
        {showFilters && (
          <div id="accommodation-filter-panel" className="mb-6">
            <AccommodationFilters
              filters={filters}
              onApply={handleApplyFilters}
              onReset={handleResetFilters}
              onClose={() =>
                setShowFilters(false)
              }
            />
          </div>
        )}

        {/* Error */}
        {error && (
          <div className="mb-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3">
            <p className="text-sm text-red-700">
              {error}
            </p>

            <button
              type="button"
              onClick={fetchAccommodations}
              className="mt-2 text-sm font-medium text-red-700 underline"
            >
              {t('accommodations.search.retry')}
            </button>
          </div>
        )}
        {favoriteError && (
          <p role="alert" className="mb-4 text-sm text-red-700">{favoriteError}</p>
        )}

        {/* Loading */}
        {loading ? (
          <div className="flex justify-center items-center h-64">
            <div className="flex flex-col items-center gap-3">
              <div className="w-8 h-8 border-4 border-gray-200 border-t-blue-600 rounded-full animate-spin" />

              <p className="text-gray-500 text-sm">
                {t('accommodations.search.loading')}
              </p>
            </div>
          </div>
        ) : accommodations.length === 0 ? (
          /* Empty state */
          <div className="text-center py-12">
            <p className="text-gray-500">
              {searchTerm || filters.city || filters.minPrice || filters.maxPrice ||
                filters.bedrooms || filters.bathrooms || filters.maxGuests ||
                filters.amenities.length || filters.propertyType
                ? t('accommodations.search.emptyFiltered')
                : t('accommodations.search.empty')}
            </p>

            <button
              type="button"
              onClick={handleResetFilters}
              className="mt-2 text-blue-600 hover:underline"
            >
              {t('accommodations.search.reset')}
            </button>
          </div>
        ) : (
          /* Results */
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {accommodations.map(
              (accommodation) => (
                <AccommodationCard
                  key={accommodation.id}
                  {...accommodation}
                  isFavorite={isLoggedIn && favoriteIds.includes(accommodation.id)}
                  isFavoritePending={favoritePendingId === accommodation.id}
                  onFavoriteToggle={handleFavoriteToggle}
                />
              )
            )}
          </div>
        )}
      </div>

      <Footer />
    </div>
  );
};

export default AccommodationList;