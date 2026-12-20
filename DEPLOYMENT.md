# Raccordement de Vocal Walls

Le lancement local est décrit dans LIRE-MOI.md. Les adresses en example.org ci-dessous
sont fictives. Aucune configuration de serveur distant n'a été appliquée.

## 1. Inventaire et sauvegarde

Sur le VPS, vérifier le propriétaire, le domaine dédié, le proxy, le service écoutant
sur 4000 et les chemins réels de la base et des audios. Sauvegarder ensemble notes.json
et uploads pendant une pause des écritures. Vérifier une restauration sur une autre
copie. Ne pas remplacer les données de production par un répertoire vide. Ne pas lancer les
anciens scripts de provisionnement sur un serveur partagé.

Sur la **copie** de la base et des fichiers, depuis le dossier backend, utiliser
`npm run check-data -- /copie/notes.json /copie/uploads`. Ce contrôle en lecture
seule affiche des nombres sans exposer de coordonnées, titres ou identifiants.
Le code 1 indique un problème de lecture ou de structure. Le code 2 signale des
sons absents ou vides, des notes invalides, des identifiants répétés ou des
directs encore actifs. Examiner aussi les notes sans fichier et les fichiers sans
note. Un code 0 ne garantit pas que les sons sont lisibles. Écouter des échantillons
sur la restauration de test. Conserver l'original et les deux dossiers ensemble.

## 2. Un seul serveur pour la base JSON

Extraire l'archive API dans un **nouveau** dossier. Tester d'abord isolément sur un port
libre et sur une copie des données. Un processus par volume, pas de répliques.
Le backend ne requiert aucun fournisseur spécifique.

### Avec Node.js 22 ou plus récent
Dans le dossier contenant package.json, `npm ci --omit=dev --ignore-scripts`, puis
`npm start`. Configurer ces variables dans le service avant le démarrage.

- HOST=127.0.0.1 si le proxy tourne sur la même machine. En conteneur privé, HOST=0.0.0.0.
- PORT=4000 ou port fourni par l'hébergeur.
- PUBLIC_ORIGIN=https://api.example.org (remplacer par le nom réel).
- WEB_ORIGINS=https://nix177.github.io (origines web séparées par des virgules, sans chemin).
- DB_PATH=/data/notes.json et UPLOADS_DIR=/data/uploads sur un disque persistant accessible
  au service. Adapter aux chemins réels. Vérifier la lecture des anciens sons sur la copie.

### Avec Docker
Le Dockerfile démarre un utilisateur non privilégié et utilise /data. Le fichier compose.yaml
décrit un volume et un port lié à la boucle locale. Définir PUBLIC_ORIGIN et éventuellement
VW_PORT (port hôte libre) avant `docker compose config`, puis `docker compose up -d --build`
seulement après contrôle et sauvegarde. Un nouveau volume est initialement vide.
Si Traefik tourne lui-même dans un conteneur, utiliser le réseau privé du proxy et le port
interne 4000 de l'API plutôt que le localhost du conteneur Traefik. Ne pas exposer le port
de l'application sur l'interface publique.

## 3. HTTPS et vérification

Créer une route pour **le seul nom DNS réservé à Vocal Walls**, en conservant /api et
/uploads, les méthodes OPTIONS, GET, POST et DELETE, les requêtes Range, les en-têtes
Origin et x-client-id. Prévoir 35 Mio pour le multipart. Le proxy doit écraser les
en-têtes de transfert et conserver le Host demandé. Utiliser le renouvellement automatique
de certificats de l'hébergeur ou du proxy existant, sans toucher aux autres routes.
Contrôler aussi que les enregistrements A et AAAA éventuels pointent sur le bon serveur.

Depuis le dossier de l'API, remplacer l'exemple puis lancer :

```sh
npm run verify -- https://api.example.org
```

Le test n'écrit rien : contrôle TLS sans suivre de redirections, santé, schéma des réponses,
origine des fichiers et prévols GitHub Pages. Les GET doivent répondre 200 et OPTIONS 2xx.
Un test effectué sur localhost ne valide ni le certificat public ni le proxy réel.

## 4. Site statique

Dans l'archive web décompressée, renseigner une seule origine **publique**, sans chemin ni
clé, dans config.js : `window.VOCAL_WALLS_API_BASE = "https://api.example.org";`.
Héberger les fichiers du paquet web sur HTTPS à la racine ou sous /audio-geo-notes/.
Ne jamais publier la racine du dépôt ou l'archive API comme site statique.
Vérifier le partage d'un lien, la publication, la suppression par l'auteur, le live à deux
navigateurs et sa fin. Redémarrer le service sur l'environnement de test et contrôler
sons et votes avant bascule. Valider le renouvellement du certificat côté hébergeur.
Le DNS, l'hébergement de production et les tests sur appareils physiques restent à faire.
Pour un trafic élevé, prévoir un fournisseur de tuiles adapté aux usages de la carte.

