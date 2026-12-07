# Tête libre · suivi de chantier

Une boîte où l'on dépose tout (devis, factures, mails, photos, dossiers, tableau Excel). ChatGPT lit, l'app range par lot et par artisan, calcule le budget et ne pose que des questions simples en tuiles.

- **Accueil** : dépôt, tuiles « à trancher » (payée ? signé ? quel lot ? payée par qui ?), alertes, derniers ajouts
- **Devis** : par lot, versions et comparaison, estimatif, avancement facturé, artisans et mails du lot
- **Factures** : payé, à payer, TVA, réglé en direct, retenues de garantie, qui a payé, budget par lot
- **Colis** : n° de suivi (transporteur reconnu), reçu ou non, délai de retour lu dans le mail de commande
- **Agenda** : échéances, livraisons, fins de retour, rendez-vous ; export vers le calendrier du téléphone avec rappel la veille

Aucun serveur n'est obligatoire : sans réglage, tout reste dans le navigateur de l'appareil.

## 1. Mettre l'app en ligne (GitHub Pages)

1. Créer un dépôt (par ex. `tete-libre`) et y déposer **tous les fichiers de ce dossier** (avec `vendor/` et `supabase/`).
2. Settings → Pages → Source « Deploy from a branch », branche `main`, dossier `/ (root)`.
3. L'adresse sera `https://<compte>.github.io/tete-libre/`. Sur iPhone : Safari → Partager → « Sur l'écran d'accueil ».

**Ne jamais mettre le fichier de données du chantier (`Tete libre - donnees du chantier.zip`) ni une sauvegarde dans le dépôt** : il contient factures, adresses et montants.

## 2. Mise en route

Au premier lancement, l'app guide pas à pas : prénom, connexion (si le partage est réglé), chargement du chantier, clé ChatGPT vérifiée sur place, Gmail, ajout à l'écran d'accueil. Elle se relance depuis Réglages → « Relancer la mise en route ». Tant qu'aucune clé n'est branchée, l'accueil propose un champ pour la coller.

Pour un 2e appareil : Réglages → Partage → « Lien pour un autre appareil ». Le lien règle le partage d'un coup (sans mot de passe ni clé ChatGPT).

## 3. Charger les données déjà triées

Réglages (roue dentée) → **Restaurer** → choisir `Tete libre - donnees du chantier.zip`. Les 132 devis et factures du dossier, les paiements du tableau Excel, les lots, le budget et le financement arrivent d'un coup.

## 4. Brancher ChatGPT

1. Sur platform.openai.com : créer une clé API (API keys) et ajouter un peu de crédit (Billing).
2. Dans l'app : Réglages → ChatGPT → coller la clé. Elle reste sur l'appareil.
3. Modèle conseillé pour les documents : GPT-6.1 Terra (environ 1 centime par document). Les mails sont triés avec GPT-6 Luna, dix fois moins cher.

Pour ne pas avoir à mettre la clé sur chaque téléphone, voir la fonction serveur au point 5.

## 5. Partager entre l'iPhone, l'ordinateur et un 2e compte (Supabase, gratuit)

1. Créer un projet sur supabase.com.
2. SQL Editor → New query → coller `supabase/schema.sql` → Run.
3. Authentication → Users → **Add user** (e-mail + mot de passe, « Auto confirm ») : un compte pour chaque personne.
   Authentication → Sign In / Providers → désactiver « Allow new users to sign up ».
4. Project Settings → API : copier **Project URL** et la clé **anon public** dans l'app (Réglages → Partage), puis se connecter.
5. (Facultatif) Garder la clé OpenAI sur le serveur : Edge Functions → Deploy a new function → nom `analyse` → coller `supabase/functions/analyse/index.ts` → Deploy. Puis Edge Functions → Secrets → `OPENAI_API_KEY` = la clé. Laisser alors le champ « Clé OpenAI » vide dans l'app.

Les fichiers (PDF, photos) sont envoyés dans l'espace privé `docs` ; seules les personnes connectées y ont accès.

## 5 bis. Connecter Gmail (lecture seule)

1. console.cloud.google.com → nouveau projet → « API et services » → Bibliothèque → **Gmail API** → Activer.
2. Écran de consentement OAuth : type « Externe », statut « Test », ajouter l'adresse Gmail de la personne dans **Utilisateurs test**.
3. Identifiants → Créer → **ID client OAuth** → « Application Web » → Origines JavaScript autorisées : `https://<compte>.github.io`.
4. Copier l'ID client (`…apps.googleusercontent.com`) dans l'app : Réglages → Gmail. Puis « Relever ».
5. Google affiche « application non validée » : c'est normal pour une app personnelle en test → Continuer.

L'app ne lit que les mails depuis la date choisie, ignore promotions et réseaux sociaux, et ne peut ni envoyer ni supprimer. La connexion dure environ une heure ; « Relever » la renouvelle d'un geste.

## 6. Icônes dessinées par ChatGPT

Les petites têtes des artisans et les illustrations des lots peuvent être dessinées par ChatGPT :

1. Settings → Secrets and variables → Actions → **New repository secret** : `OPENAI_API_KEY` = ta clé.
2. Actions → « Générer les icônes avec ChatGPT » → **Run workflow** (case « Tout régénérer » pour refaire toutes les images).

Les images arrivent dans `img/` et le site se republie tout seul. Pour changer le style ou un dessin, modifie `tools/icons/prompts.json` : l'enregistrement relance la génération des images manquantes. Tant qu'il n'y a pas d'images, l'app dessine elle-même des têtes simples.

## Fichiers

- `index.html`, `styles.css`, `app.js` : interface
- `engine.js` : dépôt, analyse, rangement, versions, Gmail, import Excel
- `ai.js` : appels à ChatGPT (API Responses, sorties JSON structurées)
- `logic.js` : budget, tuiles, alertes, agenda, transporteurs, export calendrier
- `store.js` / `sync.js` : stockage local (IndexedDB) et synchronisation Supabase
- `ingest.js` / `gmail.js` : lecture des PDF, photos, mails, tableaux ; accès Gmail
- `avatar.js` : têtes des artisans et icônes des lots
- `tools/icons/` : générateur d'icônes (prompts et script)
- `vendor/` : pdf.js, postal-mime, SheetJS, supabase-js, fflate (copies locales, aucun CDN)
