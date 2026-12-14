// Prépare les fichiers de déploiement à partir des secrets GitHub (rien de personnel n'est stocké dans le dépôt).
import { readFileSync, writeFileSync } from 'node:fs';

if (!process.env.FIREBASE_WEB_CONFIG || !process.env.FIREBASE_SERVICE_ACCOUNT || !process.env.ALLOWED_EMAILS) {
  console.log('Secrets Firebase pas encore configurés : déploiement ignoré (voir README).');
  writeFileSync(process.env.GITHUB_ENV, 'SKIP_DEPLOY=1\n', { flag: 'a' });
  process.exit(0);
}

// Accepte le bloc « firebaseConfig » copié depuis la console Firebase (syntaxe JavaScript) ou du JSON.
const raw = process.env.FIREBASE_WEB_CONFIG.trim().replace(/^(const|let|var)\s+\w+\s*=\s*/, '').replace(/;\s*$/, '');
const webConfig = new Function(`return (${raw});`)();
if (!webConfig.apiKey || !webConfig.vapidKey) throw new Error('FIREBASE_WEB_CONFIG doit contenir apiKey et vapidKey');
writeFileSync('public/firebase-config.js', `window.FIREBASE_CONFIG = ${JSON.stringify(webConfig)};\n`);

const emails = process.env.ALLOWED_EMAILS.split(/[,;\s]+/).map((e) => e.trim().toLowerCase()).filter(Boolean);
if (!emails.length) throw new Error('ALLOWED_EMAILS est vide');
writeFileSync('firestore.rules', readFileSync('firestore.rules.template', 'utf8')
  .replace('__ALLOWED_EMAILS__', emails.map((e) => JSON.stringify(e)).join(', ')));

const sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
writeFileSync(process.env.RUNNER_TEMP + '/sa.json', JSON.stringify(sa));
writeFileSync(process.env.GITHUB_ENV, `PROJECT_ID=${sa.project_id}\nGOOGLE_APPLICATION_CREDENTIALS=${process.env.RUNNER_TEMP}/sa.json\n`, { flag: 'a' });
console.log(`Projet ${sa.project_id}, ${emails.length} adresse(s) autorisée(s).`);
