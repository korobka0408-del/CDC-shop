export const STUDIO_ADDRESS = 'м. Черкаси, вул. Благовісна, 370';

const DEFAULT_DESTINATION = 'вулиця Благовісна, 370, Черкаси, Черкаська область, 18000';

/**
 * Builds an official Google Maps Directions URL (dir/?api=1)
 * that zooms directly to the building and opens route planning.
 */
export function buildGoogleMapsUrl(address?: string): string {
  const clean = (address || '').trim();
  const destination =
    !clean || /благовісна,\s*370/i.test(clean)
      ? DEFAULT_DESTINATION
      : clean;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`;
}
