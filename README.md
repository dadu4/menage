# Ménage – tâches de la maison

Application web installable (Android et ordinateur) pour répartir les tâches ménagères entre David et Sandrine.

- Tâches **ponctuelles** ou **récurrentes** : tous les N jours, toutes les N semaines (jours au choix), tous les N mois (jour au choix).
- Attribution à **David**, **Sandrine** ou **les deux**, avec **alternance** possible à chaque fois.
- Vue **Aujourd'hui**, **Planning** sur 14 jours, filtrables en *Commun* / *David* / *Sandrine*.
- Une tâche non cochée reste **en retard** jusqu'à ce qu'elle soit faite. Bouton *Annuler* si on coche par erreur.
- **Une notification par jour** et par personne, à l'heure choisie dans *Réglages*.
- Données partagées en temps réel entre les appareils, fonctionne aussi hors ligne.

Sans configuration, l'application tourne en **mode démo** (données gardées dans le navigateur) : `cd public && python3 -m http.server`.

## Comment ça marche

| Élément | Service (gratuit) |
| --- | --- |
| Site de l'application | Firebase Hosting (`https://<projet>.web.app`) |
| Données partagées + connexion Google | Firebase Firestore + Authentication |
| Notifications push | Firebase Cloud Messaging |
| Envoi quotidien des notifications | GitHub Actions, toutes les 30 min de 5h à 23h (`.github/workflows/notify.yml`) |

Aucune donnée personnelle n'est dans le dépôt : la configuration passe par les secrets GitHub.

## Installation (une seule fois, ~15 minutes)

### 1. Firebase

1. Sur <https://console.firebase.google.com>, **Créer un projet** (ex. `menage-maison`). Google Analytics n'est pas nécessaire. Le forfait gratuit *Spark* suffit.
2. **Build → Authentication → Commencer**, puis activer le fournisseur **Google**.
3. **Build → Firestore Database → Créer une base de données**, emplacement `europe-west6 (Zurich)`, mode **production**.
4. ⚙ **Paramètres du projet → Général → Vos applications → `</>` (Web)**. Donner un nom, cocher *Firebase Hosting*, puis copier le bloc `const firebaseConfig = { … };`.
5. ⚙ **Paramètres du projet → Cloud Messaging → Certificats Web Push → Générer une paire de clés**. Copier la clé.
6. ⚙ **Paramètres du projet → Comptes de service → Générer une nouvelle clé privée**. Un fichier `.json` est téléchargé.
7. Sur <https://console.cloud.google.com/iam-admin/iam> (même projet), modifier le compte `firebase-adminsdk-…` et lui ajouter le rôle **Administrateur Firebase** (*Firebase Admin*), nécessaire pour déployer.

### 2. Secrets GitHub

Dans le dépôt : **Settings → Secrets and variables → Actions → New repository secret** :

| Nom | Contenu |
| --- | --- |
| `FIREBASE_WEB_CONFIG` | Le bloc copié à l'étape 4, en ajoutant une ligne `vapidKey: "<clé de l'étape 5>",` dans les accolades |
| `FIREBASE_SERVICE_ACCOUNT` | Tout le contenu du fichier `.json` de l'étape 6 |
| `ALLOWED_EMAILS` | Les adresses Google de David et Sandrine, séparées par une virgule |

### 3. Déployer

**Actions → Déployer l'application → Run workflow**. Ensuite l'application est sur `https://<id-du-projet>.web.app`, et se redéploie à chaque modification du code.

### 4. Sur chaque téléphone / ordinateur

1. Ouvrir l'adresse dans Chrome, se connecter avec Google, choisir *David* ou *Sandrine*.
2. Menu ⋮ → **Ajouter à l'écran d'accueil** (ou *Réglages → Installer*).
3. **Réglages** → choisir l'heure → **Activer les notifications sur cet appareil**.

Pour tester une notification tout de suite : mettre l'heure un peu avant l'heure actuelle, puis **Actions → Notifications quotidiennes → Run workflow**. (Une seule notification est envoyée par jour et par personne.)

## Développement

- `public/schedule.js` : calcul des récurrences, partagé par l'appli et le script de notifications.
- `public/app.js` : interface ; `public/store.js` : stockage Firebase ou démo.
- `scripts/notify.mjs` : envoi des notifications.
- Tests : `npm test`.
