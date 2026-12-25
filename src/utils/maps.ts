export const STUDIO_ADDRESS = 'м. Черкаси, вул. Благовісна, 370';

const DEFAULT_MAPS_QUERY = 'Черкаси, вулиця Благовісна, 370, Car Dream Custom';

/**
 * Builds a Google Maps Search URL pointing to the studio / pickup address.
 */
export function buildGoogleMapsUrl(address?: string): string {
  const clean = (address || '').trim();
  const query =
    !clean || /благовісна,\s*370/i.test(clean)
      ? DEFAULT_MAPS_QUERY
      : /car dream custom/i.test(clean)
        ? clean
        : `${clean}, Car Dream Custom`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}
