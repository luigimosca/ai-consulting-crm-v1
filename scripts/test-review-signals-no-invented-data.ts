import { ReviewSignalAdapter } from '../packages/ai/src';

let failed = 0;
function assert(condition: boolean, name: string) {
  console.log(`${condition ? '✅ [PASS]' : '❌ [FAIL]'} ${name}`);
  if (!condition) failed++;
}

async function main() {
  const adapter = new ReviewSignalAdapter();

  // Lead with detected review links but no verification saved in the CRM.
  const unverified = await adapter.evaluate({
    companyName: 'Todisco Pizzeria',
    city: 'Pompei',
    socialCount: 0,
    hasWebsite: true,
    hasOpeningHours: false,
    reputationLinks: [
      { platform: 'tripadvisor', url: 'https://www.tripadvisor.it/x' },
      { platform: 'google_maps', url: 'https://maps.google.com/x' },
    ],
  });
  assert(unverified.ratingValue === null, 'no rating without a saved verification (even for "Todisco")');
  assert(unverified.reviewCount === null, 'no review count without a saved verification');
  assert(unverified.hasPublicRating === false, 'hasPublicRating false');
  assert(
    (unverified.reputationChannels || []).every((c) => c.rating == null && c.reviewCount == null),
    'detected channels carry links only, no rating'
  );
  assert(unverified.sentiment === undefined, 'no invented sentiment');

  // Lead with a verification saved in the CRM.
  const verified = await adapter.evaluate({
    companyName: 'Logistica Test',
    city: 'Napoli',
    socialCount: 0,
    hasWebsite: false,
    hasOpeningHours: false,
    existingRating: { ratingValue: 4.7, reviewCount: 38, platform: 'Google Maps', sourceUrl: 'https://maps.google.com/y' },
  });
  assert(verified.ratingValue === 4.7 && verified.reviewCount === 38, 'saved verification is used as-is');
  const google = (verified.reputationChannels || []).find((c) => c.platform === 'google_maps');
  assert(google?.rating === 4.7 && google?.reviewCount === 38, 'Google channel shows the saved rating');
  assert(verified.sentiment === undefined, 'no invented sentiment with a real rating either');

  console.log(failed ? `\n${failed} failed` : '\nAll passed');
  process.exit(failed ? 1 : 0);
}
main();
