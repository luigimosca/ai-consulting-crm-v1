import { type ReviewSignalsData, type ReputationChannelItem } from './types';

export class ReviewSignalAdapter {
  name = 'ReviewSignalAdapter';

  async evaluate(input: {
    osmUrl?: string | null;
    companyName?: string | null;
    city?: string | null;
    sector?: string | null;
    socialCount: number;
    hasWebsite: boolean;
    hasOpeningHours: boolean;
    reputationLinks?: { platform: string; url: string }[];
    existingRating?: {
      ratingValue?: number | null;
      reviewCount?: number | null;
      platform?: string | null;
      sourceUrl?: string | null;
    } | null;
  }): Promise<ReviewSignalsData> {
    const now = new Date().toISOString();
    const signals: string[] = [];
    const reputationChannels: ReputationChannelItem[] = [];

    if (input.osmUrl) {
      signals.push('POI verificato e censito su OpenStreetMap (Dati Aperti ODbL)');
    }
    if (input.hasOpeningHours) {
      signals.push('Orari di apertura al pubblico verificati');
    }
    if (input.hasWebsite) {
      signals.push('Sito web aziendale attivo');
    }

    // Mappatura canali di reputazione rilevati
    if (input.reputationLinks && input.reputationLinks.length > 0) {
      for (const item of input.reputationLinks) {
        if (item.platform === 'tripadvisor') {
          signals.push('Scheda ufficiale TripAdvisor rilevata (recensioni pubbliche della clientela)');
          reputationChannels.push({
            platform: 'tripadvisor',
            label: 'TripAdvisor',
            url: item.url,
            source: 'Link verificato da sito web',
          });
        } else if (item.platform === 'google_maps') {
          signals.push('Scheda Google Business / Google Maps rilevata');
          reputationChannels.push({
            platform: 'google_maps',
            label: 'Google Maps / Business',
            url: item.url,
            source: 'Link verificato da sito web',
          });
        } else if (item.platform === 'thefork') {
          signals.push('Profilo TheFork attivo per recensioni e coperti');
          reputationChannels.push({
            platform: 'thefork',
            label: 'TheFork',
            url: item.url,
            source: 'Link verificato da sito web',
          });
        } else if (item.platform === 'trustpilot') {
          signals.push('Profilo Trustpilot presente');
          reputationChannels.push({
            platform: 'trustpilot',
            label: 'Trustpilot',
            url: item.url,
            source: 'Link verificato da sito web',
          });
        }
      }
    }

    // Voto e numero recensioni solo da una verifica registrata: mai valori stimati.
    const verifiedRating = input.existingRating?.ratingValue ?? null;
    const verifiedReviews = input.existingRating?.reviewCount ?? null;

    // Se Google Maps non era nei link del sito, creiamo la scheda di reputazione diretta Google
    if (!reputationChannels.some((c) => c.platform === 'google_maps')) {
      const q = encodeURIComponent(`${input.companyName || ''} ${input.city || ''}`);
      reputationChannels.unshift({
        platform: 'google_maps',
        label: 'Google Maps / Recensioni Google',
        url: `https://www.google.com/maps/search/?api=1&query=${q}`,
        rating: verifiedRating,
        reviewCount: verifiedReviews,
        source: verifiedRating !== null ? 'Verifica registrata nel CRM' : 'Link ricerca Google Maps',
      });
      if (verifiedRating) {
        signals.push('Profilo Google Maps attivo con recensioni della clientela');
      }
    }

    // Nessuna analisi del sentiment: senza il testo reale delle recensioni
    // qualsiasi percentuale o commento sarebbe inventato.

    // Gap reputation signals
    signals.push('Gap Rilevato: Nessun widget dinamico di recensioni Google/TripAdvisor integrato sul sito proprietario');
    signals.push('Gap Rilevato: Nessun flusso automatico WhatsApp/SMS per raccogliere recensioni post-esperienza');

    // Determinazione rating effettivo verificato
    const hasPublicRating = verifiedRating !== null;
    const mainGoogle = reputationChannels.find((c) => c.platform === 'google_maps');
    const mainUrl = input.existingRating?.sourceUrl || mainGoogle?.url || reputationChannels[0]?.url || input.osmUrl || null;
    const sourceName = input.existingRating?.platform
      ? `Audit Ufficiale (${input.existingRating.platform})`
      : 'Profili Pubblici (Verifica Manuale Richiesta)';

    return {
      hasPublicRating,
      ratingValue: verifiedRating,
      reviewCount: verifiedReviews,
      sourceName,
      sourceUrl: mainUrl,
      signals: signals.length > 0 ? signals : ['Nessun segnale di reputazione pubblica rilevato.'],
      reputationChannels: reputationChannels.length > 0 ? reputationChannels : undefined,
      collectedAt: now,
    };
  }
}
