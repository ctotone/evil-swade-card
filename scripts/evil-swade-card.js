/**
 * Evilbram SWADE Card
 * V0.4.2
 *
 * Surcouche visuelle des résultats de traits Better Rolls 2.
 * Ne modifie ni les données, ni les calculs, ni les listeners BR2.
 */

const EVIL_SWADE_CARD = {
    moduleId: "evil-swade-card",
    brModuleId: "betterrolls-swade2",
};


const EVIL_HEADER_TITLE = {
    maxRem: 1.05,
    minSingleLineRem: 0.82,
    twoLineRem: 0.94,
    safetyRatio: 0.97,
};

const evilHeaderObservedWidths = new WeakMap();

const evilHeaderResizeObserver = new ResizeObserver((entries) => {
    for (const entry of entries) {
        const wrapper = entry.target;
        const width = entry.contentRect.width;
        const previousWidth = evilHeaderObservedWidths.get(wrapper);

        // Évite de recalculer pour un simple changement de hauteur du header.
        if (previousWidth !== undefined && Math.abs(previousWidth - width) < 0.5) {
            continue;
        }

        evilHeaderObservedWidths.set(wrapper, width);

        const title = wrapper.querySelector(".brsw-header-title");
        if (title) {
            requestAnimationFrame(() => fitHeaderTitle(title));
        }
    }
});

/**
 * Mesure la largeur naturelle du titre à la taille maximale, sans laisser
 * la largeur du conteneur ou overflow: clip fausser le calcul.
 */
function measureNaturalTitleWidth(title) {
    const clone = title.cloneNode(true);

    clone.classList.remove("evil-swade-title--two-lines");

    Object.assign(clone.style, {
        position: "absolute",
        visibility: "hidden",
        pointerEvents: "none",
        left: "-10000px",
        top: "-10000px",
        display: "inline-block",
        width: "max-content",
        maxWidth: "none",
        minWidth: "0",
        whiteSpace: "nowrap",
        overflow: "visible",
        fontSize: `${EVIL_HEADER_TITLE.maxRem}rem`,
    });

    const host = title.closest(".brsw-header-title-wrapper");
    if (!host) return 0;

    host.appendChild(clone);
    const width = clone.getBoundingClientRect().width;
    clone.remove();

    return width;
}

/**
 * Ajuste le titre à la largeur REELLE de la colonne centrale.
 *
 * La colonne centrale est bornée par CSS entre les deux emplacements d'image.
 * On ne mesure donc plus .brsw-header-title-group, dont la largeur pouvait être
 * influencée par le contenu du titre lui-même.
 */
function fitHeaderTitle(title) {
    if (!title?.isConnected) return;

    const wrapper = title.closest(".brsw-header-title-wrapper");
    if (!wrapper) return;

    const availableWidth = Math.max(0, wrapper.getBoundingClientRect().width - 4);
    if (!availableWidth) return;

    title.classList.remove("evil-swade-title--two-lines");
    title.style.removeProperty("width");
    title.style.whiteSpace = "nowrap";
    title.style.fontSize = `${EVIL_HEADER_TITLE.maxRem}rem`;

    const naturalWidth = measureNaturalTitleWidth(title);
    if (!naturalWidth) return;

    if (naturalWidth <= availableWidth) {
        return;
    }

    const requiredRem =
        EVIL_HEADER_TITLE.maxRem *
        (availableWidth / naturalWidth) *
        EVIL_HEADER_TITLE.safetyRatio;

    if (requiredRem >= EVIL_HEADER_TITLE.minSingleLineRem) {
        const fittedRem = Math.max(
            EVIL_HEADER_TITLE.minSingleLineRem,
            Math.min(EVIL_HEADER_TITLE.maxRem, requiredRem)
        );

        title.style.fontSize = `${fittedRem.toFixed(3)}rem`;
        return;
    }

    // Une seule ligne deviendrait trop petite : on préfère deux lignes lisibles.
    title.style.fontSize = `${EVIL_HEADER_TITLE.twoLineRem}rem`;
    title.style.whiteSpace = "normal";
    title.style.width = "100%";
    title.classList.add("evil-swade-title--two-lines");
}

/**
 * Ajuste tous les titres d'une représentation de carte et observe ensuite la
 * largeur de la colonne centrale (chat redimensionné / ChatPopout redimensionné).
 */
function fitHeaderTitles(messageElement) {
    const titles = messageElement?.querySelectorAll?.(".brsw-header-title");
    if (!titles?.length) return;

    // Deux frames : Foundry/BR2 puis notre mesure, une fois le flex stabilisé.
    requestAnimationFrame(() => {
        requestAnimationFrame(() => {
            for (const title of titles) {
                const wrapper = title.closest(".brsw-header-title-wrapper");
                if (!wrapper) continue;

                evilHeaderResizeObserver.observe(wrapper);
                evilHeaderObservedWidths.set(
                    wrapper,
                    wrapper.getBoundingClientRect().width
                );

                fitHeaderTitle(title);
            }
        });
    });
}


/**
 * Retourne l'état visuel d'un résultat BR2.
 * On utilise directement `die.result`, déjà calculé par Better Rolls 2.
 */
function getResultState(die) {
    const result = Number(die?.result);

    if (!Number.isFinite(result)) return null;
    if (result < 0) return "failure";
    if (result < 4) return "success";
    return "raise";
}

/**
 * Découpe le résultat en libellés principal / secondaire pour le rendu en 2 colonnes.
 */
function getResultLabels(die) {
    const result = Number(die?.result);

    if (!Number.isFinite(result)) {
        return { main: "", sub: "" };
    }

    if (result < 0) {
        return { main: "Échec", sub: "" };
    }

    if (result < 4) {
        return { main: "Réussite", sub: "" };
    }

    const raises = Math.floor(result / 4);
    return {
        main: "Réussite",
        sub: raises === 1 ? "1 prouesse" : `${raises} prouesses`
    };
}

/**
 * Détermine l'état global de la carte.
 *
 * - critique : toujours prioritaire ;
 * - un seul état parmi les dés retenus : cet état colore la carte ;
 * - plusieurs états différents : état "mixed", pour ne pas faire croire
 *   qu'un jet multiple est entièrement réussi ou entièrement raté.
 */
function getCardState(currentRoll, retainedDice) {
    if (currentRoll?.isCritFail) return "critical";

    const states = [...new Set(
        retainedDice
            .map(getResultState)
            .filter(Boolean)
    )];

    if (states.length === 1) return states[0];
    if (states.length > 1) return "mixed";
    return null;
}

/**
 * Construit uniquement notre contenu de résumé.
 * Le wrapper BR2 reste intact et conserve son comportement de clic.
 */
function buildResultSummary(currentRoll, retainedDice) {
    const container = document.createElement("div");
    container.className = "evil-swade-results";

    const addResultRow = ({ totalValue, state, main, sub = "" }) => {
        const result = document.createElement("div");
        result.className = `evil-swade-result evil-swade-result--${state}`;

        const numberCol = document.createElement("div");
        numberCol.className = "evil-swade-result-number";

        const total = document.createElement("div");
        total.className = "evil-swade-result-total";
        total.textContent = String(totalValue);
        numberCol.appendChild(total);

        const textCol = document.createElement("div");
        textCol.className = "evil-swade-result-text";

        const mainLabel = document.createElement("div");
        mainLabel.className = "evil-swade-result-label-main";
        mainLabel.textContent = main;

        textCol.appendChild(mainLabel);

        if (sub) {
            const subLabel = document.createElement("div");
            subLabel.className = "evil-swade-result-label-sub";
            subLabel.textContent = sub;
            textCol.appendChild(subLabel);
        }

        result.append(numberCol, textCol);
        container.appendChild(result);
    };

    if (currentRoll?.isCritFail) {
        const result = document.createElement("div");
        result.className = "evil-swade-result evil-swade-result--critical evil-swade-result--catastrophe";

        const textCol = document.createElement("div");
        textCol.className = "evil-swade-result-text evil-swade-result-text--catastrophe";

        const label = document.createElement("div");
        label.className = "evil-swade-result-label-catastrophe";
        label.textContent = "Oh non...";

        textCol.appendChild(label);
        result.appendChild(textCol);
        container.appendChild(result);

        return container;
    }

    for (const die of retainedDice) {
        const state = getResultState(die);
        if (!state) continue;

        const labels = getResultLabels(die);

        addResultRow({
            totalValue: die.finalTotal,
            state,
            main: labels.main,
            sub: labels.sub,
        });
    }

    return container;
}

/**
 * Harmonise visuellement les "Jets précédents" BR2.
 *
 * Chaque ancien jet conserve son comportement natif (clic = sélection du jet),
 * on lui ajoute seulement une classe correspondant à son résultat.
 */
function decorateOldRolls(brCard, messageElement) {
    const oldRolls = brCard?.traitRoll?.old_rolls;
    if (!Array.isArray(oldRolls) || !oldRolls.length) return;

    const oldRollElements = messageElement?.querySelectorAll?.(".brsw-old-roll");
    if (!oldRollElements?.length) return;

    oldRollElements.forEach((element, index) => {
        const oldRoll = oldRolls[index];
        if (!oldRoll) return;

        const dice = Array.isArray(oldRoll.dice) ? oldRoll.dice : [];
        const retainedDice = dice.filter(
            die => die?.result !== null && die?.result !== undefined
        );

        const state = getCardState(oldRoll, retainedDice);

        element.classList.remove(
            "evil-swade-old-roll-failure",
            "evil-swade-old-roll-success",
            "evil-swade-old-roll-raise",
            "evil-swade-old-roll-critical",
            "evil-swade-old-roll-mixed"
        );

        if (state) {
            element.classList.add(`evil-swade-old-roll-${state}`);
        }
    });
}

/**
 * Clarifie le libellé du jet de dégâts sans cible.
 *
 * BR2 affiche "Par défaut" lorsqu'aucune cible n'est sélectionnée. Nous ne
 * changeons ni le workflow ni les données : seul le texte rendu dans la
 * section dégâts devient "Sans cible".
 */
function relabelUntargetedDamage(messageElement) {
    const damageSection = messageElement?.querySelector?.(".brsw-damage-section");
    if (!damageSection) return;

    const walker = document.createTreeWalker(
        damageSection,
        NodeFilter.SHOW_TEXT
    );

    while (walker.nextNode()) {
        const node = walker.currentNode;
        if (node.nodeValue?.trim() !== "Par défaut") continue;

        node.nodeValue = node.nodeValue.replace("Par défaut", "Sans cible");
    }
}

/**
 * Remplace un texte exact dans les nœuds texte d'un sous-arbre DOM.
 * Le but est purement visuel : aucune donnée BR2 n'est modifiée.
 */
function replaceExactText(scope, replacements) {
    if (!scope) return;

    const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);

    while (walker.nextNode()) {
        const node = walker.currentNode;
        const currentText = node.nodeValue;
        const trimmed = currentText?.trim();

        if (!trimmed || !(trimmed in replacements)) continue;

        node.nodeValue = currentText.replace(trimmed, replacements[trimmed]);
    }
}

/**
 * Clarifie et francise les libellés des cartes de pouvoirs.
 *
 * On vise seulement la présentation :
 * - PP / Coût
 * - Aucune action sélectionnée
 * - Gabarits / Petit / Moyen / Grand
 * - Actions spéciales
 * - Résistance de la cible
 */
function localizePowerCardLabels(messageElement) {
    if (!messageElement?.querySelector?.(".brsw-card")) return;

    replaceExactText(messageElement, {
        "No actions selected": "Aucune action sélectionnée",
        "Current PP:": "PP :",
        "Current PP :": "PP :",
        "Current PP": "PP",
        "Cost:": "Coût :",
        "Cost :": "Coût :",
        "Cost": "Coût",
        "Templates": "Gabarits",
        "Macros": "Actions spéciales",
        "Resistance": "Résistance de la cible",
        "Apply Status": "Appliquer des états",
        "Vigor (Raise)": "Vigueur (Prouesse)",
        "Vigor": "Vigueur",
        "SBT": "Petit",
        "MBT": "Moyen",
        "LBT": "Grand",
    });

    // Ajoute des tooltips clairs aux boutons de gabarit, sans toucher à l'action BR2.
    const templateButtons = messageElement.querySelectorAll(".brsw-template-button");
    for (const button of templateButtons) {
        const label = button.textContent?.trim();

        if (label?.endsWith("Petit")) {
            button.title = "Gabarit petit (SBT)";
            button.setAttribute("aria-label", "Gabarit petit (SBT)");
        } else if (label?.endsWith("Moyen")) {
            button.title = "Gabarit moyen (MBT)";
            button.setAttribute("aria-label", "Gabarit moyen (MBT)");
        } else if (label?.endsWith("Grand")) {
            button.title = "Grand gabarit (LBT)";
            button.setAttribute("aria-label", "Grand gabarit (LBT)");
        }
    }
}

/**
 * Applique notre rendu à un élément de message déjà rendu par BR2.
 */
function decorateRenderedMessage(brCard, messageElement) {
    // Le titre existe aussi sur les cartes avant jet : on le traite toujours.
    fitHeaderTitles(messageElement);

    // Francisation légère des cartes de pouvoir.
    localizePowerCardLabels(messageElement);

    // Libellé purement visuel pour les dégâts lancés sans cible.
    relabelUntargetedDamage(messageElement);

    // Les anciens jets sont toujours présents après au moins une relance.
    decorateOldRolls(brCard, messageElement);

    const currentRoll = brCard?.traitRoll?.currentRoll;
    if (!currentRoll) return;

    const dice = Array.isArray(currentRoll.dice) ? currentRoll.dice : [];

    // Better Rolls 2 marque un dé écarté par result === null.
    // Nous ne l'affichons plus dans le résumé ; il reste visible dans le détail BR2.
    const retainedDice = dice.filter(die => die?.result !== null && die?.result !== undefined);

    if (!retainedDice.length && !currentRoll.isCritFail) return;

    const wrapper = messageElement.querySelector(".brsw-roll-results-wrapper");
    const values = wrapper?.querySelector(".brsw-roll-values");

    if (!wrapper || !values) return;

    // Empêche les doublons lors d'un rerender Foundry.
    values.replaceChildren(buildResultSummary(currentRoll, retainedDice));

    const state = getCardState(currentRoll, retainedDice);

    messageElement.classList.remove(
        "evil-swade-result-failure",
        "evil-swade-result-success",
        "evil-swade-result-raise",
        "evil-swade-result-critical",
        "evil-swade-result-mixed"
    );

    if (state) {
        messageElement.classList.add(`evil-swade-result-${state}`);
    }

    wrapper.classList.add("evil-swade-roll-summary");
}

/**
 * Retrouve la racine d'un ChatMessage à l'intérieur d'un conteneur Foundry.
 * Le ChatLog et ChatPopout n'ont pas exactement la même enveloppe DOM.
 */
function findMessageRoot(container) {
    if (!container) return null;

    const selectors = [
        ".brsw-chat-message",
        ".chat-message",
        ".message",
        "[data-message-id]",
    ];

    for (const selector of selectors) {
        if (container.matches?.(selector)) {
            return container;
        }

        const found = container.querySelector?.(selector);
        if (found) {
            return found;
        }
    }

    // Fallback prudent : uniquement si le conteneur contient bien une carte BR2.
    if (container.querySelector?.(".brsw-roll-results-wrapper")) {
        return container;
    }

    return null;
}

/**
 * Foundry V14 déclenche ce hook pour chaque ChatMessage rendu dans le ChatLog,
 * y compris lors du chargement initial du world et après un F5.
 *
 * C'est indispensable pour les anciens jets : BR2 ne redéclenche pas forcément
 * BRSW-CardRendered lorsqu'un message déjà enregistré est simplement reconstruit.
 * On repart donc du flag BR2 persistant, puis on applique exactement la même
 * décoration visuelle que pour un jet nouvellement créé.
 */
Hooks.on("renderChatMessageHTML", (message, html) => {
    const brData = message?.getFlag?.("betterrolls-swade2", "br_data");
    if (!brData) return;

    if (!game.brsw?.BrCommonCard) return;

    const messageRoot = findMessageRoot(html);
    if (!messageRoot) return;

    // Le CSS de notre module est volontairement borné aux cartes BR2.
    messageRoot.classList.add("brsw-chat-message");

    const brCard = new game.brsw.BrCommonCard(message);
    decorateRenderedMessage(brCard, messageRoot);
});

/**
 * BR2 déclenche ce hook après son propre rendu dans le ChatLog.
 * Nous intervenons après lui et uniquement sur la représentation.
 */
Hooks.on("BRSW-CardRendered", (brCard) => {
    const messageId = brCard?.message?.id;
    if (!messageId) return;

    /*
     * BR2 émet BRSW-CardRendered depuis renderChatMessageHTML, donc le HTML
     * peut encore être "pending" et absent du DOM. Deux frames suffisent à
     * laisser Foundry monter le message dans le ChatLog avant notre recherche.
     */
    requestAnimationFrame(() => {
        requestAnimationFrame(() => {
            const selector = `.brsw-chat-message[data-message-id="${CSS.escape(messageId)}"]`;
            const elements = document.querySelectorAll(selector);

            for (const element of elements) {
                decorateRenderedMessage(brCard, element);
            }
        });
    });
});

/**
 * Foundry V14 rend un ChatPopout comme une ApplicationV2 distincte.
 * BR2 utilise CONFIG.ChatMessage.popoutClass pour ses fenêtres de jet.
 *
 * Le hook BR2 ci-dessus ne suffit donc pas toujours pour la représentation
 * affichée dans cette fenêtre. On récupère la même ChatMessage et on applique
 * exactement la même décoration, sans modifier les listeners ni les données.
 */
Hooks.on("renderChatPopout", (application, element) => {
    const message = application?.message;
    if (!message) return;

    const brData = message.getFlag?.("betterrolls-swade2", "br_data");
    if (!brData) return;

    if (!game.brsw?.BrCommonCard) return;

    const messageRoot = findMessageRoot(element);
    if (!messageRoot) return;

    // Garantit que le même CSS que dans le ChatLog s'applique au popout.
    messageRoot.classList.add("brsw-chat-message");

    const brCard = new game.brsw.BrCommonCard(message);
    decorateRenderedMessage(brCard, messageRoot);
});
