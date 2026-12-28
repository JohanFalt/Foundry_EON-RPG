/**
 * Eon 5: Visdom och kunskapsfärdigheter (Rollpersonen kap. 8, s. 168).
 *
 * Visdom omvandlas aldrig till tärningar. Det slutliga värdet styr i stället antal Inkompetenser,
 * antal kunskapsfärdigheter med grundvärde 1, extra enheter och kostnaden för ny kunskap i spel.
 * Används av karaktärsskapande-wizarden och av rollformuläret (kostnad ny kunskap).
 *
 * @module visdom-helper
 */

/** Markerar "Samtliga" i tabellen (Inkompetenser vid 4, Grundvärde 1 från 18). */
export const VISDOM_ALLA = "alla";

/** Lägsta giltiga attributvärde. */
export const VISDOM_MIN = 4;

/**
 * Tabellen "Visdom och kunskapsfärdigheter", Visdom 4–24. Över 24: se {@link getVisdomEffekter}.
 * @type {ReadonlyArray<Readonly<{ visdom: number, inkompetenser: number|string, grundvarde1: number|string,
 *   extraKunskapsenheter: number, extraExpertisenheter: number, kostnadNyKunskap: number }>>}
 */
export const VISDOM_TABELL = Object.freeze(
    [
        [4, VISDOM_ALLA, 0, 0, 0, 10],
        [5, 10, 0, 0, 0, 10],
        [6, 9, 0, 0, 0, 8],
        [7, 6, 0, 0, 0, 8],
        [8, 5, 0, 0, 0, 6],
        [9, 3, 1, 0, 0, 6],
        [10, 2, 2, 0, 0, 5],
        [11, 0, 3, 0, 0, 5],
        [12, 0, 4, 0, 0, 4],
        [13, 0, 6, 0, 0, 4],
        [14, 0, 8, 0, 0, 4],
        [15, 0, 9, 0, 2, 4],
        [16, 0, 10, 0, 2, 3],
        [17, 0, 11, 0, 4, 3],
        [18, 0, VISDOM_ALLA, 0, 4, 3],
        [19, 0, VISDOM_ALLA, 1, 6, 3],
        [20, 0, VISDOM_ALLA, 1, 8, 2],
        [21, 0, VISDOM_ALLA, 2, 10, 2],
        [22, 0, VISDOM_ALLA, 3, 12, 2],
        [23, 0, VISDOM_ALLA, 4, 14, 2],
        [24, 0, VISDOM_ALLA, 5, 16, 2]
    ].map(([visdom, inkompetenser, grundvarde1, extraKunskapsenheter, extraExpertisenheter, kostnadNyKunskap]) =>
        Object.freeze({ visdom, inkompetenser, grundvarde1, extraKunskapsenheter, extraExpertisenheter, kostnadNyKunskap })
    )
);

/**
 * Effekter av ett Visdomsvärde.
 * Värde under 4 (eller ej ifyllt) ger `giltig: false` och inga effekter: attributet är då inte satt ännu.
 * Över 24: +1 extra kunskapsenhet och +2 extra expertisenheter per steg, övrigt som vid 24.
 * @param {unknown} visdomRaw
 * @returns {{ visdom: number, giltig: boolean, inkompetenser: number|string, grundvarde1: number|string,
 *   extraKunskapsenheter: number, extraExpertisenheter: number, kostnadNyKunskap: number|null }}
 */
export function getVisdomEffekter(visdomRaw) {
    const visdom = Math.floor(Number(visdomRaw));
    if (!Number.isFinite(visdom) || visdom < VISDOM_MIN) {
        return {
            visdom: Number.isFinite(visdom) ? visdom : 0,
            giltig: false,
            inkompetenser: 0,
            grundvarde1: 0,
            extraKunskapsenheter: 0,
            extraExpertisenheter: 0,
            kostnadNyKunskap: null
        };
    }
    const sistaRad = VISDOM_TABELL[VISDOM_TABELL.length - 1];
    if (visdom <= sistaRad.visdom) {
        const rad = VISDOM_TABELL[visdom - VISDOM_MIN];
        return { ...rad, giltig: true };
    }
    const stegOver = visdom - sistaRad.visdom;
    return {
        ...sistaRad,
        visdom,
        giltig: true,
        extraKunskapsenheter: sistaRad.extraKunskapsenheter + stegOver,
        extraExpertisenheter: sistaRad.extraExpertisenheter + 2 * stegOver
    };
}
