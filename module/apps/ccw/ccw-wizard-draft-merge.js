/**
 * Merge av actor.flags med standardutkast för karaktärsskapande-wizarden.
 * @module ccw/ccw-wizard-draft-merge
 */

import {
    EON_CCW_FLAG_SCOPE,
    HARLEDDA_KEYS,
    ENHETER_KEYS,
    HANDELSE_SIDEBAR_SLAG_KEYS,
    UTRUSTNING_PKT_KEYS,
    ENHETER_FARDIGHET_GRUPP_KEYS,
    WIZARD_OVRIGA_ENHET_KEYS,
    CCW_WIZARD_CREATED_FARDIGHET_ROW,
    CCW_WIZARD_CREATED_SPRAK_ROW,
    ARKETYP_UTRUSTNING_KEYS
} from "./ccw-constants-keys.js";
import { defaultWizardData, emptySprakFordelningRow, emptyKaraktarsdragRow } from "./ccw-wizard-draft-defaults.js";
import {
    clampWizardFieldToNonNegativeIntStr,
    clampWizardFardighetGrundTvardeStr,
    clampWizardFardighetPoangStr,
    defaultWizardFardighetGrundForCcwDraft,
    applyMystikOmstoptFornimmaFardighetRows,
    emptyFardighetFordelningRow,
    resolveWizardFardighetRadStatus,
    clampWizardFardighetPoangToCap
} from "./ccw-fardighet-rules.js";
import {
    VISDOM_FARDIGHET_GRUPP,
    VISDOM_ENHET_KEYS,
    getWizardVisdomEffekter,
    getKunskapRadVisdomFlaggor
} from "./ccw-visdom-rules.js";

/**
 * Merge persisted flags with defaults (djup merge).
 * @param {Actor} actor
 */
export function getMergedWizardData(actor) {
    const fromFlags = actor.flags?.[EON_CCW_FLAG_SCOPE]?.wizardData ?? {};
    const merged = foundry.utils.mergeObject(defaultWizardData(), fromFlags, { inplace: false, recursive: true });
    for (const key of HARLEDDA_KEYS) {
        const row = merged.harledd?.[key];
        if (row) {
            if (row.grund === "" || row.grund === null || row.grund === undefined) {
                row.grund = "0";
            }
            if (row.bonus === "" || row.bonus === null || row.bonus === undefined) {
                row.bonus = "0";
            }
        }
    }
    const avtrubbningUtkast = merged.avtrubbning ?? {};
    for (const avtrubbningKey of ["valfriKategori", "utsatthet", "vald", "overnaturligt"]) {
        const faltVarde = avtrubbningUtkast[avtrubbningKey];
        if (faltVarde === "" || faltVarde === null || faltVarde === undefined) avtrubbningUtkast[avtrubbningKey] = "0";
    }
    merged.avtrubbning = avtrubbningUtkast;
    const extraAttributPoangRaw = merged.extraAttributPoang;
    if (extraAttributPoangRaw === "" || extraAttributPoangRaw === null || extraAttributPoangRaw === undefined) {
        merged.extraAttributPoang = "0";
    }
    if (!Array.isArray(merged.doktrinRader)) merged.doktrinRader = [];

    if (!Array.isArray(merged.sprakFordelning)) merged.sprakFordelning = [];
    if (merged.startSprakKanskriva == null || typeof merged.startSprakKanskriva !== "object") merged.startSprakKanskriva = {};
    if (!Array.isArray(merged.kretsarRader)) merged.kretsarRader = [];
    if (!Array.isArray(merged.foljeslagareRader)) merged.foljeslagareRader = [];
    if (!Array.isArray(merged.karaktarsdrag)) merged.karaktarsdrag = [];
    merged.karaktarsdrag = merged.karaktarsdrag.map((row) => {
        if (!row || typeof row !== "object") return { ...emptyKaraktarsdragRow() };
        return {
            namn: (row.namn ?? "").toString().trim(),
            niva1: (row.niva1 ?? "").toString().trim(),
            niva2: (row.niva2 ?? "").toString().trim(),
            niva3: (row.niva3 ?? "").toString().trim(),
            last: Boolean(row.last),
            svaghet: Boolean(row.svaghet),
            tvivel: Boolean(row.tvivel),
            storning: Boolean(row.storning)
        };
    });
    while (merged.karaktarsdrag.length < 2) {
        merged.karaktarsdrag.push({ ...emptyKaraktarsdragRow() });
    }
    const legacySprakKontakter = merged.sprakKontakter;
    if (Array.isArray(legacySprakKontakter) && legacySprakKontakter.length) {
        const hasNewKontakter =
            (merged.kretsarRader?.length ?? 0) > 0 || (merged.foljeslagareRader?.length ?? 0) > 0;
        if (!hasNewKontakter) {
            for (const r of legacySprakKontakter) {
                if (!r || typeof r !== "object") continue;
                const typ = (r.typ ?? "").toString().toLowerCase();
                const row = {
                    namn: (r.namn ?? "").toString(),
                    anteckning: (r.anteckning ?? "").toString()
                };
                if (typ.includes("krets")) merged.kretsarRader.push(row);
                else merged.foljeslagareRader.push(row);
            }
        }
        delete merged.sprakKontakter;
    }
    {
        const seenUuid = new Set();
        merged.sprakFordelning = merged.sprakFordelning.map((row) => {
            if (!row || typeof row !== "object") return { ...emptySprakFordelningRow() };
            let itemId = (row.itemId ?? "").toString().trim();
            if (itemId && seenUuid.has(itemId)) itemId = "";
            if (itemId) seenUuid.add(itemId);
            return {
                itemId,
                compendiumUuid: (row.compendiumUuid ?? "").toString().trim(),
                grundvarde: clampWizardFardighetGrundTvardeStr(row.grundvarde),
                poang: clampWizardFardighetPoangStr(row.poang, false),
                talang: false,
                inkompetent: false,
                blockering: false,
                kanskriva: row.kanskriva === true,
                [CCW_WIZARD_CREATED_SPRAK_ROW]: row[CCW_WIZARD_CREATED_SPRAK_ROW] === true
            };
        });
    }

    if (!merged.enheter) merged.enheter = {};
    for (const key of ENHETER_KEYS) {
        merged.enheter[key] = clampWizardFieldToNonNegativeIntStr(merged.enheter[key]);
    }
    if (!merged.handelseSlag) merged.handelseSlag = {};
    for (const key of HANDELSE_SIDEBAR_SLAG_KEYS) {
        merged.handelseSlag[key] = clampWizardFieldToNonNegativeIntStr(merged.handelseSlag[key]);
    }
    if (!merged.utrustningPaket) merged.utrustningPaket = {};
    for (const key of UTRUSTNING_PKT_KEYS) {
        const paketVarde = merged.utrustningPaket[key];
        if (paketVarde === "" || paketVarde === null || paketVarde === undefined) merged.utrustningPaket[key] = "0";
    }
    if (!Array.isArray(merged.externFolkslagEgenskaper)) merged.externFolkslagEgenskaper = [];

    if (!merged.arketypUtrustning || typeof merged.arketypUtrustning !== "object") merged.arketypUtrustning = {};
    for (const key of ARKETYP_UTRUSTNING_KEYS) {
        const autVarde = merged.arketypUtrustning[key];
        if (autVarde === "" || autVarde === null || autVarde === undefined) merged.arketypUtrustning[key] = "0";
    }
    const mystikAntalRaw = merged.mystikAntal;
    if (mystikAntalRaw === "" || mystikAntalRaw === null || mystikAntalRaw === undefined) merged.mystikAntal = "0";

    if (!merged.fardighetFordelning || typeof merged.fardighetFordelning !== "object") {
        merged.fardighetFordelning = {};
    }
    if (actor) applyMystikOmstoptFornimmaFardighetRows(actor, merged);
    if (!merged.visdomEnheter || typeof merged.visdomEnheter !== "object") merged.visdomEnheter = {};
    for (const visdomEnhetKey of VISDOM_ENHET_KEYS) {
        merged.visdomEnheter[visdomEnhetKey] = clampWizardFieldToNonNegativeIntStr(merged.visdomEnheter[visdomEnhetKey]);
    }
    const visdomEffekter = getWizardVisdomEffekter(merged);
    for (const key of ENHETER_FARDIGHET_GRUPP_KEYS) {
        const arr = merged.fardighetFordelning[key];
        if (!Array.isArray(arr)) {
            merged.fardighetFordelning[key] = [];
            continue;
        }
        const seenMergeIds = new Set();
        const arrDedup = arr.map((row) => {
            if (!row || typeof row !== "object") return row;
            const rawId = (row.itemId ?? "").toString().trim();
            if (!rawId) return row;
            if (seenMergeIds.has(rawId)) return { ...row, itemId: "" };
            seenMergeIds.add(rawId);
            return row;
        });
        merged.fardighetFordelning[key] = arrDedup.map((row) => {
            if (!row || typeof row !== "object") return { ...emptyFardighetFordelningRow() };
            const itemId = (row.itemId ?? "").toString().trim();
            const ccwCreated = !!row[CCW_WIZARD_CREATED_FARDIGHET_ROW];
            if (WIZARD_OVRIGA_ENHET_KEYS.includes(key)) {
                /* Förmågor kan inte ha Talang (Rollpersonen kap. 8–9). */
                const talangOvrig = key !== "fFormagor" && !!row.talang;
                const inkompetentOvrig = !!row.inkompetent;
                const blockeringOvrig = !!row.blockering;
                const radStatusOvrig = resolveWizardFardighetRadStatus({
                    talang: talangOvrig,
                    inkompetent: inkompetentOvrig,
                    blockering: blockeringOvrig,
                    grundvardeRaw: "0"
                });
                const mergedOvrigRow = {
                    itemId,
                    grundvarde: "0",
                    poang: String(clampWizardFardighetPoangToCap(row.poang, radStatusOvrig.poangCap)),
                    talang: talangOvrig,
                    inkompetent: inkompetentOvrig,
                    blockering: blockeringOvrig,
                    [CCW_WIZARD_CREATED_FARDIGHET_ROW]: ccwCreated
                };
                if (ccwCreated) mergedOvrigRow.namn = (row.namn ?? "").toString();
                return mergedOvrigRow;
            }
            const itemDoc = itemId && actor?.items?.get ? actor.items.get(itemId) : null;
            const defaultGrundvarde = defaultWizardFardighetGrundForCcwDraft(
                actor,
                itemDoc,
                key,
                merged.mystikOmstopt === true
            );
            const hasStoredGrund =
                row.grundvarde !== undefined &&
                row.grundvarde !== null &&
                String(row.grundvarde).trim() !== "";
            const inkompetent = !!row.inkompetent;
            const blockering = !!row.blockering;
            const talang = !!row.talang;
            const grundRaw = hasStoredGrund ? row.grundvarde : defaultGrundvarde;
            const arKunskap = key === VISDOM_FARDIGHET_GRUPP;
            const visdomInkompetent = arKunskap && row.visdomInkompetent === true;
            const visdomGv1 = arKunskap && row.visdomGv1 === true;
            const radStatus = resolveWizardFardighetRadStatus({
                talang,
                inkompetent,
                blockering,
                ...(arKunskap ? getKunskapRadVisdomFlaggor({ visdomInkompetent, visdomGv1 }, visdomEffekter) : {}),
                grundvardeRaw: grundRaw
            });
            const mergedRow = {
                itemId,
                grundvarde: String(radStatus.grundvardeBas),
                poang: String(clampWizardFardighetPoangToCap(row.poang, radStatus.poangCap)),
                talang,
                inkompetent,
                blockering,
                [CCW_WIZARD_CREATED_FARDIGHET_ROW]: ccwCreated
            };
            if (arKunskap) {
                mergedRow.visdomInkompetent = visdomInkompetent;
                mergedRow.visdomGv1 = visdomGv1;
            }
            if (ccwCreated && key === "mystik") mergedRow.namn = (row.namn ?? "").toString();
            return mergedRow;
        });
    }
    if (merged.fardighetFordelning) {
        delete merged.fardighetFordelning.sprak;
        delete merged.fardighetFordelning.valfria;
    }

    const allowedVapenarm = new Set(["", "hoger", "vanster", "annat"]);
    let vapenarmVal = (merged.vapenarm ?? "").toString().trim();
    if (!vapenarmVal && actor?.system?.strid?.vapenarm) {
        const franActor = (actor.system.strid.vapenarm ?? "").toString().trim();
        if (allowedVapenarm.has(franActor) && franActor !== "") vapenarmVal = franActor;
    }
    merged.vapenarm = allowedVapenarm.has(vapenarmVal) ? vapenarmVal : "";

    if (actor?.system?.bakgrund) {
        const konFranUtkast = (merged.kon ?? "").toString().trim();
        const konFranActor = (actor.system.bakgrund.kon ?? "").toString().trim();
        if (!konFranUtkast && konFranActor) merged.kon = konFranActor;
    }

    return merged;
}

/**
 * @param {Actor} actor
 * @param {object} partial Deep partial wizardData
 */
export async function persistWizardData(actor, partial) {
    const current = getMergedWizardData(actor);
    const next = foundry.utils.mergeObject(current, partial, { inplace: false, recursive: true });
    delete next.helperForm;
    const deepEq = foundry.utils.isDeepEqual;
    if (typeof deepEq === "function" && deepEq(current, next)) {
        return;
    }
    await actor.setFlag(EON_CCW_FLAG_SCOPE, "wizardData", next);
}