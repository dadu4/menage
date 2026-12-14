# Ménage – tâches de la maison

Application web installable (Android et ordinateur) pour répartir les tâches ménagères entre David et Sandrine.

- Tâches **ponctuelles** ou **récurrentes** : tous les N jours, toutes les N semaines (jours au choix), tous les N mois (jour au choix).
- Attribution à **David**, **Sandrine** ou **les deux**, avec **alternance** possible à chaque fois.
- Vue **Aujourd'hui**, **Planning** sur 14 jours, filtrables en *Commun* / *David* / *Sandrine*.
- Une tâche non cochée reste **en retard** jusqu'à ce qu'elle soit faite. Bouton *Annuler* si on coche par erreur.
- **Une notification par jour** et par personne, à l'heure choisie dans *Réglages*.
- Données partagées en direct entre les appareils.

Sans configuration (`public/config.js` vide), l'application tourne en **mode démo** : données gardées dans le navigateur.

## Comment ça marche

| Élément | Service (gratuit) |
| --- | --- |
| Site de l'application | GitHub Pages (`https://dadu4.github.io/menage/`), publié par `.github/workflows/pages.yml` |
| Données partagées + connexion par e-mail | Supabase (tables `menage_*`, protégées : seules les adresses de `menage_members` y ont accès) |
| Notifications | Web Push standard, envoyé par GitHub Actions toutes les 15 min (`.github/workflows/notify.yml`) |

## Configuration (une seule fois)

### 1. Supabase

1. Dans votre projet Supabase : **SQL Editor → New query**, collez le contenu de [`supabase-setup.sql`](supabase-setup.sql), **remplacez les deux adresses e-mail** en haut, puis **Run**.
2. **Authentication → URL Configuration** : *Site URL* = `https://dadu4.github.io/menage/` (et ajoutez la même adresse dans *Redirect URLs*).
3. Facultatif, pour recevoir un code à taper en plus du lien : **Authentication → Emails → Magic Link**, ajoutez `{{ .Token }}` dans le texte du message.
4. **Project Settings → API** (ou *API Keys*) : notez l'**URL du projet**, la clé **publique** (*anon* / *publishable*) et la clé **secrète** (*service_role* / *secret*).

### 2. GitHub

1. **Settings → Pages → Source : GitHub Actions** (si ce n'est pas déjà fait).
2. **Settings → Secrets and variables → Actions → New repository secret** :

| Nom | Contenu |
| --- | --- |
| `SUPABASE_URL` | URL du projet Supabase |
| `SUPABASE_SERVICE_KEY` | Clé **secrète** Supabase (*service_role*). Ne la mettez nulle part ailleurs. |
| `VAPID_PRIVATE_KEY` | Clé privée des notifications (déjà ajoutée) |

3. Dans `public/config.js`, renseignez `supabaseUrl` et `supabaseKey` (clé **publique** uniquement).

### 3. Sur chaque téléphone / ordinateur

1. Ouvrez `https://dadu4.github.io/menage/` dans Chrome, connectez-vous avec votre e-mail, choisissez *David* ou *Sandrine*.
2. Menu ⋮ → **Ajouter à l'écran d'accueil** (ou *Réglages → Installer*).
3. **Réglages** → choisissez l'heure → **Activer les notifications sur cet appareil**.

Test immédiat : **Actions → Notifications quotidiennes → Run workflow**, cochez *Envoyer maintenant*.

## Développement

- `public/schedule.js` : calcul des récurrences, partagé par l'appli et le script de notifications.
- `public/app.js` : interface ; `public/store.js` : stockage Supabase ou démo ; `public/vendor/supabase.js` : supabase-js 2.120.0.
- `scripts/notify.mjs` : envoi des notifications.
- Tests : `npm test`. Aperçu local : `cd public && python3 -m http.server`.
