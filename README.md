# Vocal Walls - Audio Geo Notes

Carte sonore avec lecture, enregistrement et partage de sons géolocalisés.

[Explorer la carte](https://nix177.github.io/audio-geo-notes/) · [Écouter le premier morceau](https://nix177.github.io/audio-geo-notes/#note=demo_quais)

Le site statique permet d'écouter six compositions, de placer une épingle privée
et de télécharger un enregistrement. Le serveur local permet aussi de tester
les publications, les votes et les directs. Le fichier config.js reste vide
de toute adresse de production jusqu'à la vérification du service HTTPS.

Version web et API actuelle : [lancement local, tests et fonctionnement](LIRE-MOI.md)
et [raccordement HTTPS](DEPLOYMENT.md).

## Avec le serveur connecté
- Poster un son geolocalise avec **titre + description + audio**.
- Voir la note sur carte/web et dans l'app mobile.
- Ecouter depuis web et mobile.
- Voter (like/downvote) et reporter.
- Demarrer un **stream live audio** (chunks en quasi temps reel) depuis web ou mobile.

## Structure
- `index.html`, `css/`, `js/`: version web
- `backend/`: API REST + uploads audio
- `mobile/`: app React Native Android (Expo)

## 1) Backend (pour publier et diffuser)
```bash
cd backend
npm install
npm start
```

API par defaut: `http://localhost:4000`

Endpoints cle:
- `GET /api/notes?mode=archive|live`
- `POST /api/notes` (multipart audio)
- `POST /api/notes/:id/votes`
- `POST /api/notes/:id/report`
- `POST /api/notes/:id/play`
- `POST /api/streams/start`
- `POST /api/streams/:id/audio`
- `POST /api/streams/:id/heartbeat`
- `POST /api/streams/:id/stop`

## 2) Site web avec serveur de test isolé
Depuis la racine, après installation des dépendances du backend :

```bash
npm run preview --prefix backend
```

Ouvrir ensuite: `http://127.0.0.1:4173`

Le site statique utilise `window.VOCAL_WALLS_API_BASE` dans config.js (vide = mode privé).

## 3) Mobile Android (Expo)
```bash
cd mobile
npm install
npm run android
```

Par defaut, l'app cible `http://10.0.2.2:4000` (emulateur Android).

Pour telephone physique (meme wifi):
```powershell
$env:EXPO_PUBLIC_API_BASE_URL="http://<IP_LOCALE_PC>:4000"
npm run android
```

## Tests
Backend:
```bash
cd backend
npm test
```
