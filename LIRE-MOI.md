# Vocal Walls | Version web et API

Cette version réunit le studio de la copie locale basée sur b726086 et le fond de
secours de fb68cc0. Le site ouvre la carte. Le menu donne accès à la présentation,
aux extraits de Paris et à Fribourg. Les liens #features, #stats et #note=demo_quais
fonctionnent aussi dans le sous-dossier /audio-geo-notes/. Aucun compte nécessaire pour l'essai.

## Ouvrir sur ce PC

Lance **Ouvrir Vocal Walls.cmd**, puis laisse la fenêtre ouverte. Le site est à
http://127.0.0.1:4173/ dans ton navigateur. Ferme le serveur avec Ctrl+C dans cette fenêtre.
Sur une nouvelle machine, utilise Node.js 22 ou plus récent et
`npm ci --prefix backend --ignore-scripts` depuis la racine d'une copie neuve.
Alternative au double-clic : `npm run preview --prefix backend`.

Les six compositions originales de démonstration sont placées à Paris. Deux partagent le
même point sur le pont Louis-Philippe. Clique sur 2 pour les ouvrir. Tu peux aussi choisir
un son dans la liste, utiliser le clavier, déplacer la carte ou cliquer sur Centrer.
Le plan des rues nécessite internet. Si OpenStreetMap et CARTO sont injoignables,
la carte garde sa position et affiche un plan simplifié de Paris, des contours à
petite échelle et des repères géographiques. Le bouton Réessayer rétablit les rues
si le réseau le permet. Pour publier un essai, accorde la position et le micro
dans le navigateur. Pour deux utilisateurs distincts, ouvre une fenêtre privée en plus.
Si ton GPS te place ailleurs, choisis Centrer dans chaque fenêtre.

Le lanceur ignore volontairement la configuration de production. Les fichiers de la
session locale sont dans `.local/preview`. Ils survivent à l'arrêt du serveur et ne font
pas partie des archives. Une épingle privée ne survit pas à un rechargement. Télécharge
ton son avant si tu veux le garder. Les données des essais automatisés sont séparées.

## Site statique

La livraison web statique fonctionne sans API (extraits, micro, épingles privées et
téléchargement). Pour la connecter, renseigner dans **config.js** la valeur de
**VOCAL_WALLS_API_BASE** une fois l'adresse HTTPS validée. Le site doit être servi par
HTTP local ou HTTPS et non par ouverture directe de index.html.
Conserver index.html, manifest.json, config.js, assets/, vendor/, css/ et js/ ensemble.
Le menu « Le projet Vocal Walls » présente le concept sans quitter la carte.
En mode privé, le bouton micro ouvre l'enregistrement. Sélectionne « Choisir sur la carte »
pour placer ton son, ou utilise le centre de la vue. Consulte **DEPLOYMENT.md** pour le serveur.
Aucun transfert automatique des sons locaux vers la production.

## Vérifier la version

Depuis la racine, lance `npm test --prefix backend`. Le contrôle de l’interface
`node tests/web.cjs` demande Playwright avec Chromium. La variable CHROME_PATH peut
désigner un navigateur déjà installé. Les tests utilisent deux sessions, une position
et un micro simulés, des tuiles simulées ou bloquées et une base temporaire distincte.
Les captures locales restent dans .local/screens/.

## Limites de la phase d'essai

L'identité dépend du stockage du navigateur, sans compte. Le contrôle de déplacement
compare les positions déclarées, sans attestation du GPS. Le direct utilise des segments
de cinq secondes, il ne constitue pas un enregistrement intégral. Le stockage JSON nécessite
un serveur unique avec un disque durable. Avant une ouverture large, prévoir sauvegardes,
surveillance, quotas et identité renforcée.
