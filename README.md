# RPilot — application Android

Application mobile du registre de sécurité **RPilot** (registre.prevention-360.fr).

- `app/` : l'application (Capacitor 9 + Vite, JavaScript sans framework).
- `.github/workflows/android.yml` : compile l'APK automatiquement à chaque modification de `app/`.

## Ce que fait l'application

| Écran | Contenu |
|---|---|
| Accueil | Taux de conformité, contrôles en retard / à prévoir, réserves à lever, priorités, bâtiments |
| Contrôles | Dernier rapport de chaque contrôle (un nouveau rapport remplace l'ancien), filtres, recherche |
| Réserves | Par rapport en vigueur : réserves au départ, restantes, priorité haute ; levée sur place avec photos |
| Bâtiments | Conformité par site, fiche, établissements, contrôles du bâtiment |
| Plus | Ouverture du registre complet **déjà connecté** (lien à usage unique), compte, déconnexion |

Connexion avec les identifiants du site et double authentification. Les données consultées restent lisibles hors ligne.

## 1. Serveur

L'application dialogue avec l'API mobile installée sur le serveur du registre. Son code et ses instructions ne sont pas publiés dans ce dépôt.

## 2. Obtenir l'APK

Chaque envoi sur la branche `main` lance la compilation (onglet **Actions** du dépôt GitHub). L'APK est publié dans l'onglet **Releases** (`RPilot-1.0.N.apk`). On peut aussi relancer la compilation à la main : Actions → *APK Android* → *Run workflow*.

Sur le téléphone : ouvrir l'APK, autoriser l'installation depuis cette source, installer. Les versions suivantes s'installent par-dessus (même signature).

### Clé de production (pour le Play Store, facultatif)

Par défaut l'APK est signé avec la clé partagée `app/android/keystore/ci-debug.keystore` (non secrète, suffisante pour une diffusion interne). Pour le Play Store, créer une clé privée et l'ajouter dans *Settings → Secrets and variables → Actions* :

- `RPILOT_KEYSTORE_BASE64` : le fichier `.jks` encodé en base64 (`base64 -i rpilot.jks | pbcopy` sur Mac) ;
- `RPILOT_KEYSTORE_PASSWORD` : son mot de passe (alias attendu : `rpilot`).

Attention : changer de clé oblige à désinstaller l'ancienne version sur les téléphones.

## 3. Travailler sur l'application (Mac, VS Code)

```bash
cd app
npm install
npm run dev          # aperçu dans le navigateur (http://localhost:5173/?api=https://…/api/mobile/)
npm run sync         # construit l'interface et met à jour le projet Android
npx cap open android # ouvre Android Studio pour lancer sur un téléphone branché
```

Node 24 ou plus est nécessaire pour l'outil Capacitor. L'adresse du serveur est définie dans `app/src/api.js` (`SITE`).
