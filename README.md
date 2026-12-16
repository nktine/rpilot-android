# RPilot — application Android

Application mobile du registre de sécurité **RPilot** (registre.prevention-360.fr).

- `app/` : l'application (Capacitor 9 + Vite, JavaScript sans framework).
- `server/api/mobile/` : l'API JSON à déposer sur le serveur du registre.
- `.github/workflows/android.yml` : compile l'APK automatiquement à chaque modification de `app/`.

## Ce que fait l'application

| Écran | Contenu |
|---|---|
| Accueil | Taux de conformité, contrôles en retard / à prévoir, réserves à lever, priorités, bâtiments |
| Contrôles | Dernier rapport de chaque contrôle (un nouveau rapport remplace l'ancien), filtres, recherche |
| Réserves | Par rapport en vigueur : réserves au départ, restantes, priorité haute ; levée sur place avec photos |
| Bâtiments | Conformité par site, fiche, établissements, contrôles du bâtiment |
| Plus | Ouverture du registre complet **déjà connecté** (lien à usage unique), compte, déconnexion |

Connexion avec les identifiants du site, choix du compte si plusieurs comptes partagent l'e-mail, double authentification (application TOTP, code e-mail, codes de secours). Les données consultées restent lisibles hors ligne.

## 1. Installer l'API sur le serveur (une fois)

1. Copier le dossier `server/api/mobile/` dans le registre : `public_html/registre/api/mobile/`.
2. Dans `app/bootstrap.php` (fichier chargé avant chaque page), exempter l'API du contrôle CSRF : elle n'utilise pas de cookie mais un jeton d'appareil. Remplacer la ligne

   ```php
   if (!in_array($script, $csrfExempt, true)) {
   ```

   par

   ```php
   $isMobileApi = str_starts_with((string)($_SERVER['SCRIPT_NAME'] ?? ''), '/api/mobile/');
   if (!$isMobileApi && !in_array($script, $csrfExempt, true)) {
   ```

3. Vérifier : https://registre.prevention-360.fr/api/mobile/?r=ping doit répondre `{"ok":true,...}`.

Les tables `mobile_tokens`, `mobile_pending`, `mobile_sso` et `mobile_login_attempts` sont créées automatiquement au premier appel.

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

## Sécurité

- Jeton d'appareil aléatoire (stocké haché côté serveur), valable 60 jours glissants, révoqué à la déconnexion.
- Mêmes règles que le site : compte actif, adhésion valide, parrain actif, 2FA si activée ou imposée.
- Limitation des tentatives (8 échecs / 15 min par adresse IP), 5 essais de code 2FA.
- Accès aux bâtiments identique au site (compte, parrain, filleuls ; profils portail via `portail_acces`). Les profils « visiteur » sont en lecture seule.
- Ouverture du site : lien à usage unique valable 90 s, qui recrée la session web ; la fraîcheur 2FA du site s'applique toujours.
