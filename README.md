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

