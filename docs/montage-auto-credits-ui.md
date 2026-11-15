# Montage auto — proposition d’interface pour les crédits

Cette passe persiste les crédits dans `clip.montage_auto.broll[].asset` sans
modifier l’éditeur.

Proposition pour une passe UI ultérieure :

- afficher une section « Crédits B-roll » repliable dans l’éditeur ;
- grouper les doublons par `provider + page_url` ;
- afficher `credit_text`, avec le nom de l’auteur lié à
  `author_profile_url` et la source liée à `page_url` ;
- proposer à l’export un bouton « Copier les crédits » qui assemble une ligne
  par source ;
- toujours afficher le crédit Coverr au format
  « Video by [auteur] on Coverr », même si le compte passe ensuite sur une
  offre où l’attribution n’est plus obligatoire.

Les URL de téléchargement, URL signées et chemins locaux ne font pas partie
du contrat public et ne doivent jamais être affichés.
