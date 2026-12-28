/**
 * Visdom och kunskapsfärdigheter i karaktärsskapande-wizarden (Eon 5).
 *
 * Valen (vilka färdigheter som blir Inkompetenta respektive får grundvärde 1) markeras på
 * kunskapsraderna i `fardighetFordelning.kunskap` (`visdomInkompetent`, `visdomGv1`).
 * Effekterna räknas alltid fram ur aktuellt Visdomsvärde och lagras aldrig, så att de följer
 * när Visdom ändras. Extra enheter bokförs som förbrukat antal (`visdomEnheter`).
 *
 * @module ccw/ccw-visdom-rules
 */

import { getVisdomEffekter, VISDOM_ALLA } from "../../visdom-helper.js";

/** Färdighetsgrupp som påverkas av Visdom. Språk räknas inte som kunskapsfärdigheter. */
export const VISDOM_FARDIGHET_GRUPP = "kunskap";

/** Nycklar i `wizardData.visdomEnheter` (förbrukade extra enheter från Visdom). */
export const VISDOM_ENHET_KEYS = Object.freeze(["kunskap", "expertiser"]);

/** @param {unknown} raw */
function heltal(raw) {
    const parsed = parseInt(String(raw ?? "").trim(), 10);
    return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Wizardens Visdomsvärde (grund + bonus).
 * @param {object} draft
 * @returns {number}
 */
export function getWizardVisdomVarde(draft) {
    const rad = draft?.harledd?.visdom ?? {};
    return heltal(rad.grund) + heltal(rad.bonus);
}

/**
 * @param {object} draft
 * @returns {ReturnType<typeof getVisdomEffekter>}
 */
export function getWizardVisdomEffekter(draft) {
    return getVisdomEffekter(getWizardVisdomVarde(draft));
}

/**
 * Effektiva Visdom-flaggor för en kunskapsrad: radens egna val, eller "Samtliga" vid Visdom 4 respektive 18+.
 * Ger inga effekter om Visdom inte är ifyllt (under 4).
 * @param {object} row rad i `fardighetFordelning.kunskap`
 * @param {ReturnType<typeof getVisdomEffekter>} effekter
 * @returns {{ visdomInkompetent: boolean, visdomGv1: boolean }}
 */
export function getKunskapRadVisdomFlaggor(row, effekter) {
    if (!effekter?.giltig) return { visdomInkompetent: false, visdomGv1: false };
    return {
        visdomInkompetent: effekter.inkompetenser === VISDOM_ALLA || row?.visdomInkompetent === true,
        visdomGv1: effekter.grundvarde1 === VISDOM_ALLA || row?.visdomGv1 === true
    };
}

/**
 * Förbrukade extra enheter från Visdom (aldrig negativt).
 * @param {object} draft
 * @param {string} key {@link VISDOM_ENHET_KEYS}
 * @returns {number}
 */
export function getVisdomEnheterForbrukat(draft, key) {
    return Math.max(0, heltal(draft?.visdomEnheter?.[key]));
}

/**
 * @param {number|string} ger
 * @param {number} utsatt
 * @returns {"ok"|"under"|"over"}
 */
function jamforStatus(ger, utsatt) {
    if (ger === VISDOM_ALLA) return "ok";
    if (utsatt > ger) return "over";
    if (utsatt < ger) return "under";
    return "ok";
}

/**
 * Antal kunskapsfärdigheter (embedded) på aktören.
 * @param {Actor|null|undefined} actor
 * @returns {number|undefined} undefined om aktören saknas
 */
export function raknaKunskapsfardigheter(actor) {
    if (!actor?.items) return undefined;
    let antal = 0;
    for (const itemDoc of actor.items) {
        if (itemDoc.type === "Färdighet" && (itemDoc.system?.grupp ?? "").toString() === VISDOM_FARDIGHET_GRUPP) antal += 1;
    }
    return antal;
}

/**
 * Analys av kunskapsraderna mot Visdomstabellen: utsatta val, vilka rader som ligger över gränsen m.m.
 * Rader utan vald färdighet räknas inte.
 * @param {object} draft
 * @param {{ antalKunskapsfardigheter?: number }} [opts] begränsar kravet på Grundvärde 1 till antalet
 *   kunskapsfärdigheter som har grundvärde 0 (om fler redan har grundvärde går kravet inte att uppfylla)
 */
export function analyseraVisdomVal(draft, opts = {}) {
    const effekter = getWizardVisdomEffekter(draft);
    const rader = Array.isArray(draft?.fardighetFordelning?.[VISDOM_FARDIGHET_GRUPP])
        ? draft.fardighetFordelning[VISDOM_FARDIGHET_GRUPP]
        : [];
    const inkAlla = effekter.giltig && effekter.inkompetenser === VISDOM_ALLA;
    const gv1Alla = effekter.giltig && effekter.grundvarde1 === VISDOM_ALLA;
    const inkGer = effekter.giltig ? effekter.inkompetenser : 0;
    const gv1Ger = effekter.giltig ? effekter.grundvarde1 : 0;

    /** @type {Map<number, { overInk: boolean, overGv1: boolean, gv1Valbar: boolean, gv1Ogiltig: boolean, overlapp: boolean }>} */
    const radInfo = new Map();
    let utsattInk = 0;
    let utsattGv1 = 0;
    rader.forEach((row, index) => {
        const harFardighet = (row?.itemId ?? "").toString().trim() !== "";
        const gv1Valbar = heltal(row?.grundvarde) === 0;
        const info = { overInk: false, overGv1: false, gv1Valbar, gv1Ogiltig: false, overlapp: false };
        if (harFardighet && row?.visdomInkompetent === true) {
            utsattInk += 1;
            if (effekter.giltig && !inkAlla && utsattInk > inkGer) info.overInk = true;
        }
        if (harFardighet && row?.visdomGv1 === true) {
            utsattGv1 += 1;
            if (effekter.giltig && !gv1Alla && utsattGv1 > gv1Ger) info.overGv1 = true;
            if (!gv1Valbar && !gv1Alla) info.gv1Ogiltig = true;
        }
        if (
            harFardighet &&
            effekter.giltig &&
            !inkAlla &&
            !gv1Alla &&
            row?.visdomInkompetent === true &&
            row?.visdomGv1 === true
        ) {
            info.overlapp = true;
        }
        radInfo.set(index, info);
    });

    /* Krav på antal Grundvärde 1: Visdoms antal, men högst antalet kunskapsfärdigheter med grundvärde 0. */
    const raderMedGrundvarde = new Set(
        rader
            .filter((row) => (row?.itemId ?? "").toString().trim() !== "" && heltal(row?.grundvarde) > 0)
            .map((row) => row.itemId)
    ).size;
    const antalKunskap = Number(opts.antalKunskapsfardigheter);
    const gv1Krav =
        effekter.giltig && !gv1Alla && Number.isFinite(antalKunskap)
            ? Math.min(gv1Ger, Math.max(0, antalKunskap - raderMedGrundvarde))
            : gv1Ger;

    const kunskapForbrukat = getVisdomEnheterForbrukat(draft, "kunskap");
    const expertiserForbrukat = getVisdomEnheterForbrukat(draft, "expertiser");

    return {
        effekter,
        inkAlla,
        gv1Alla,
        inkGer,
        gv1Ger,
        utsattInk,
        utsattGv1,
        inkStatus: effekter.giltig ? jamforStatus(inkGer, utsattInk) : "ok",
        gv1Krav,
        gv1Status: !effekter.giltig
            ? "ok"
            : utsattGv1 > gv1Ger && !gv1Alla
              ? "over"
              : jamforStatus(gv1Krav, utsattGv1) === "under"
                ? "under"
                : "ok",
        kunskapsenheter: {
            ger: effekter.extraKunskapsenheter,
            forbrukat: kunskapForbrukat,
            kvar: effekter.extraKunskapsenheter - kunskapForbrukat,
            status: kunskapForbrukat > effekter.extraKunskapsenheter ? "over" : "ok"
        },
        expertisenheter: {
            ger: effekter.extraExpertisenheter,
            forbrukat: expertiserForbrukat,
            kvar: effekter.extraExpertisenheter - expertiserForbrukat,
            status: expertiserForbrukat > effekter.extraExpertisenheter ? "over" : "ok"
        },
        radInfo,
        harOverlapp: [...radInfo.values()].some((info) => info.overlapp),
        harGv1Ogiltig: [...radInfo.values()].some((info) => info.gv1Ogiltig)
    };
}

/**
 * Meddelanden (blockerande fel och varningar) för Visdomsvalen, redan översatta.
 * @param {ReturnType<typeof analyseraVisdomVal>} analys
 * @returns {{ fel: string[], varningar: string[] }}
 */
export function buildVisdomMeddelanden(analys) {
    const fel = [];
    const varningar = [];
    if (!analys.effekter.giltig) return { fel, varningar };
    const format = (key, data = {}) => game.i18n.format(key, data);
    if (analys.inkStatus === "over") {
        fel.push(format("eon.wizard.visdom.felInkOver", { ger: analys.inkGer, utsatt: analys.utsattInk }));
    } else if (analys.inkStatus === "under") {
        fel.push(format("eon.wizard.visdom.felInkUnder", { ger: analys.inkGer, utsatt: analys.utsattInk }));
    }
    if (analys.gv1Status === "over") {
        fel.push(format("eon.wizard.visdom.felGv1Over", { ger: analys.gv1Ger, utsatt: analys.utsattGv1 }));
    } else if (analys.gv1Status === "under") {
        fel.push(format("eon.wizard.visdom.felGv1Under", { ger: analys.gv1Krav, utsatt: analys.utsattGv1 }));
    }
    if (analys.kunskapsenheter.status === "over") {
        varningar.push(
            format("eon.wizard.visdom.varnEnheterOver", {
                namn: game.i18n.localize("eon.wizard.visdom.extraKunskapsenheter"),
                ger: analys.kunskapsenheter.ger,
                forbrukat: analys.kunskapsenheter.forbrukat
            })
        );
    }
    if (analys.expertisenheter.status === "over") {
        varningar.push(
            format("eon.wizard.visdom.varnEnheterOver", {
                namn: game.i18n.localize("eon.wizard.visdom.extraExpertisenheter"),
                ger: analys.expertisenheter.ger,
                forbrukat: analys.expertisenheter.forbrukat
            })
        );
    }
    if (analys.harOverlapp) varningar.push(game.i18n.localize("eon.wizard.visdom.varnOverlapp"));
    if (analys.harGv1Ogiltig) varningar.push(game.i18n.localize("eon.wizard.visdom.varnGv1Ogiltig"));
    return { fel, varningar };
}

/** @param {"ok"|"under"|"over"} status */
function statusIkon(status) {
    return status === "ok" ? "fa-check" : "fa-triangle-exclamation";
}

/**
 * Template-kontext för Visdomssegmentet överst på flik 9.
 * @param {object} draft
 * @param {ReturnType<typeof analyseraVisdomVal>} [analysIn]
 */
export function buildVisdomSegment(draft, analysIn) {
    const analys = analysIn ?? analyseraVisdomVal(draft);
    const { effekter } = analys;
    const samtliga = game.i18n.localize("eon.wizard.visdom.samtliga");
    const visaInkRad = effekter.giltig && (analys.inkAlla || analys.inkGer > 0 || analys.utsattInk > 0);
    const visaGv1Rad = effekter.giltig && (analys.gv1Alla || analys.gv1Ger > 0 || analys.utsattGv1 > 0);
    const visaKunskapsenheter =
        effekter.giltig && (analys.kunskapsenheter.ger > 0 || analys.kunskapsenheter.forbrukat > 0);
    const visaExpertisenheter =
        effekter.giltig && (analys.expertisenheter.ger > 0 || analys.expertisenheter.forbrukat > 0);
    const { fel, varningar } = buildVisdomMeddelanden(analys);
    return {
        visdom: effekter.visdom,
        giltig: effekter.giltig,
        visaInkRad,
        visaGv1Rad,
        visaKunskapsenheter,
        visaExpertisenheter,
        ingaEffekter: effekter.giltig && !visaInkRad && !visaGv1Rad && !visaKunskapsenheter && !visaExpertisenheter,
        visaMarkeringHint: (visaInkRad && !analys.inkAlla) || (visaGv1Rad && !analys.gv1Alla),
        ink: {
            ger: analys.inkAlla ? samtliga : String(analys.inkGer),
            utsatt: analys.inkAlla ? samtliga : String(analys.utsattInk),
            status: analys.inkStatus,
            ikon: statusIkon(analys.inkStatus)
        },
        gv1: {
            ger: analys.gv1Alla ? samtliga : String(analys.gv1Ger),
            utsatt: analys.gv1Alla ? samtliga : String(analys.utsattGv1),
            status: analys.gv1Status,
            ikon: statusIkon(analys.gv1Status)
        },
        kunskapsenheter: { ...analys.kunskapsenheter, ikon: statusIkon(analys.kunskapsenheter.status) },
        expertisenheter: { ...analys.expertisenheter, ikon: statusIkon(analys.expertisenheter.status) },
        fel,
        varningar
    };
}

/**
 * Validering vid Slutför. Blockerar vid för många val, för få Inkompetenser eller för få Grundvärde 1.
 * @param {object} draft
 * @param {{ antalKunskapsfardigheter?: number }} [opts] se {@link analyseraVisdomVal}
 * @returns {{ ok: boolean, message?: string, varningar: string[] }}
 */
export function validateVisdomForFinish(draft, opts = {}) {
    const { fel, varningar } = buildVisdomMeddelanden(analyseraVisdomVal(draft, opts));
    if (fel.length) return { ok: false, message: fel.join(" "), varningar };
    return { ok: true, varningar };
}
