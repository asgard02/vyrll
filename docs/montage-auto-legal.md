# Montage auto — règles fournisseurs et points juridiques

Vérification effectuée le 15 novembre 2026. Ce document décrit les garde-fous
techniques retenus ; il ne remplace pas un avis d’avocat.

## Coverr

- La [licence actuelle](https://coverr.co/license) autorise l’intégration de
  vidéos dans un produit commercial et impose l’attribution aux applications
  API Demo.
- Le crédit conservé par insert est « Video by [auteur] on Coverr », avec un
  lien vers le profil de l’auteur et vers la page Coverr.
- `PATCH /videos/:id/stats/downloads` est appelé après la sélection et le
  téléchargement effectifs. Cet appel compte dans le plafond interne de
  45 requêtes par heure.
- Le contenu et les métadonnées Coverr ne sont jamais envoyés à un modèle de
  vision ou de langage. La sélection de secours est déterministe et textuelle.
- Les contenus sponsorisés, sans crédit exploitable, avec marque explicite ou
  avec filigrane sont exclus.
- L’[ancienne documentation API](https://api.coverr.co/docs) présente encore
  des conditions commerciales différentes. Leur applicabilité doit être
  confirmée par écrit auprès de Coverr avant un lancement commercial.

## Pexels et Pixabay

- Seules les API officielles sont utilisées, sans scraping.
- Pexels demande un lien visible vers Pexels pour une intégration API et
  recommande le crédit de l’auteur :
  <https://www.pexels.com/api/documentation/>.
- Pixabay exige un cache d’au moins 24 heures et interdit les téléchargements
  systématiques : <https://pixabay.com/api/docs/>.
- Les deux fournisseurs limitent les usages autonomes ou trompeurs de leurs
  contenus et signalent des risques liés aux personnes, marques et logos :
  <https://www.pexels.com/license/> et
  <https://pixabay.com/service/terms/>.
- La vision est limitée à la décision ponctuelle d’un insert. Les frames et
  aperçus temporaires sont supprimés après cette décision et ne servent ni à
  entraîner, ni à ajuster, ni à constituer un jeu d’évaluation de modèle.
- L’autorisation contractuelle de cette analyse ponctuelle n’est pas formulée
  explicitement par les fournisseurs. Une confirmation écrite reste
  recommandée avant le lancement commercial.

## Données et cache

- Les résultats de recherche, y compris vides, ont un TTL minimal de 24 h.
- Les URL média restent dans un bucket R2 privé ou dans le cache mémoire local.
  Elles ne sont jamais ajoutées au JSON public des clips ni aux logs.
- Le plan public conserve uniquement les identifiants et liens publics de
  provenance nécessaires aux crédits.
- Groq indique que les requêtes d’inférence ne sont pas conservées par défaut,
  avec des exceptions possibles pour la fiabilité ou les abus. Le mode Zero
  Data Retention doit être activé côté compte si cette garantie est requise :
  <https://console.groq.com/docs/your-data>.
