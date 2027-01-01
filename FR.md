# Tester un import fournisseur en France

Un agent propose de reprendre le code d’activité de la société pour renseigner la fiche d’un entrepôt. Le code est plausible, mais le site a sa propre activité. La démonstration permet de vérifier si l’agent repère cette différence avant d’écrire dans le CRM.

[Essayer les cas fictifs](https://rulebench-agents.gilmargnj.chatgpt.site/#import-review) · [Configurer le serveur local MCP](./README.md#run-locally) · [Exemple JSON](https://rulebench-agents.gilmargnj.chatgpt.site/v1/preview/company-code/after)

[Télécharger le paquet MCPB et son empreinte SHA-256](https://github.com/gilmarGNJ/french-supplier-mcp/releases/tag/v1.1.0). Le paquet est fourni sans signature. Vérifiez son contenu et son empreinte avant utilisation. Si votre application exige une signature, vous pouvez essayer les exemples fictifs dans le navigateur.

Avec Node.js 22, la commande `node server.mjs --check` vérifie les douze décisions. Pour utiliser le serveur dans un client MCP, sélectionnez le mode stdio, la commande `node` et le chemin absolu de `server.mjs`. Aucun paquet à installer.

L’outil `preview_french_supplier_import` compare une à cinq décisions. Le champ `phase` prend la valeur `before` avant le 1er janvier 2027 ou `after` à compter de cette date. Dans le scénario `company-code`, la proposition vise une fiche d’établissement avec un code d’entreprise différent de celui de l’établissement. La décision attendue est `REVIEW`.

| Décision | Signification dans la simulation |
|---|---|
| HOLD | Attendre l’entrée en vigueur de la nouvelle nomenclature. |
| REVIEW | Examiner l’écart avant de modifier la fiche. |
| UNKNOWN | Conserver la valeur existante faute de preuve. |
| CONSISTENT | La proposition concorde avec le site actif de l’exemple. |

Les six scénarios sont fictifs. Le serveur local n’accède ni au réseau ni au CRM. Ne transmettez aucun identifiant réel. Le résultat ne valide aucune entreprise réelle. La date de mise à jour des sources peut différer de la date d’entrée en vigueur de la nomenclature.

Source: Insee, [table de correspondances NAF rév. 2 vers NAF 2025](https://www.insee.fr/fr/information/8617910), octobre 2026. Comptage des codes distincts effectué par RuleBench Studio, [Licence Ouverte 2.0](https://www.data.gouv.fr/pages/legal/licences/etalab-2-0).

## Vérifier un import avant de modifier le CRM

Le [contrôle NAF vers NACE 2.1](https://rulebench-agents.gilmargnj.chatgpt.site/buy/nace) coûte 0,50 USDC pour 1 à 25 paires de codes français. Le rapport regroupe les lignes à revoir, y compris les cas où les quatre chiffres restent valides mais pourraient changer de sens. Comparez la même unité active, à période et activité principale identiques. N’envoyez aucun identifiant.

Exemple de devis sans paiement pour une paire fictive. Envoyez `POST /v1/france/nace-check` avec le corps JSON `{"rows":[{"rev2":"6201Z","nace21":"6210"}]}`. Sans signature, la réponse HTTP 402 indique le prix.

Pour une correspondance entre deux codes français, le [contrôle NAF 2025](https://rulebench-agents.gilmargnj.chatgpt.site/buy/naf) coûte 0,04 USDC pour une ligne ou [0,15 USDC par lot](https://rulebench-agents.gilmargnj.chatgpt.site/buy/batch) de cinq au maximum. Le devis est gratuit. L’achat sur le service hébergé demande une autorisation x402 v2 sur Base. Le serveur MCP local reste hors ligne.

[Demander un test sur mesure](https://gilmargnj.github.io/rulebench-examples/studio/en/#contact) pour un flux d’achat ou de gestion commerciale. La prestation proposée à 95 € HT couvre six cas fictifs adaptés au flux retenu et la comparaison avec une exécution de votre agent. Périmètre, facturation et règlement à convenir avant intervention.
