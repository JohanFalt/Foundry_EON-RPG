/**
 * Slutför karaktärsskapande: validering och skrivning till actor.
 * @module ccw/ccw-wizard-finish
 */

import CreateHelper from "../../create-helper.js";
import ItemHelper from "../../item-helper.js";
import CalculateHelper from "../../calculate-helper.js";
import {
    buildBakgrundFolkslagString,
    validateValfriaEgenskaperForFinish,
    partitionFolkslagEgenskaper,
    loadFolkslag5Doc,
    resolveStartsprakRows,
    SPRAK5_PACK,
    CCW_EGENSKAP_SOURCE_UUID_FLAG,
    CCW_FOLKSLAG_MANAGED_FLAG
} from "../folkslag-wizard-helper.js";
import {
    EON_CCW_FLAG_SCOPE,
    HARLEDDA_KEYS,
    ENHETER_FARDIGHET_GRUPP_KEYS,
    WIZARD_OVRIGA_ENHET_KEYS,
    CCW_WIZARD_CREATED_FARDIGHET_ROW
} from "./ccw-constants-keys.js";
import { defaultWizardData } from "./ccw-wizard-draft-defaults.js";
import {
    attributVardeTillHarleddT6Attribut,
    wizardFardighetItemMatchesWizardKey,
    fardighetsvardeToTvardeBonus,
    defaultWizardFardighetGrundFardighetsvarde,
    resolveWizardFardighetRadStatus,
    clampWizardFardighetPoangToCap,
    tvardeBonusToFardighetsvarde,
    wizardEnhetKeyToFardighetItemGrupp,
    buildWizardOvrigFardighetItemData,
    buildWizardMystikFardighetItemData,
    normaliseraItemNamnForJamforelse,
    hittaEmbeddedItemPaNamn
} from "./ccw-fardighet-rules.js";
import { VISDOM_FARDIGHET_GRUPP, getWizardVisdomEffekter, getKunskapRadVisdomFlaggor } from "./ccw-visdom-rules.js";

/**
 * @param {string} valueString
 * @returns {number}
 */
function parseIntSafe(valueString) {
    const parsed = parseInt(String(valueString).trim(), 10);
    return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Kopiera `Folkslag5.system.attribut` till utkastets harledd.grund (G-fälten i översikt och grundegenskapsflik).
 * @param {Item} primaryDoc
 * @param {object} mergedDraft
 */
export function applyPrimaryFolkslagAttributToMergedDraft(primaryDoc, mergedDraft) {
    const folkslagAttribut = primaryDoc?.system?.attribut ?? {};
    for (const key of HARLEDDA_KEYS) {
        const rawVarde = folkslagAttribut[key];
        if (rawVarde !== undefined && rawVarde !== null && mergedDraft.harledd?.[key]) {
            mergedDraft.harledd[key].grund = String(rawVarde);
        }
    }
}

/**
 * Validering av valfria egenskaper inför Slutför.
 * @param {object} mergedDraft
 * @returns {Promise<{ ok: boolean, message?: string }>}
 */
export async function validateFolkslagWizardForFinish(mergedDraft) {
    if (!(mergedDraft.folkslag ?? "").toString().trim()) return { ok: true };
    const primarDoc = await loadFolkslag5Doc(mergedDraft.folkslag);
    if (!primarDoc) return { ok: true };
    const kulturDoc = mergedDraft.harKulturfolkslag ? await loadFolkslag5Doc(mergedDraft.kulturfolkslag) : null;
    const { valfriaPoolRefs } = partitionFolkslagEgenskaper(
        primarDoc,
        kulturDoc,
        !!(mergedDraft.harKulturfolkslag && kulturDoc)
    );
    return validateValfriaEgenskaperForFinish(mergedDraft, valfriaPoolRefs);
}

/**
 * Idempotent: skapar alla Eon 5-färdigheter och obeväpnat närstridsvapen om de saknas.
 * Används under pågående karaktärsskapande så att rollformuläret har items innan wizarden är klar,
 * och vid slutför utan att skapa dubbletter.
 * @param {Actor} actor
 */
export async function ensureRollperson5StartingItems(actor) {
    if (!actor || actor.type !== "Rollperson5") return;
    const version = game.system.version;

    const hasFardighet = actor.items?.some((item) => item.type === "Färdighet");
    if (!hasFardighet) {
        await CreateHelper.SkapaFardigheter(actor, CONFIG.EON, version);
    }

    const hasObevapnad = actor.items?.some(
        (item) =>
            item.type === "Närstridsvapen" &&
            item.system?.grupp == "slagsmal" &&
            item.system?.mall == "obevapnad"
    );
    if (!hasObevapnad) {
        const doc = await ItemHelper.findNarstridsvapen5InCompendium({
            grupp: "slagsmal",
            mall: "obevapnad"
        });
        if (doc) {
            const itemData = doc.toObject();
            delete itemData._id;
            await actor.createEmbeddedDocuments("Item", [itemData]);
        } else {
            console.warn(
                "[eon-rpg] ensureRollperson5StartingItems: inget närstridsvapen (slagsmal/obevapnad) i eon-rpg.narstridsvapen5"
            );
        }
    }
}

/**
 * Bygg `system.egenskap.karaktärsdrag` (Eon 5) från wizardrader; helt tomma rader utelämnas.
 * Markeringarna sparas som 0/1, och Svaghet i fältet `svarighet`, som på rollformuläret.
 * Regel: [RB s. 56 Låsningar, Svagheter och Störningar], [RB s. 148 Tvivel]
 * @param {Array<{ namn?: string, niva1?: string, niva2?: string, niva3?: string, last?: boolean, svaghet?: boolean, tvivel?: boolean, storning?: boolean }>} rows
 * @returns {object[]}
 */
function buildEon5KaraktarsdragFromWizardRows(rows) {
    const out = [];
    const emptyDrag = () => ({
        namn: "",
        niva1: { vald: 0, text: "" },
        niva2: { vald: 0, text: "" },
        niva3: { vald: 0, text: "" },
        last: 0,
        svarighet: 0,
        tvivel: 0,
        storning: 0
    });
    for (const row of rows) {
        if (!row || typeof row !== "object") continue;
        const namn = (row.namn ?? "").toString().trim();
        const niva1Text = (row.niva1 ?? "").toString().trim();
        const niva2Text = (row.niva2 ?? "").toString().trim();
        const niva3Text = (row.niva3 ?? "").toString().trim();
        const harMarkering = Boolean(row.last || row.svaghet || row.tvivel || row.storning);
        if (!namn && !niva1Text && !niva2Text && !niva3Text && !harMarkering) continue;
        const karaktarsdrag = emptyDrag();
        karaktarsdrag.namn = namn;
        karaktarsdrag.niva1.text = niva1Text;
        karaktarsdrag.niva2.text = niva2Text;
        karaktarsdrag.niva3.text = niva3Text;
        karaktarsdrag.last = row.last ? 1 : 0;
        karaktarsdrag.svarighet = row.svaghet ? 1 : 0;
        karaktarsdrag.tvivel = row.tvivel ? 1 : 0;
        karaktarsdrag.storning = row.storning ? 1 : 0;
        out.push(karaktarsdrag);
    }
    return out;
}

/**
 * Fas 1: kräv rollpersonsnamn.
 * @param {Actor} actor
 */
/**
 * @param {Actor} actor
 * @param {object | null} [wizardDraft] Om satt: använd `rollpersonNamn` som primär källa för namnkrav.
 */
export function validateFas1Finish(actor, wizardDraft = null) {
    const fromDraft =
        wizardDraft && typeof wizardDraft === "object"
            ? (wizardDraft.rollpersonNamn ?? "").toString().trim()
            : "";
    const fromActor = (actor?.name ?? "").toString().trim();
    const name = fromDraft || fromActor;
    if (!name) {
        return { ok: false, message: game.i18n.localize("eon.wizard.errorNamnKravs") };
    }
    return { ok: true };
}

/**
 * Slutför skapande: grundsetup + bakgrund/härledda enligt wizardutkast.
 * @param {Actor} actor
 * @param {object} wizardData
 */
export async function applyCharacterCreationFinish(actor, wizardData) {
    const version = game.system.version;
    const mergedDraft = foundry.utils.mergeObject(defaultWizardData(), wizardData, { inplace: false, recursive: true });

    const actorData = foundry.utils.duplicate(actor);

    if (actorData.system.installningar.eon !== "eon5") {
        actorData.system.installningar.eon = "eon5";
    }

    const bakgrund = actorData.system.bakgrund;
    bakgrund.koncept = mergedDraft.koncept ?? "";
    bakgrund.hemland = mergedDraft.hemland ?? "";
    bakgrund.hemort = mergedDraft.hemort ?? "";
    bakgrund.folkslag = await buildBakgrundFolkslagString(mergedDraft);
    const kultDocFin = mergedDraft.harKulturfolkslag ? await loadFolkslag5Doc(mergedDraft.kulturfolkslag) : null;
    bakgrund.kulturfolkslag = mergedDraft.harKulturfolkslag && kultDocFin ? (kultDocFin.name ?? "").trim() : "";
    bakgrund.religion = mergedDraft.religion ?? "";
    const wizardDoktrin = Array.isArray(mergedDraft.doktrinRader) ? mergedDraft.doktrinRader : [];
    bakgrund.doktriner = wizardDoktrin
        .map((rad) => (rad?.beskrivning ?? "").toString().trim())
        .filter((rad) => rad.length > 0)
        .join("\n");
    bakgrund.arketyp = mergedDraft.arketyp ?? "";
    bakgrund.varv = mergedDraft.varv ?? "";
    bakgrund.miljo = mergedDraft.miljo ?? "";
    bakgrund.levnadsstandard = mergedDraft.levnadsstandard ?? "";
    bakgrund.alder = mergedDraft.alder ?? "";
    bakgrund.kon = (mergedDraft.kon ?? "").toString().trim();
    bakgrund.titel = (mergedDraft.titel ?? "").toString().trim();
    bakgrund.utseende = (mergedDraft.utseende ?? "").toString();
    bakgrund.relationer = (mergedDraft.relationer ?? "").toString();

    const rollNamn = (mergedDraft.rollpersonNamn ?? "").toString().trim();
    if (rollNamn) actorData.name = rollNamn;

    if (!actorData.system.strid) actorData.system.strid = {};
    const vapenarm = (mergedDraft.vapenarm ?? "").toString().trim();
    if (vapenarm === "hoger" || vapenarm === "vanster" || vapenarm === "annat") {
        actorData.system.strid.vapenarm = vapenarm;
    }
    actorData.system.kretsar = (Array.isArray(mergedDraft.kretsarRader) ? mergedDraft.kretsarRader : [])
        .map((rad) => ({
            namn: (rad?.namn ?? "").toString().trim(),
            anteckning: (rad?.anteckning ?? "").toString().trim()
        }))
        .filter((rad) => rad.namn.length > 0 || rad.anteckning.length > 0);
    actorData.system.foljeslagare = (Array.isArray(mergedDraft.foljeslagareRader) ? mergedDraft.foljeslagareRader : [])
        .map((rad) => ({
            namn: (rad?.namn ?? "").toString().trim(),
            anteckning: (rad?.anteckning ?? "").toString().trim()
        }))
        .filter((rad) => rad.namn.length > 0 || rad.anteckning.length > 0);

    const beskrivBits = [];
    if ((mergedDraft.bakgrund ?? "").trim()) beskrivBits.push(mergedDraft.bakgrund.trim());
    if ((mergedDraft.startkapital ?? "").trim()) {
        beskrivBits.push(`${game.i18n.localize("eon.sheets.actor.startkapital")}: ${mergedDraft.startkapital.trim()}`);
    }
    if ((mergedDraft.detaljer ?? "").trim()) beskrivBits.push(mergedDraft.detaljer.trim());

    if (beskrivBits.length) {
        const beskrivningsBlock = beskrivBits.join("\n\n");
        const existing = (bakgrund.beskrivning ?? "").toString();
        bakgrund.beskrivning = existing ? `${existing}\n\n${beskrivningsBlock}` : beskrivningsBlock;
    }

    const avtrubbning = actorData.system.egenskap.avtrubbning;
    // Schema: utsatthet, vald, övernaturligt — mockup: Valfri kategori, Utsatthet, Våld, Övernaturligt
    avtrubbning.utsatthet = parseIntSafe(mergedDraft.avtrubbning?.utsatthet);
    avtrubbning.vald = parseIntSafe(mergedDraft.avtrubbning?.vald);
    avtrubbning.overnaturligt = parseIntSafe(mergedDraft.avtrubbning?.overnaturligt);
    const valfriKat = parseIntSafe(mergedDraft.avtrubbning?.valfriKategori);
    if (valfriKat) {
        const note = `${game.i18n.localize("eon.sheets.actor.avtrubbningValfriKategoriNote")}: ${valfriKat}`;
        bakgrund.beskrivning = (bakgrund.beskrivning ?? "").toString() ? `${bakgrund.beskrivning}\n\n${note}` : note;
    }

    actorData.system.handelseresultat = (Array.isArray(mergedDraft.handelseResultat) ? mergedDraft.handelseResultat : [])
        .map((rad) => ({
            tabell: (rad?.tabell ?? "").toString().trim(),
            nummer: (rad?.nummer ?? "").toString().trim(),
            anteckning: (rad?.anteckning ?? "").toString().trim()
        }))
        .filter((rad) => rad.tabell.length > 0 || rad.nummer.length > 0 || rad.anteckning.length > 0);

    const handelseSlagDraft = mergedDraft.handelseSlag ?? {};
    actorData.system.handelseSlag = {
        valfri: parseIntSafe(handelseSlagDraft.valfri),
        farder: parseIntSafe(handelseSlagDraft.farder),
        intriger: parseIntSafe(handelseSlagDraft.intriger),
        mirakel: parseIntSafe(handelseSlagDraft.mirakel),
        strider: parseIntSafe(handelseSlagDraft.strider),
        studier: parseIntSafe(handelseSlagDraft.studier),
        trolldom: parseIntSafe(handelseSlagDraft.trolldom)
    };

    const harleddegenskaper = actorData.system.harleddegenskaper;
    for (const key of HARLEDDA_KEYS) {
        const harleddRad = mergedDraft.harledd?.[key] ?? {};
        const grundVarde = parseIntSafe(harleddRad.grund);
        const bonusVarde = parseIntSafe(harleddRad.bonus);
        if (key === "visdom") {
            harleddegenskaper.visdom = {
                varde: grundVarde + bonusVarde,
                hojningar: harleddegenskaper.visdom?.hojningar ?? 0
            };
            continue;
        }
        const t6Pool = attributVardeTillHarleddT6Attribut(grundVarde + bonusVarde);
        const attribut = harleddegenskaper[key];
        if (attribut?.grund) {
            attribut.grund.tvarde = t6Pool.tvarde;
            attribut.grund.bonus = t6Pool.bonus;
            attribut.bonuslista = Array.isArray(attribut.bonuslista) ? attribut.bonuslista : [];
            const totalt = await CalculateHelper.BeraknaTotaltVarde(attribut);
            if (totalt && typeof totalt === "object") attribut.totalt = totalt;
        }
    }
    const extraAttr = parseIntSafe(mergedDraft.extraAttributPoang);
    if (extraAttr && actorData.system.harleddegenskaper) {
        // Ingen dedikerad slot i schema — anteckna i beskrivning
        if (extraAttr) {
            const note = `${game.i18n.localize("eon.wizard.valfriaAttributPoangLabel")}: ${extraAttr}`;
            bakgrund.beskrivning = (bakgrund.beskrivning ?? "").toString() ? `${bakgrund.beskrivning}\n\n${note}` : note;
        }
    }

    await CalculateHelper.beraknaGrundrustningOchGrundskadaEon5(actorData);

    await ensureRollperson5StartingItems(actor);

    /** Namn på färdigheter och språk som redan fanns och därför inte lades till igen (visas efter Slutför). */
    /** @type {string[]} */
    const finnsRedanNamn = [];

    {
        const fardighetFordelning = mergedDraft.fardighetFordelning ?? {};
        const visdomEffekter = getWizardVisdomEffekter(mergedDraft);
        /** Kunskapsfärdigheter som hanterats via rader (Visdom "Samtliga" appliceras på resten nedan). */
        const hanteradeKunskapIds = new Set();
        /** @type {{ _id: string, system: Record<string, unknown> }[]} */
        const updates = [];
        /**
         * Värde och inställningar för en rad i flik 9.
         * @param {string} fardighetsGruppKey
         * @param {object} row
         * @returns {{ varde: { tvarde: number, bonus: number }, installningar: { talang: boolean, inkompetent: boolean, blockering: boolean } }}
         */
        const beraknaRadSystem = (fardighetsGruppKey, row) => {
            if (WIZARD_OVRIGA_ENHET_KEYS.includes(fardighetsGruppKey)) {
                const radStatusOvrig = resolveWizardFardighetRadStatus({
                    talang: fardighetsGruppKey !== "fFormagor" && !!row.talang,
                    inkompetent: !!row.inkompetent,
                    blockering: !!row.blockering,
                    grundvardeRaw: "0"
                });
                const poang = clampWizardFardighetPoangToCap(row.poang, radStatusOvrig.poangCap);
                const t6Pool = fardighetsvardeToTvardeBonus(Math.min(radStatusOvrig.maxFardighetsvarde, poang));
                return {
                    varde: { tvarde: t6Pool.tvarde, bonus: t6Pool.bonus },
                    installningar: {
                        talang: radStatusOvrig.talang,
                        inkompetent: radStatusOvrig.inkompetent,
                        blockering: radStatusOvrig.blockering
                    }
                };
            }
            const arKunskap = fardighetsGruppKey === VISDOM_FARDIGHET_GRUPP;
            /* Effektiv status: Visdom (endast kunskap) + Talang/Inkompetens tar ut varandra (alla grupper). */
            const radStatus = resolveWizardFardighetRadStatus({
                talang: !!row.talang,
                inkompetent: !!row.inkompetent,
                blockering: !!row.blockering,
                ...(arKunskap ? getKunskapRadVisdomFlaggor(row, visdomEffekter) : {}),
                grundvardeRaw: row.grundvarde
            });
            const poang = clampWizardFardighetPoangToCap(row.poang, radStatus.poangCap);
            const combinedFv = Math.min(radStatus.maxFardighetsvarde, radStatus.grundvardeEffektivt + poang);
            const t6Pool = fardighetsvardeToTvardeBonus(combinedFv);
            return {
                varde: { tvarde: t6Pool.tvarde, bonus: t6Pool.bonus },
                installningar: {
                    talang: radStatus.talang,
                    inkompetent: radStatus.inkompetent,
                    blockering: radStatus.blockering
                }
            };
        };

        /* Nya övriga färdigheter och mystikfärdigheter från wizarden skapas här, vid Slutför (som språk). */
        /** @type {object[]} */
        const nyaFardighetItems = [];
        /** Nycklar `grupp|namn` som redan skapats eller tagits om hand i den här körningen. */
        const hanteradeNyaNamn = new Set();
        for (const fardighetsGruppKey of ENHETER_FARDIGHET_GRUPP_KEYS) {
            const rows = Array.isArray(fardighetFordelning[fardighetsGruppKey]) ? fardighetFordelning[fardighetsGruppKey] : [];
            for (const row of rows) {
                const itemId = (row.itemId ?? "").toString().trim();
                const nyWizardRad =
                    !itemId &&
                    row[CCW_WIZARD_CREATED_FARDIGHET_ROW] === true &&
                    (fardighetsGruppKey === "mystik" || WIZARD_OVRIGA_ENHET_KEYS.includes(fardighetsGruppKey));
                if (nyWizardRad) {
                    const namnRaw = (row.namn ?? "").toString().trim();
                    const harInnehall =
                        parseIntSafe(row.poang) > 0 || !!row.talang || !!row.inkompetent || !!row.blockering;
                    /* Helt tom rad (inget namn, inga enheter, inga val) skapas inte. */
                    if (!namnRaw && !harInnehall) continue;
                    const namn = namnRaw || game.i18n.localize("eon.items.nyFardighet");
                    const itemGrupp = wizardEnhetKeyToFardighetItemGrupp(fardighetsGruppKey);
                    const nyckel = `${itemGrupp}|${normaliseraItemNamnForJamforelse(namn)}`;
                    if (hanteradeNyaNamn.has(nyckel)) {
                        finnsRedanNamn.push(namn);
                        continue;
                    }
                    hanteradeNyaNamn.add(nyckel);
                    /* Dubblettkontroll mot rollpersonen: samma grupp och samma namn. */
                    const befintlig = hittaEmbeddedItemPaNamn(
                        actor,
                        namn,
                        (item) => item.type === "Färdighet" && (item.system?.grupp ?? "").toString() === itemGrupp
                    );
                    if (befintlig) {
                        /* Finns redan: inget nytt item, radens värden läggs på det befintliga. */
                        finnsRedanNamn.push(namn);
                        updates.push({ _id: befintlig.id, system: beraknaRadSystem(fardighetsGruppKey, row) });
                        continue;
                    }
                    const itemData =
                        fardighetsGruppKey === "mystik"
                            ? buildWizardMystikFardighetItemData(namn)
                            : buildWizardOvrigFardighetItemData(fardighetsGruppKey, namn);
                    if (!itemData) continue;
                    itemData.system = foundry.utils.mergeObject(
                        itemData.system,
                        beraknaRadSystem(fardighetsGruppKey, row),
                        { inplace: false, recursive: true }
                    );
                    nyaFardighetItems.push(itemData);
                    continue;
                }
                if (!itemId) continue;
                const itemDoc = actor.items.get(itemId);
                if (!itemDoc || !wizardFardighetItemMatchesWizardKey(fardighetsGruppKey, itemDoc)) continue;
                if (fardighetsGruppKey === VISDOM_FARDIGHET_GRUPP) hanteradeKunskapIds.add(itemId);
                updates.push({
                    _id: itemId,
                    system: beraknaRadSystem(fardighetsGruppKey, row)
                });
            }
        }
        if (nyaFardighetItems.length) await actor.createEmbeddedDocuments("Item", nyaFardighetItems);
        /* Visdom 4 (samtliga Inkompetenta) / 18+ (samtliga grundvärde 1): även kunskapsfärdigheter utan rad. */
        const visdomFlaggorUtanRad = getKunskapRadVisdomFlaggor({}, visdomEffekter);
        if (visdomFlaggorUtanRad.visdomInkompetent || visdomFlaggorUtanRad.visdomGv1) {
            for (const itemDoc of actor.items) {
                if (itemDoc.type !== "Färdighet") continue;
                if ((itemDoc.system?.grupp ?? "").toString() !== VISDOM_FARDIGHET_GRUPP) continue;
                if (hanteradeKunskapIds.has(itemDoc.id)) continue;
                const instPrev = itemDoc.system?.installningar ?? {};
                const radStatus = resolveWizardFardighetRadStatus({
                    talang: instPrev.talang === true,
                    inkompetent: instPrev.inkompetent === true,
                    blockering: instPrev.blockering === true,
                    ...visdomFlaggorUtanRad,
                    grundvardeRaw: tvardeBonusToFardighetsvarde(itemDoc.system?.varde?.tvarde, itemDoc.system?.varde?.bonus)
                });
                const t6Pool = fardighetsvardeToTvardeBonus(
                    Math.min(radStatus.maxFardighetsvarde, radStatus.grundvardeEffektivt)
                );
                updates.push({
                    _id: itemDoc.id,
                    system: {
                        varde: { tvarde: t6Pool.tvarde, bonus: t6Pool.bonus },
                        installningar: {
                            talang: radStatus.talang,
                            inkompetent: radStatus.inkompetent,
                            blockering: radStatus.blockering
                        }
                    }
                });
            }
        }
        if (updates.length) await actor.updateEmbeddedDocuments("Item", updates);
    }

    {
        const sprakFordelning = Array.isArray(mergedDraft.sprakFordelning) ? mergedDraft.sprakFordelning : [];
        const pack = game.packs.get(SPRAK5_PACK);
        /** @type {Item[]} */
        let sprakDocs = [];
        if (pack) {
            try {
                sprakDocs = await pack.getDocuments({ type: "Språk" });
            } catch {
                sprakDocs = [];
            }
        }
        /** @type {object[]} */
        const sprakItemsToCreate = [];
        /** @type {Set<string>} */
        const sprakUuidsToCreate = new Set();
        /** @type {Set<string>} Normaliserade namn på språk som ska skapas i den här körningen. */
        const sprakNamnToCreate = new Set();
        /**
         * Finns språket redan? Källans uuid (flagga) i första hand, annars samma namn.
         * @param {string} uuid
         * @param {string} [namn]
         */
        const sprakFinnsRedan = (uuid, namn = "") => {
            if (sprakUuidsToCreate.has(uuid)) return true;
            const finnsViaUuid = actor.items.some((it) =>
                it.type === "Språk" &&
                (it.getFlag(EON_CCW_FLAG_SCOPE, CCW_EGENSKAP_SOURCE_UUID_FLAG) ?? "").toString().trim() === uuid
            );
            if (finnsViaUuid) return true;
            const namnNorm = normaliseraItemNamnForJamforelse(namn);
            if (!namnNorm) return false;
            if (sprakNamnToCreate.has(namnNorm)) return true;
            return !!hittaEmbeddedItemPaNamn(actor, namn, (it) => it.type === "Språk");
        };
        /** @param {string} uuid @param {Item} src */
        const markeraSprakSomSkapat = (uuid, src) => {
            sprakUuidsToCreate.add(uuid);
            const namnNorm = normaliseraItemNamnForJamforelse(src?.name);
            if (namnNorm) sprakNamnToCreate.add(namnNorm);
        };
        /**
         * Item-data för ett Språk ur sprak5-kompendiet, likadant för folkslagets startspråk och användarvalda språk.
         * @param {Item} src
         * @param {string} uuid
         * @param {boolean} kanskriva
         * @param {boolean} folkslagManaged
         */
        const buildSprakItemData = (src, uuid, kanskriva, folkslagManaged) => {
            const fardighetsvarde = defaultWizardFardighetGrundFardighetsvarde(src, "sprak", false);
            const t6Pool = fardighetsvardeToTvardeBonus(fardighetsvarde);
            const itemData = foundry.utils.duplicate(src.toObject());
            delete itemData._id;
            itemData.system = itemData.system ?? {};
            itemData.system.varde = {
                tvarde: t6Pool.tvarde,
                bonus: t6Pool.bonus,
                bonuslista: []
            };
            itemData.system.kanskriva = kanskriva;
            const ccwFlags = { [CCW_EGENSKAP_SOURCE_UUID_FLAG]: uuid };
            if (folkslagManaged) ccwFlags[CCW_FOLKSLAG_MANAGED_FLAG] = true;
            itemData.flags = foundry.utils.mergeObject(itemData.flags ?? {}, {
                [EON_CCW_FLAG_SCOPE]: ccwFlags
            });
            return itemData;
        };

        /* Folkslagets startspråk: skapas här vid Slutför, inte när folkslaget väljs i guiden. */
        const startSprakKanskrivaMap = mergedDraft.startSprakKanskriva ?? {};
        const startSprakRader = await resolveStartsprakRows(
            mergedDraft.folkslag,
            mergedDraft.kulturfolkslag,
            !!mergedDraft.harKulturfolkslag
        );
        for (const startRad of startSprakRader) {
            const uuid = (startRad.uuid ?? "").toString().trim();
            if (!uuid) continue;
            const src = sprakDocs.find((doc) => doc.uuid === uuid);
            if (!src || sprakFinnsRedan(uuid, src.name)) continue;
            const harSkriftsprak = !!(src.system?.skriftsprak ?? "").toString().trim();
            const kanskriva = harSkriftsprak && startSprakKanskrivaMap[uuid.replaceAll(".", "~")] === true;
            markeraSprakSomSkapat(uuid, src);
            sprakItemsToCreate.push(buildSprakItemData(src, uuid, kanskriva, true));
        }

        for (const row of sprakFordelning) {
            let uuid = (row.compendiumUuid ?? "").toString().trim();
            /* Bakåtkompatibilitet: äldre data kan ha itemId istf. compendiumUuid. */
            if (!uuid) {
                const legacyItemId = (row.itemId ?? "").toString().trim();
                if (legacyItemId && legacyItemId.includes("Compendium.")) {
                    uuid = legacyItemId;
                } else if (legacyItemId) {
                    const legacyDoc = actor.items.get(legacyItemId);
                    if (legacyDoc?.type === "Språk") {
                        uuid = (legacyDoc.getFlag(EON_CCW_FLAG_SCOPE, CCW_EGENSKAP_SOURCE_UUID_FLAG) ?? "")
                            .toString().trim();
                    }
                }
            }
            if (!uuid) continue;
            const src = sprakDocs.find((doc) => doc.uuid === uuid);
            if (!src) continue;
            /* Hoppa över om språket redan finns (source-uuid eller samma namn), t.ex. legacy/omslutför eller manuellt tillagt. */
            if (sprakFinnsRedan(uuid, src.name)) {
                finnsRedanNamn.push(src.name);
                continue;
            }
            markeraSprakSomSkapat(uuid, src);
            sprakItemsToCreate.push(buildSprakItemData(src, uuid, row.kanskriva === true, false));
        }
        if (sprakItemsToCreate.length) await actor.createEmbeddedDocuments("Item", sprakItemsToCreate);

        /* Bakåtkompatibilitet: guider påbörjade före ändringen kan redan ha inbäddade startspråk.
           Uppdatera deras kanskriva. */
        const startSprakKanskriva = mergedDraft.startSprakKanskriva ?? {};
        const startSprakUpdates = [];
        for (const [encodedUuid, kanskriva] of Object.entries(startSprakKanskriva)) {
            const sourceUuid = encodedUuid.replaceAll("~", ".");
            const existing = actor.items.find((it) =>
                it.type === "Språk" &&
                (it.getFlag(EON_CCW_FLAG_SCOPE, CCW_EGENSKAP_SOURCE_UUID_FLAG) ?? "").toString().trim() === sourceUuid
            );
            if (existing && existing.system.kanskriva !== kanskriva) {
                startSprakUpdates.push({ _id: existing.id, "system.kanskriva": kanskriva });
            }
        }
        if (startSprakUpdates.length) await actor.updateEmbeddedDocuments("Item", startSprakUpdates);
    }

    actorData.system.egenskap.karaktärsdrag = buildEon5KaraktarsdragFromWizardRows(
        Array.isArray(mergedDraft.karaktarsdrag) ? mergedDraft.karaktarsdrag : []
    );

    actorData.system.installningar.skapad = true;
    actorData.system.installningar.version = version;

    await actor.update({
        name: actorData.name,
        system: {
            installningar: actorData.system.installningar,
            bakgrund: actorData.system.bakgrund,
            strid: actorData.system.strid,
            egenskap: actorData.system.egenskap,
            harleddegenskaper: actorData.system.harleddegenskaper,
            kretsar: actorData.system.kretsar,
            foljeslagare: actorData.system.foljeslagare,
            handelseresultat: actorData.system.handelseresultat,
            handelseSlag: actorData.system.handelseSlag
        }
    });

    await actor.unsetFlag(EON_CCW_FLAG_SCOPE, "wizardData");
    await actor.unsetFlag(EON_CCW_FLAG_SCOPE, "wizardActiveTab");

    if (finnsRedanNamn.length) {
        ui.notifications?.info?.(
            game.i18n.format("eon.wizard.finnsRedanEjTillagd", { lista: [...new Set(finnsRedanNamn)].join(", ") })
        );
    }
}