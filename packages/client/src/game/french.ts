/** Petites règles de typographie française pour les textes composés avec des noms. */

const VOWEL = /^[aeiouyàâäéèêëîïôöùûüœæ]/i;

/** « de » élidé devant une voyelle : « d’Arnaud », « de Bertrand », « d’Al Brétou ». */
export function de(name: string): string {
  return VOWEL.test(name) ? `d’${name}` : `de ${name}`;
}
