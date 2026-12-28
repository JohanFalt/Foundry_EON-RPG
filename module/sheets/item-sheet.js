import CreateHelper from "../create-helper.js";
import CalculateHelper from "../calculate-helper.js";
import SelectHelper from "../select-helpers.js"
import { DiceRollContainer } from "../dice-helper.js";
import { RollDice } from "../dice-helper.js";
import ItemHelper from "../item-helper.js";
import EffectHelper from "../effect-helper.js";

/**
 * Slå ihop config-alternativ med redan sparade värden som saknas i listan.
 * @param {Record<string, string>} configChoices
 * @param {string[]} values
 * @returns {Record<string, string>}
 */
function mergeEffectChoices(configChoices, values) {
	const merged = foundry.utils.duplicate(configChoices ?? {});
	for (const value of values ?? []) {
		const key = String(value).trim();
		if (key && merged[key] == null) merged[key] = key;
	}
	return merged;
}

/**
 * Läsbara etiketter för valda värden, för sammanfattningen under flervalsfälten.
 * @param {Record<string, string>} choices
 * @param {string[]} values
 * @returns {string[]}
 */
function effectChoiceLabels(choices, values) {
	return (values ?? []).map((value) => choices?.[value] ?? value);
}

export default class EonItemSheet extends foundry.appv1.sheets.ItemSheet {

	static get defaultOptions() {
		//let mode = (game.settings.get('core', 'uiConfig').colorScheme.applications == "dark" ? " eon-theme-dark " : " eon-theme-light ");
        let mode = " eon-theme-light ";

		const options = foundry.utils.mergeObject(super.defaultOptions, {
			classes: ["EON itemsheet" + mode],
			tabs: [{
                navSelector: ".item-tabs",
                contentSelector: ".sheet-header",
                initial: "values",
            }]
		});

		options.dragDrop.push({ dragSelector: ".activity[data-activity-id]", dropSelector: "form" });
		options.dragDrop.push({ dragSelector: "[data-drag][data-egenskap-list]", dropSelector: "[data-droparea]" });

		return options;
	}

	/** @override */
	constructor(item, options) {
		super(item, options);

		this.isCharacter = false;	
		this.isPC = false;

		if (this.actor != undefined) {
			if ((this.actor.type.toLowerCase().replace(" ", "") == "rollperson") || (this.actor.type.toLowerCase().replace(" ", "") == "rollperson5") || (this.actor.type.toLowerCase().replace(" ", "") == "motstandare5")) {
				this.isPC = true;
			}
		}
		
		this.isGM = game.user.isGM;		
		this.selectedRitual = -1;
	}

	/** @override */
	get template() {
		let sheet = this.item.type;
		sheet = sheet.toLowerCase().replace(" ", "");

		return `systems/eon-rpg/templates/items/${sheet}-sheet.html`;
	}

	/** @override */
	get title() {
		//const title = game.i18n.has(this.item.name) ? game.i18n.localize(this.item.name) : this.item.name;
		//return "Editera " + title.toLowerCase();
		return game.i18n.localize("eon.sheets.actor.editera") + " " + game.i18n.localize(this.item.name).toLowerCase();
	}

	/** @override */
	async getData() {
		const itemData = foundry.utils.duplicate(this.item);		

		if (this.selectedRitual === -1 && itemData.system.ritual) {
			const editedRitualIndex = itemData.system.ritual.findIndex(r => r.editera);
			if (editedRitualIndex !== -1) {
				this.selectedRitual = editedRitualIndex;
			}
		}

		if (!itemData.system.installningar.skapad) {
			const version = game.system.version;

			itemData.system.installningar.version = version;
			itemData.system.installningar.skapad = true;
			itemData.system.installningar.eon = CONFIG.EON.settings.bookEon;

			if (itemData.type == "Folkslag") {
				if (itemData.name == "") {
					itemData.name = "Nytt folkslag";
				}

				for (const grundegenskap in CONFIG.EON.grundegenskaper) {
					itemData.system.grundegenskaper[grundegenskap].grund.tvarde = 2;
					itemData.system.grundegenskaper[grundegenskap].grund.bonus = 0;
					itemData.system.grundegenskaper[grundegenskap].totalt.tvarde = 2;
					itemData.system.grundegenskaper[grundegenskap].totalt.bonus = 0;
				}
			}
			if (itemData.type == "Färdighet") {
				if (itemData.name == "") {
					itemData.name = "Ny färdighet";
				}
				
				itemData.system.grupp = "ovriga";
				itemData.system.installningar.kantabort = true;
			}
			if (itemData.type == "Språk") {
				if (itemData.name == "") {
					itemData.name = "Nytt språk";
				}

				itemData.system.installningar.kantabort = true;
			}
			if (itemData.type == "Närstridsvapen") {
				if (itemData.name == "") {
					itemData.name = "Nytt närstridsvapen";
				}

				itemData.system.typ = "utrustning";
			}
			if (itemData.type == "Avståndsvapen") {
				if (itemData.name == "") {
					itemData.name = "Nytt avståndsvapen";
				}

				itemData.system.typ = "utrustning";
			}
			if (itemData.type == "Sköld") {
				if (itemData.name == "") {
					itemData.name = "Ny sköld";
				}

				itemData.system.typ = "utrustning";
				itemData.system.grupp = "skold";
			}
			if (itemData.type == "Rustning") {
				if (itemData.name == "") {
					itemData.name = "Ny rustning";
				}

				// Skapa bara tomma kroppsdelar om det inte redan finns data (t.ex. från compendium)
				if (!itemData.system.kroppsdel || itemData.system.kroppsdel.length === 0) {
					const kroppsdelar = await CreateHelper.SkapaKroppsdelar(CONFIG.EON, game.system.version);
					kroppsdelar.forEach(k => k.modifiera = false);
					itemData.system.kroppsdel = kroppsdelar;
				}
				itemData.system.typ = "utrustning";
			}
			if (itemData.type == "Utrustning") {
				if (itemData.name == "") {
					itemData.name = "Nytt föremål";
				}

				itemData.system.typ = "utrustning";
			}
			if (itemData.type == "Skada") {
				if (itemData.name == "") {
					itemData.name = "Ny skada";
				}
			}
			if (itemData.type == "Egenskap") {
				itemData.system.installningar.kantabort = true;
			}

			await this.item.update(itemData);
		}

		const data = await super.getData();

		data.isCharacter = this.isCharacter;
		data.isPC = this.isPC;
		data.isGM = this.isGM;
		data.hasExperience = false;
		data.selectedRitual = parseInt(this.selectedRitual);		

		data.listData = SelectHelper.SetupItem(this.item);

		data.enrichedBeskrivning = await foundry.applications.ux.TextEditor.implementation.enrichHTML(this.item.system.beskrivning);

		if (this.item.type.toLowerCase() == 'mysterie')
		{
			data.enrichedMirakel = await foundry.applications.ux.TextEditor.implementation.enrichHTML(this.item.system.mirakel);
			data.enrichedCermoni = await foundry.applications.ux.TextEditor.implementation.enrichHTML(this.item.system.cermoni);
		}

		data.EON = game.EON;
		data.EON.CONFIG = CONFIG.EON;

		data.hasEffects = this.item.hasEffects;
		data.isEon5 = EffectHelper.isEon5Item(this.item);

		const effectRows = Array.isArray(this.item.system?.effekter) ? this.item.system.effekter : [];
		const targetConfig = data.EON.CONFIG.effektTargetExempel ?? {};
		const predicateConfig = data.EON.CONFIG.effektPredicateExempel ?? {};
		data.effectsUi = effectRows.map((effect) => {
			const targets = Array.isArray(effect.targets) ? effect.targets : [];
			const predicates = Array.isArray(effect.predicates) ? effect.predicates : [];
			const exclusions = Array.isArray(effect.exclusions) ? effect.exclusions : [];
			const targetChoices = mergeEffectChoices(targetConfig, targets);
			const predicateChoices = mergeEffectChoices(predicateConfig, predicates);
			const exclusionChoices = mergeEffectChoices(targetConfig, exclusions);
			return {
				...effect,
				targets,
				predicates,
				exclusions,
				targetChoices,
				predicateChoices,
				exclusionChoices,
				targetLabels: effectChoiceLabels(targetChoices, targets),
				predicateLabels: effectChoiceLabels(predicateChoices, predicates),
				exclusionLabels: effectChoiceLabels(exclusionChoices, exclusions)
			};
		});

		//data.equipmentData = (this.actor && this.actor.type.toLowerCase().replace(" ", "") === "rollperson5" && game.EON.utrustning5) ? game.EON.utrustning5.utrustning5 : game.EON.utrustning;

		if ((this.item.actor != null) && (data.isPC)) {
			data.hasActor = true;
			data.actor = this.item.actor;

			if (this.item.type.toLowerCase() == "färdighet") {
				data.hasExperience = false;
				data.nameIsI18nKey = game.i18n.has(this.item.name);

				//if (this.item.actor.type.toLowerCase().replace(" ", "") == "rollperson") {
				if (!this.item.actor.isEon5) {
					data.hasExperience = this.item.actor.system.fardigheter[this.item.system.grupp].erf > 0;
				}		

				if ((this.item.system.grupp == "mystik") && (this.item.system.id == "teoretiskmagi")) {
					data.item.system.installningar.kantabort = true;
				}

				// Motståndare5: alla färdigheter ska kunna tas bort (till skillnad från rollperson/rollperson5).
				if (this.item.actor.type.toLowerCase().replace(" ", "") === "motstandare5") {
					data.item.system.installningar.kantabort = true;
				}
			}
			if (this.item.type.toLowerCase() == "språk") {
				if (this.item.actor.type.toLowerCase().replace(" ", "") === "motstandare5") {
					data.item.system.installningar.kantabort = true;
				}
			}
			if ((this.item.type.toLowerCase() == "närstridsvapen") || (this.item.type.toLowerCase() == "avståndsvapen")) {
				let egenskaper = this.actor.items.filter(
					(item) => item.type.toLowerCase() === "egenskap" && item.system.installningar?.vapen
				);
				let lista = [];

				for (const actorEgenskap of egenskaper) {
					let found = this.item.system.egenskaper.filter(
						(egenskap) => egenskap._id == actorEgenskap._id
					);

					if (found.length == 0) {
						lista.push(actorEgenskap);
					}
				}
				
				data.listData.vapenegenskaper = lista;
			}
			else {
				data.listData.vapenegenskaper = [];
			}
		}
		else if (this.item.actor != null) {
			data.hasActor = true;		
		}
		else {
			data.hasActor = false;
		}

		if ((!data.isPC) && this.item.system.grupp == "") {
			data.showTraffa = true;
		}
		else {
			data.showTraffa = false;
		}

		if (this.item.type.toLowerCase() === "rustning") {
			const reduction = data.item.system.belastning_reduction || 0;
			const baseWeight = data.item.system.kroppsdel.reduce(
				(sum, kroppsdel) => sum + (kroppsdel.belastning || 0),
				0
			);
			data.item.system.belastning = Math.max(0, baseWeight - reduction);
			
			if (data.system) {
				data.system.belastning = data.item.system.belastning;
			}
			// Rustningsmaterial från config: forsvar5 för Eon 5, annars forsvar
			data.rustningsmaterial = (this.item.isEon5
				? CONFIG.EON?.forsvar5?.rustningsmaterial
				: CONFIG.EON?.forsvar?.rustningsmaterial) ?? {};
		}

		console.log(data.item.type);
		console.log(data.item);
		console.log(data.EON);
		
		return data;
	}

	/** @override */
	activateListeners(html) {
		super.activateListeners(html);

		html
			.find('.inputdata')
			.change(event => this._onsheetChange(event));		

		html
            .find('.tic')
			.click(this._ticValueUp.bind(this));

		html
			.find('.tic')
			.on('contextmenu', this._ticValueDown.bind(this));

		html
			.find(".item-create")
			.click(this._onItemCreate.bind(this));

		html
			.find(".item-create-effect")
			.click(this._onEffectCreate.bind(this));

		html
			.find(".item-delete-effect")
			.click(this._onEffectDelete.bind(this));

		html
			.find(".roll-duration")
			.click(this._onRollDuration.bind(this));

		html
			.find(".item-edit")
			.click(this._onItemEdit.bind(this));

		html
			.find(".item-save")
			.click(this._onItemSave.bind(this));
		
		html
			.find(".item-active")
			.click(this._onItemActive.bind(this));

		html
			.find(".item-delete")
			.click(this._onItemDelete.bind(this));

		html
			.find(".item-pull")
			.click(this._onItemPull.bind(this));

		html
			.find(".weapon-count")
			.click(this._onWeaponCountChange.bind(this));

		html
			.find(".skill-improve")
			.click(this._onSkillImprove.bind(this));

		html
            .find('.svarighet')
            .click(this._setSvarighet.bind(this));
			
		html
            .find('.varaktighet')
            .click(this._setVaraktighet.bind(this));			

		html
			.find('.item-property')
			.click(this._setValue.bind(this));	

		html
			.find('.item-property-shange')
			.change(event => this._setValue(event));

		// html
        //     .find('.weapon-property')
        //     .click(this._setVapenEgenhet.bind(this));

		html
			.find('.currency-select')
			.change(event => this._setCurrency(event));

		html
			.find('.ritual-fields')
			.change(this._updateRitualFields.bind(this));

		html
			.find('.modifiera-checkbox')
			.change(this._onModifieraChange.bind(this));

		//html.find('.fa-square-plus').click(ev => this._ticValueUp(ev, 'armor'));
		html.find('.fa-square-plus').click(ev => this._ticValueUp(ev));
		html.find('.fa-square-minus').click(ev => this._ticValueDown(ev));

		html.find('input[name="system.belastning_reduction"]')
			.change(this._onReductionChange.bind(this));
	}

	/** @override - set custom drag data when dragging an ancestry property row (folkslag5) */
	_onDragStart(event) {
		const row = event.target?.closest?.("[data-drag][data-egenskap-list]");
		if (row && this.item.type.toLowerCase().replace(" ", "") === "folkslag5") {
			const sourceList = row.dataset.egenskapList;
			const sourceKey = parseInt(row.dataset.egenskapKey, 10);
			if (!Number.isNaN(sourceKey) && ["egenskaper", "kulturegenskaper", "valfriaegenskaper"].includes(sourceList)) {
				event.dataTransfer.setData("text/plain", JSON.stringify({
					type: "EonAncestryProperty",
					documentId: this.item.id,
					sourceList,
					sourceKey
				}));
				event.dataTransfer.effectAllowed = "move";
				return;
			}
		}
		super._onDragStart(event);
	}

	/** @inheritDoc 
	* När man släpper ett Item på det öppna Item, t ex släpper en egenskap på ett vapen eller ett folkslag
	*/
	async _onDrop(event) {
		// Handle internal drag: move egenskap between Medfödda / Kulturella / Valfria (folkslag5)
		if (this.item.type.toLowerCase().replace(" ", "") === "folkslag5") {
			try {
				const raw = event.dataTransfer.getData("text/plain");
				const data = JSON.parse(raw);
				if (data.type === "EonAncestryProperty" && data.documentId === this.item.id) {
					const dropArea = event.target.closest("[data-droparea]");
					if (dropArea) {
						const targetArea = dropArea.dataset.droparea;
						const targetList = { medfodd: "egenskaper", kulturell: "kulturegenskaper", valfri: "valfriaegenskaper" }[targetArea];
						if (targetList && data.sourceList) {
							const itemData = foundry.utils.duplicate(this.item);
							const sourceArr = itemData.system[data.sourceList];
							if (sourceArr && data.sourceKey >= 0 && data.sourceKey < sourceArr.length) {
								const [moved] = sourceArr.splice(data.sourceKey, 1);
								if (moved) {
									itemData.system[targetList].push(moved);
									await this.item.update(itemData);
									this.render();
									return;
								}
							}
						}
					}
				}
			} catch (_e) {
				// not our drag data, fall through to Item drop
			}
		}

		// Try to extract the data
		const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
		let found = false;
		let item = undefined;
		let itemData = undefined;

		// Handle dropping linked items
		if ( data?.type !== "Item" ) return;

		if ((this.item.type.toLowerCase() == "närstridsvapen") || (this.item.type.toLowerCase() == "avståndsvapen") || (this.item.type.toLowerCase() == "sköld")) {
			item = await Item.implementation.fromDropData(data);

			if ((item.type.toLowerCase() == "egenskap") && (item.system.installningar.vapen)) {
				found = true;
			}
		}
		if ((this.item.type.toLowerCase() == "folkslag") || (this.item.type.toLowerCase().replace(" ", "") == "folkslag5")) {
			item = await Item.implementation.fromDropData(data);

			if ((item.type.toLowerCase() == "egenskap") && (item.system.installningar.folkslag)) {
				found = true;
			}
			if (item.type.toLowerCase() == "språk") {
				found = true;
			}
		}

		if (found) {
			if (item.type.toLowerCase() == "egenskap") {
				const isFolkslag5 = this.item.type.toLowerCase().replace(" ", "") === "folkslag5";
				const list5 = isFolkslag5 ? (this.item.system.egenskaper || [])
					.concat(this.item.system.kulturegenskaper || [])
					.concat(this.item.system.valfriaegenskaper || []) : this.item.system.egenskaper;
				let index = list5.findIndex(e => e.uuid === item.uuid);

				if (index > -1) return;

				let egenskap = {
					uuid: item.uuid,
					_id: item._id,
					label: item.name,
					namn: item.system.id,
					varde: item.system.niva,
					beskrivning: item.system.beskrivning,
					harniva: item.system.installningar.harniva
				};
				itemData = foundry.utils.duplicate(this.item);
				if (isFolkslag5) {
					if (!Array.isArray(itemData.system.valfriaegenskaper)) itemData.system.valfriaegenskaper = [];
					itemData.system.valfriaegenskaper.push(egenskap);
				} else {
					itemData.system.egenskaper.push(egenskap);
				}
			}
			if (item.type.toLowerCase() == "språk") {
				let index = this.item.system.sprak.findIndex(e => e.uuid === item.uuid);

				if (index > -1) return;

				let sprak = {
					uuid: item.uuid,
					_id: item._id,
					name: item.name
				};

				itemData = foundry.utils.duplicate(this.item);
				itemData.system.sprak.push(sprak);
			}
			
			await this.item.update(itemData);
			this.render();
		}		
	}

	/** @override */
	async close(...args) {
		await super.close(...args);

		if (this.item.type.toLowerCase() == "besvärjelse") {
			const itemData = foundry.utils.duplicate(this.item);	

			for(const ritual of itemData.system.ritual) {
				ritual.editera = false;
			}

			this.item.update(itemData);
			this.selectedRitual = -1;
		}
	}

	async _onEffectCreate(event) {
		event.preventDefault();
		const effekter = foundry.utils.duplicate(this.item.system.effekter ?? []);
		effekter.push({
			typ: "tvarde",
			targets: [],
			mode: "add",
			tvarde: 0,
			bonus: 0,
			skadetyp: "",
			referens: "",
			predicates: [],
			exclusions: [],
			aktiv: true
		});
		await this.item.update({ "system.effekter": effekter });
		this.render();
	}

	async _onEffectDelete(event) {
		event.preventDefault();
		const index = Number(event.currentTarget.dataset.index);
		if (!Number.isFinite(index)) return;
		const effekter = foundry.utils.duplicate(this.item.system.effekter ?? []);
		effekter.splice(index, 1);
		await this.item.update({ "system.effekter": effekter });
		this.render();
	}

	async _onRollDuration(event) {
		event.preventDefault();
		const total = await EffectHelper.rollDurationIfNeeded(this.item);
		if (total != null) {
			ui.notifications.info(game.i18n.format("eon.effects.varaktighetResultat", { total }));
		}
		this.render();
	}

	/** @override */
	async _updateObject(event, formData) {
		const expanded = foundry.utils.expandObject(formData);
		if (expanded.system?.effekter && typeof expanded.system.effekter === "object") {
			const asArray = Array.isArray(expanded.system.effekter)
				? expanded.system.effekter
				: Object.keys(expanded.system.effekter)
					.sort((a, b) => Number(a) - Number(b))
					.map((key) => expanded.system.effekter[key]);

			for (const effect of asArray) {
				if (!effect || typeof effect !== "object") continue;
				for (const key of ["targets", "predicates", "exclusions"]) {
					const value = effect[key];
					if (value == null || value === "") {
						effect[key] = [];
					} else if (typeof value === "string") {
						effect[key] = value
							.split(",")
							.map((part) => part.trim())
							.filter(Boolean);
					} else if (Array.isArray(value) || value instanceof Set) {
						effect[key] = Array.from(value).map((part) => String(part).trim()).filter(Boolean);
					}
				}
			}
			expanded.system.effekter = asArray;
		}
		return this.item.update(expanded);
	}

	async _onItemCreate(event) {
		event.preventDefault();

		const header = event.currentTarget;
		const type = header.dataset.type;
		const source = header.dataset.source;
        const version = game.system.version;
		const itemData = foundry.utils.duplicate(this.item);

		if ((type == "moment") && (source == "ritual")) {
			if (this.selectedRitual == -1) {
				return;
			}

			const itemData = foundry.utils.duplicate(this.item);
			itemData.system.ritual[this.selectedRitual].moment.push({grupp: "mystik", fardighet: "cermoni"});			
			await this.item.update(itemData);

			this.render();
			return;
		}
		if (type == "moment") {
			let moment = {
                fardighet: "",
				huvud: false,
				svarighet: 0,
				tid: ""
            };

        	itemData.system.moment.push(moment);
        	await this.item.update(itemData);

        	this.render();

			return;
		}
		if (type == "ritual") {
			let ritual = {
				namn: "Ny ritual",
				typ: "",
				tid: "",
				moment: [{grupp: "mystik", fardighet: "cermoni"}],
				overtag: 0,
				kostnad: 0,
				bonus: 0,
				editera: false,
				beskrivning: ""
			};

        	itemData.system.ritual.push(ritual);
        	await this.item.update(itemData);

        	this.render();
			return;
		}
	}

	async _onItemEdit(event) {
		event.preventDefault();
		event.stopPropagation();

		const element = event.currentTarget;
		const dataset = element.dataset;

		if (dataset.source == "ritual") {
			const key = parseInt(dataset.itemid);
			const itemData = foundry.utils.duplicate(this.item);

			if (this.selectedRitual !== -1) {
				await this._setRitualData(event, this.selectedRitual);
			}

			for(const ritual of itemData.system.ritual) {
				ritual.editera = false;
			}

			itemData.system.ritual[key].editera = true;
			this.selectedRitual = key;
			
			await this.item.update(itemData);
			await this.render(true);
			return;
		}
	}

	async _onItemSave(event) {
		event.preventDefault();
		event.stopPropagation();

		const element = event.currentTarget;
		const dataset = element.dataset;

		if (dataset.source == "ritual") {
			const itemData = foundry.utils.duplicate(this.item);

			if (this.selectedRitual !== -1) {
				await this._setRitualData(event, this.selectedRitual);
			}

			// Reset edit state for all rituals
			for(const ritual of itemData.system.ritual) {
				ritual.editera = false;
			}

			await this.item.update(itemData);
			this.selectedRitual = -1;
			this.render();
			return;
		}
	}	

	async _onItemActive(event) {		
		event.preventDefault();
        event.stopPropagation();

		const element = event.currentTarget;
		const dataset = element.dataset;		

		if (dataset.source == "moment") {
			await this._setMysterieMoment(event);
			return;
		}

		const itemData = foundry.utils.duplicate(this.item);

		if (this.item.system.installningar[dataset.property] != undefined) {
			let active = this.item.system.installningar[dataset.property];
			itemData.system.installningar[dataset.property] = !active;
		}
		else {
			let active = this.item.system[dataset.property].aktiv;
			itemData.system[dataset.property].aktiv = !active;
		}
		await this.item.update(itemData);

		this.render();
	}

	// ta bort en item
	async _onItemDelete(event) {
		event.preventDefault();
        event.stopPropagation();

        const element = event.currentTarget;
		const dataset = element.dataset;        

		// är det en del av ett item
		if (dataset.type != undefined) {
			const type = dataset.type;
			const key = parseInt(dataset.key);
			let source = undefined;

			if (dataset.source != undefined) {
				source = dataset.source;
			}

			if ((type == "moment") && (source == "ritual")) {
				if (this.selectedRitual == -1) {
					return;
				}

				const itemData = foundry.utils.duplicate(this.item);

				if (itemData.system.ritual[this.selectedRitual].moment.length > 1) {
					itemData.system.ritual[this.selectedRitual].moment.splice(key, 1);
				}
				else {
					itemData.system.ritual[this.selectedRitual].moment = [{
						grupp: "mystik",
						fardighet: "Cermoni"
					}];
				}
				
				await this.item.update(itemData);
	
				this.render();
				return;
			}
			if ((type == "moment") || (type == "ritual") || (type == "egenskaper") || (type == "kulturegenskaper") || (type == "valfriaegenskaper") || (type == "sprak")) {
				const itemData = foundry.utils.duplicate(this.item);
				if (Array.isArray(itemData.system[type])) {
					itemData.system[type].splice(key, 1);
					await this.item.update(itemData);
				}
				this.render();
				return;
			}
						
			return;
		}    
		
		const itemid = dataset.itemid;
		const item = await this.actor.getEmbeddedDocument("Item", itemid);
		const namn = item ? (game.i18n.has(item.name) ? game.i18n.localize(item.name) : item.name) : "";

        if (!item) {
            return;
		}

		// gäller item i sig
        const performDelete = await new Promise((resolve) => {
            Dialog.confirm({
                title: game.i18n.localize("eon.dialogs.tarBort") + " " + namn,
                yes: () => resolve(true),
                no: () => resolve(false),
                content: "Är du säker du vill ta bort " + namn,
            });
        });

        if (!performDelete) {
            return;
		}

		// föremålet är en förvaring som kan innehålla utrustning
		if (item.system.installningar?.forvaring) {
			const containedItems = (this.actor?.items || []).filter(i => i.system.installningar.forvaringid == item._id);

			// rensa kopplingen till förvaringen
			for (const foremal of containedItems) {
				const itemData = foundry.utils.duplicate(foremal);
				itemData.system.installningar.forvaringid = "";
				await foremal.update(itemData);
			}
		}

		await this.actor.deleteEmbeddedDocuments("Item", [itemid]);        
	}

	// ta ut ett föremål från en förvaring
	async _onItemPull(event) {
		event.preventDefault();

		const element = event.currentTarget;
		const dataset = element.dataset;  

		const itemid = dataset.itemid;
		const item = await this.actor.getEmbeddedDocument("Item", itemid);

		const itemData = foundry.utils.duplicate(item);
		itemData.system.installningar.forvaringid = "";
		await item.update(itemData);

		this.render();
	}

	async _onWeaponCountChange(event) {
		event.preventDefault();

		if (!this.actor) return;

		const element = event.currentTarget;
		const dataset = element.dataset;
		const itemId = dataset.itemid;
		const action = dataset.action;

		const item = this.actor.items.get(itemId);
		if (!item) return;

		const itemData = item.toObject();

		if (action === "increase") {
			itemData.system.antal += 1;
		} else if (action === "decrease" && itemData.system.antal > 0) {
			itemData.system.antal -= 1;
		}

		await item.update(itemData);
		this.render();
	}

	async _ticValueUp(event) {
		event.preventDefault();
		const element = event.currentTarget;
		const dataset = element.dataset;
		const source = dataset.source;
		const itemData = foundry.utils.duplicate(this.item);

		// rustning
		if (source === 'armor') {
			const kroppsdel = dataset.kroppsdel;
			const property = dataset.property;
			
			const kroppsdelIndex = itemData.system.kroppsdel.findIndex(k => k.kroppsdel === kroppsdel);
			if (kroppsdelIndex !== -1) {
				itemData.system.kroppsdel[kroppsdelIndex][property]++;
			}
			
			await this.item.update(itemData);
			return;
		}
		// egenskaper
		if (source === 'egenskaper') {
			if (dataset.action != undefined) {
				// lägga till en varelseegenskap till ett vapen
				if ((dataset.action == "add") && (this.actor.type.toLowerCase() == "varelse")) {
					const itemid = dataset.itemid;
					const item = await this.actor.getEmbeddedDocument("Item", itemid);

					let egenskap = {
						uuid: "",
						_id: item._id,
						label: item.name, 
						namn: item.system.id, 
						varde: item.system.niva, 
						beskrivning: item.system.beskrivning,
						harniva: item.system.installningar.harniva
					};
	
					itemData.system.egenskaper.push(egenskap);		
					await this.item.update(itemData);
					this.render();
				}				

				return;
			}

			const key = dataset.key;
			const property = dataset.property;

			itemData.system[source][key][property]++;

			await this.item.update(itemData);
			return;
		}

		const property = dataset.property;
		// Plusikonen återanvänds av knappar som inte styr ett värde, t.ex. "lägg till effekt".
		if (!property) return;

		const fields = property.split(".");

		// bonus
		if (fields.length == 1) {
			itemData.system[property].bonus += 1;

			if (itemData.system[property].bonus > 3)  {
				itemData.system[property].tvarde += 1;
				itemData.system[property].bonus = 0;
			}
		}
		// grundegenskaper
		else if (fields.length == 3) {
			itemData.system[fields[0]][fields[1]][fields[2]].bonus += 1;

			if (itemData.system[fields[0]][fields[1]][fields[2]].bonus > 3)  {
				itemData.system[fields[0]][fields[1]][fields[2]].tvarde += 1;
				itemData.system[fields[0]][fields[1]][fields[2]].bonus = 0;
			}

			itemData.system[fields[0]][fields[1]].totalt = await CalculateHelper.BeraknaTotaltVarde(itemData.system[fields[0]][fields[1]]);
		}       

		await this.item.update(itemData);
		this.render();
	}

	async _ticValueDown(event) {
		event.preventDefault();

		const element = event.currentTarget;
		const dataset = element.dataset;
		const itemData = foundry.utils.duplicate(this.item);

		if (dataset.source === 'armor') {
			const kroppsdel = dataset.kroppsdel;
			const property = dataset.property;
			
			const kroppsdelIndex = itemData.system.kroppsdel.findIndex(k => k.kroppsdel === kroppsdel);
			if (kroppsdelIndex !== -1) {
				// Ensure we don't go below 0
				itemData.system.kroppsdel[kroppsdelIndex][property] = 
					Math.max(0, itemData.system.kroppsdel[kroppsdelIndex][property] - 1);
			}
			
			await this.item.update(itemData);
			return;
		}

		const property = dataset.property;
		if (!property) return;

		const fields = property.split(".");

		// bonus
		if (fields.length == 1) {
			itemData.system[property].bonus -= 1;
			if (itemData.system[property].bonus < -3) {
			 	itemData.system[property].tvarde -= 1;
				itemData.system[property].bonus = 0;
			}
		}
		// grundegenskaper
		else if (fields.length == 3) {
			itemData.system[fields[0]][fields[1]][fields[2]].bonus -= 1;
	
			if (itemData.system[fields[0]][fields[1]][fields[2]].bonus < -1) {
				itemData.system[fields[0]][fields[1]][fields[2]].tvarde -= 1;
				itemData.system[fields[0]][fields[1]][fields[2]].bonus = 3;
			}

			if (itemData.system[fields[0]][fields[1]][fields[2]].tvarde < 0) {
				itemData.system[fields[0]][fields[1]][fields[2]].tvarde = 0;
				itemData.system[fields[0]][fields[1]][fields[2]].bonus = 0;
			}

			if ((fields[0] == "grundegenskaper") && (fields[2] == "grund")) {
				itemData.system[fields[0]][fields[1]].totalt = await CalculateHelper.BeraknaTotaltVarde(itemData.system[fields[0]][fields[1]]);
			}			
		}

		await this.item.update(itemData);

		this.render();
	}

	async _setSvarighet(event) {
		event.preventDefault();

		const element = event.currentTarget;
		const dataset = element.dataset;
		const itemData = foundry.utils.duplicate(this.item);

		if (!this.item.isEon5) {
			itemData.system.installningar.lattlard = false;
			itemData.system.installningar.svarlard = false;
			itemData.system.installningar.normal = true;

			if ((dataset.value == "S") && (!this.item.system.installningar.svarlard)) {
				itemData.system.installningar.svarlard = true;
				itemData.system.installningar.normal = false;
			}
			if ((dataset.value == "L") && (!this.item.system.installningar.lattlard)) {
				itemData.system.installningar.lattlard = true;
				itemData.system.installningar.normal = false;
			}
		}
		else {
			if (dataset.value == "T") {
				itemData.system.installningar.talang = !itemData.system.installningar.talang;
			}
			if (dataset.value == "I") {
				itemData.system.installningar.inkompetent = !itemData.system.installningar.inkompetent;
			}
			if (dataset.value == "B") {
				itemData.system.installningar.blockering = !itemData.system.installningar.blockering;
			}
		}
		
		await this.item.update(itemData);

		this.render();
	}

	async _setVaraktighet(event) {
		event.preventDefault();

		const element = event.currentTarget;
		const dataset = element.dataset;
		const itemData = foundry.utils.duplicate(this.item);

		if (dataset.field == "varaktighet.koncentration") {
			itemData.system.varaktighet.immanent = false;
			itemData.system.varaktighet.momentan = false;
			itemData.system.varaktighet.koncentration = !this.item.system.varaktighet.koncentration;
		}
		if (dataset.field == "varaktighet.momentan") {
			itemData.system.varaktighet.immanent = false;
			itemData.system.varaktighet.momentan = !this.item.system.varaktighet.momentan;
			itemData.system.varaktighet.koncentration = false;
		}
		if (dataset.field == "varaktighet.immanent") {
			itemData.system.varaktighet.immanent = !this.item.system.varaktighet.immanent;
			itemData.system.varaktighet.momentan = false;
			itemData.system.varaktighet.koncentration = false;
		}		
		
		await this.item.update(itemData);

		this.render();
	}

	async _setValue(event) {
		event.preventDefault();

		const element = event.currentTarget;
		const dataset = element.dataset;
		const itemData = foundry.utils.duplicate(this.item);		

		if (dataset.dtype.toLowerCase() == "boolean") {
			const fields = dataset.field.split(".");			

			if (fields.length == 1) {
				const value = itemData.system[fields[0]];

				// om man valt hantverk, expertis, förmåga eller kännetecken så ska de andra två avmarkeras automatiskt
				if ((fields === "hantverk") || (fields === "expertis") || (fields === "kannetecken") || (fields === "formaga")) {
					itemData.system.hantverk = false;
					itemData.system.expertis = false;
					itemData.system.kannetecken = false;
					itemData.system.formaga = false;
				}

				itemData.system[fields[0]] = !value;

				// Förmågor kan inte ha Talang (Rollpersonen kap. 8–9), så en osynlig talang rensas.
				if ((fields[0] === "formaga") && itemData.system.formaga && itemData.system.installningar) {
					itemData.system.installningar.talang = false;
				}
			}
			else if (fields.length == 2) {
				itemData.system[fields[0]][fields[1]] = !itemData.system[fields[0]][fields[1]];
			}
		}
		else if (dataset.dtype.toLowerCase() == "number") {
			if (dataset.field == "egenskaper") {
				const egenskaper = [];

				for (const egenskap of itemData.system.egenskaper) {
					if (egenskap.namn == dataset.name) {
						const component = "egenskap_" + dataset.name;
        				const egenskapInput = document.getElementById(component);
						egenskap.varde = parseInt(egenskapInput.value);
					}

					egenskaper.push(egenskap);
				}

				itemData.system.egenskaper = egenskaper;
			}
		}

		// om man klickar bort att det är en aspekt så behöver typen rensas.
		if ((dataset.field == "aspekt") && (!itemData.system[dataset.field])) {
			itemData.system.id = "";
		}

		await this.item.update(itemData);
		this.render();
	}

	async _setMysterieMoment(event) {
		event.preventDefault();
		const element = event.currentTarget;
		const dataset = element.dataset;

		const key = dataset.key;
		const property = dataset.egenskap;

		const component = "object." + property + "_" + key;
        const momentInput = document.getElementById(component);

        let newValue = "";

		if (property == "svarighet") {
			newValue = parseInt(momentInput.value);
		}
		else if (property == "huvud") {
			newValue = !(momentInput.value == "true");
		}
		else {
			newValue = momentInput.value;
		}

		const itemData = foundry.utils.duplicate(this.item);
		itemData.system.moment[key][property] = newValue;
		await this.item.update(itemData);

		this.render();
	}

	async _setRitualData(event, key) {
		const itemData = foundry.utils.duplicate(this.item);
		
		// Ensure ritual array exists
		if (!itemData.system.ritual) {
			itemData.system.ritual = [];
		}

		// Get current ritual or create new one
		const ritual = itemData.system.ritual[key] || {
			namn: "",
			bonus: 0,
			overtag: 0,
			kostnad: 0,
			tid: "",
			moment: []
		};

		if (ritual.editera) {
			// Update basic fields
			const fields = {
				namn: "ritual.namn",
				bonus: "ritual.bonus",
				overtag: "ritual.overtag",
				kostnad: "ritual.kostnad",
				tid: "ritual.tid"
			};

			for (const [field, elementId] of Object.entries(fields)) {
				const element = document.getElementById(elementId);
				if (element) {
					ritual[field] = element.type === "number" ? 
						(parseInt(element.value) || 0) : 
						element.value;
				}
			}

			// Handle moments
			if (!ritual.moment) {
				ritual.moment = [{
					grupp: "mystik",
					fardighet: "Cermoni"
				}];
			}

			for (let i = 0; i < ritual.moment.length; i++) {
				const gruppElement = document.getElementById(`ritual.momentgrupp_${i}`);
				const momentElement = document.getElementById(`ritual.moment_${i}`);
				
				if (gruppElement && momentElement) {
					const grupp = gruppElement.value;
					const fardighet = momentElement.value;

					if (grupp && grupp !== "- Välj -") {
						ritual.moment[i].grupp = grupp;
						if (fardighet && fardighet !== "- Välj -") {
							ritual.moment[i].fardighet = fardighet;
						}
					}
				}
			}
		}

		// Update the specific ritual in the array
		itemData.system.ritual[key] = ritual;

		// Create the update object with the correct path
		const update = {
			"system.ritual": itemData.system.ritual
		};

		await this.item.update(itemData);
	}

	/* when selecting what group an item belongs too */
	async _onsheetChange(event) {
		event.preventDefault();

		const element = event.currentTarget;
		const dataset = element.dataset;
		const source = dataset.source;

		if (source == "valuta") {
			const selectedCurrencyName = element.value;
			const currencyData = CONFIG.EON.datavaluta.valuta[selectedCurrencyName.toLowerCase()];
			
			if (!currencyData) {
				ui.notifications.error(game.i18n.localize("eon.messages.valutanHittadesInte"));
				return;
			}
			
			const itemData = foundry.utils.duplicate(this.item);
			itemData.name = currencyData.namn;
			itemData.system.metall = currencyData.metall;
			itemData.system.silver_varde = currencyData.silver_varde;
			itemData.system.vikt = currencyData.vikt;
			itemData.system.ursprung = currencyData.ursprung;
			itemData.system.antal = this.item.system.antal || 0;
			
			await this.item.update(itemData);
			this.render();
			
			return;
		}

		if (source == "armor") {
			const rustningsmall = element.value;
			let hugg = 0;
			let kross = 0;
			let stick = 0;
			let belastning = 0;
			let namn = "";

			const kroppsdel = dataset.kroppsdel;
			const itemData = foundry.utils.duplicate(this.item);
			itemData.system.belastning = 0;
			itemData.system.tacker = "";

			if (rustningsmall != "") {
				const rustningsmaterial = this.item.isEon5
					? CONFIG.EON?.forsvar5?.rustningsmaterial
					: CONFIG.EON?.forsvar?.rustningsmaterial;
				const rustning = rustningsmaterial?.[rustningsmall];
				if (!rustning) {
					ui.notifications.warn(game.i18n.localize("eon.messages.rustningsmaterialSaknas") || "Rustningsmaterial hittades inte.");
					return;
				}

				hugg = rustning.hugg;
				kross = rustning.kross;
				stick = rustning.stick;
				belastning = rustning.belastning * game.EON.CONFIG.kroppsdelsfaktor[kroppsdel];
				namn = rustning.namn;
			}

			for (const kroppsdelRad of itemData.system.kroppsdel) {
				if (kroppsdelRad.kroppsdel == kroppsdel) {
					kroppsdelRad.material = rustningsmall;
					kroppsdelRad.hugg = hugg;
					kroppsdelRad.kross = kross;
					kroppsdelRad.stick = stick;
					kroppsdelRad.belastning = belastning;
				}

				itemData.system.belastning += kroppsdelRad.belastning;
				if (kroppsdelRad.material != "") {
					if (itemData.system.tacker == "") {
						itemData.system.tacker = game.i18n.localize(kroppsdelRad.namn);
					}
					else {
						itemData.system.tacker += ", " + game.i18n.localize(kroppsdelRad.namn).toLowerCase();
					}
				}
			}

			await this.item.update(itemData);
			this.render();

			return;
		}

		if (source == "moment") {
			await this._setMysterieMoment(event);

			return;
		}

		if (source == "aspekt") {
			let value = element.value;

			const itemData = foundry.utils.duplicate(this.item);
			itemData.name = game.EON.CONFIG.aspekter[value];
			itemData.system.id = value;
			await this.item.update(itemData);
			this.render();

			return;
		}

		if (source == "ritual") {
			const key = parseInt(this.selectedRitual);

			await this._setRitualData(event, key);

			return;
		}

		ui.notifications.error(game.i18n.localize("eon.messages.saknarOnsheetChangeSource"));
	}

	async _onSkillImprove(event) {
		event.preventDefault();

		const itemDisplayName = game.i18n.has(this.item.name) ? game.i18n.localize(this.item.name) : this.item.name;
		const itemData = foundry.utils.duplicate(this.item);
		const roll = new DiceRollContainer(this.actor, game.EON.CONFIG);
		
		const isEffectivelyLattlard = itemData.system.installningar.lattlard || 
									 itemData.system.expertis || 
									 itemData.system.kannetecken || 
									 itemData.system.hantverk;

		let improveThreshold;

		if (isEffectivelyLattlard && !itemData.system.installningar.lattlard) {
			const originalLattlard = itemData.system.installningar.lattlard;
			itemData.system.installningar.lattlard = true;
			improveThreshold = CalculateHelper.CalculateImproveDifficulty(this.actor, itemData);
			itemData.system.installningar.lattlard = originalLattlard;
		} 
		else {
			improveThreshold = CalculateHelper.CalculateImproveDifficulty(this.actor, itemData);
		}

		roll.typeroll = CONFIG.EON.slag.fardighet;
		roll.action = `Förbättringsslag ${itemDisplayName}`;
		roll.number = itemData.system.varde.tvarde;
		roll.bonus = itemData.system.varde.bonus;
		roll.svarighet = parseInt(improveThreshold);

		const total = await RollDice(roll);

		let improvementMessage = "";
		if (this.actor.system.fardigheter[itemData.system.grupp].erf > 0) {
			const tvarde = itemData.system.varde.tvarde;
			const bonus = itemData.system.varde.bonus;
			const gruppKey = itemData.system.grupp;
			const currentErf = this.actor.system.fardigheter[gruppKey].erf;

			if (tvarde === 0 && bonus === 0) {
				// Special case for skills with value 0
				if (currentErf >= 4) {
					await this.actor.update({
						[`system.fardigheter.${gruppKey}.erf`]: Math.max(currentErf - 4, 0)
					});

					const improvementResult = await this._improveSkillToRankTwo();

					if (improvementResult) {
						const { oldTvarde, oldBonus, newTvarde, newBonus } = improvementResult;
						const oldValueStr = formatSkillValue(oldTvarde, oldBonus);
						const newValueStr = formatSkillValue(newTvarde, newBonus);
						
						improvementMessage = `Färdigheten <b>${itemDisplayName}</b> har förbättrats från ${oldValueStr} till ${newValueStr}!<br>
											 Fyra erfarenhetspoäng har förbrukats.`;
					} else {
						improvementMessage = `Ett fel uppstod när färdigheten skulle förbättras.`;
					}
				} else {
					improvementMessage = `För att förbättra färdigheten <b>${itemDisplayName}</b> från 0 till 2T6 krävs 4 erfarenhetspoäng.`;
				}
			} else {
				await this.actor.update({
					[`system.fardigheter.${gruppKey}.erf`]: Math.max(currentErf - 1, 0)
				});

				if (total >= improveThreshold) {
					const improvementResult = await this._improveSkill(itemData);

					if (improvementResult) {
						const { oldTvarde, oldBonus, newTvarde, newBonus } = improvementResult;
						const oldValueStr = formatSkillValue(oldTvarde, oldBonus);
						const newValueStr = formatSkillValue(newTvarde, newBonus);

						improvementMessage = `Tärningsslaget (${total}) är <b>högre</b> än svårighetsgraden (${improveThreshold}).<br>
											Färdigheten <b>${itemDisplayName}</b> ökade från ${oldValueStr} till ${newValueStr}.`;
					} else {
						improvementMessage = `Kunde inte hitta färdigheten <b>${itemDisplayName}</b> för att förbättra.`;
					}
				} else {
					improvementMessage = `Tärningsslaget (${total}) är <b>lägre</b> än svårighetsgraden (${improveThreshold}).<br>
										Färdigheten <b>${itemDisplayName}</b> förbättrades inte.`;
				}
				improvementMessage += `<br>En erfarenhetspoäng har förbrukats.`;
			}

			const chatContent = `${roll.description}${improvementMessage}`;

			await ChatMessage.create({
				content: chatContent,
					speaker: ChatMessage.getSpeaker({ actor: this.actor })
			});
		}		

		this.render();
	}

	async _improveSkill(item) {
		let oldTvarde = item.system.varde.tvarde;
		let oldBonus = item.system.varde.bonus;

		let tvarde = oldTvarde;
		let bonus = oldBonus;

		bonus += 1;
		if (bonus > 3) {
			tvarde += 1;
			bonus = bonus - 4; // Reset bonus and increase dice
		}

		await this.item.update({
			"system.varde.tvarde": tvarde,
			"system.varde.bonus": bonus
		});

		return {
			oldTvarde,
			oldBonus,
			newTvarde: tvarde,
			newBonus: bonus
		};
    }

    async _improveSkillToRankTwo() {
		const oldTvarde = this.item.system.varde.tvarde;
		const oldBonus = this.item.system.varde.bonus;

		await this.item.update({
			"system.varde.tvarde": 2,
			"system.varde.bonus": 0
		});

		return {
			oldTvarde,
			oldBonus,
			newTvarde: 2,
			newBonus: 0
		};
    }

	async _setCurrency(event) {
		event.preventDefault();
		const currencyKey = event.currentTarget.value.toLowerCase();
		const currencyData = CONFIG.EON.datavaluta.valuta[currencyKey];
		
		if (currencyData) {
			const itemData = {
				name: currencyData.namn,
				system: {
					ursprung: currencyData.ursprung,
					metall: currencyData.metall,
					silver_varde: currencyData.silver_varde,
					vikt: currencyData.vikt,
					antal: this.item.system.antal || 0
				}
			};
			
			await this.item.update(itemData);
			this.render();
		}
	}

	async _updateRitualFields(event) {
		if (this.selectedRitual !== -1) {
			const itemData = this.item.system.ritual[this.selectedRitual];
			if (itemData) {
				const fields = {
					"ritual.namn": itemData.namn,
					"ritual.bonus": itemData.bonus,
					"ritual.overtag": itemData.overtag,
					"ritual.kostnad": itemData.kostnad,
					"ritual.tid": itemData.tid
				};

				for (const [id, value] of Object.entries(fields)) {
					const element = document.getElementById(id);
					if (element) {
						element.value = value;
					}
				}
			}
		}
	}

	/* När man kryssar i en checkbox */
	async _onModifieraChange(event) {
		event.preventDefault();
		
		const element = event.currentTarget;	

		if (element.dataset.kroppsdel != undefined) {
			const isChecked = element.checked;
			const kroppsdel = element.dataset.kroppsdel;
			const itemData = foundry.utils.duplicate(this.item);
			
			const kroppsdelIndex = itemData.system.kroppsdel.findIndex(k => k.kroppsdel === kroppsdel);
			if (kroppsdelIndex !== -1) {
				itemData.system.kroppsdel[kroppsdelIndex].modifiera = isChecked;
			}

			await this.item.update(itemData);
		}
		else {
			const itemData = foundry.utils.duplicate(this.item);
			let varde = itemData.system[element.dataset.type][element.dataset.key];

			if (element.dataset.dtype == "Boolean") {
				itemData.system[element.dataset.type][element.dataset.key] = !varde;
			}

			await this.item.update(itemData);
		}		
		
		this.render();
	}

	async _onReductionChange(event) {
		event.preventDefault();
		
		const newReduction = Math.max(0, Number(event.currentTarget.value) || 0);
		const itemData = this.item.toObject();
		
		// Update the reduction value
		itemData.system.belastning_reduction = newReduction;
		
		// Calculate total belastning
		const baseWeight = this.item.system.kroppsdel.reduce(
			(sum, kroppsdel) => sum + (kroppsdel.belastning || 0),
			0
		);
		itemData.system.belastning = Math.max(0, baseWeight - newReduction);
		
		// Update both the item and the display
		await this.item.update(itemData);
		this.render(true);
	}
}

// Helper function to format skill values
function formatSkillValue(tvarde, bonus) {
    if (bonus === 0) {
        return `${tvarde}T6`;
    } else if (bonus > 0) {
        return `${tvarde}T6+${bonus}`;
    } else {
        return `${tvarde}T6${bonus}`;
    }
}
