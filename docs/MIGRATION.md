# Migrer ses partitions vers la version Google Cloud

L’édition locale de Portée (le site GitHub Pages) garde les partitions dans le navigateur (IndexedDB). La version Google Cloud ne peut pas lire directement ces données : elles appartiennent à une autre adresse. La migration se fait donc par une **sauvegarde ZIP**, sans rien perdre et sans rien effacer de l’édition locale.

## Ce qui est copié

| Élément | Copié |
| --- | --- |
| Fichiers originaux (PDF, PNG, JPG) | oui, octet pour octet, vérifiés par SHA-256 |
| Titre, artiste, nombre de pages, format | oui |
| Collections et appartenance aux collections | oui (une collection du même nom est réutilisée) |
| Favoris, position de lecture, vitesse de défilement, dernière ouverture | oui |
| Préférences de l’application | non : réglez-les une fois dans la version cloud, elles suivent ensuite votre compte |

## Étapes

1. **Dans l’édition locale** (sur le navigateur et l’appareil où sont vos partitions) : Paramètres → Sauvegarde → **Exporter…**. Un fichier `portee-sauvegarde-AAAA-MM-JJ.zip` est téléchargé. Il contient toutes les partitions, leurs miniatures et un fichier `portee-backup.json` (métadonnées et empreinte SHA-256 de chaque fichier).
2. **Dans la version cloud**, connecté avec votre compte : Paramètres → Migration et sauvegardes → Importer une sauvegarde → **Choisir le fichier…**, puis le fichier ZIP.
3. La progression s’affiche partition par partition. À la fin, un bilan indique : copiées, déjà présentes, en échec (avec la raison).
4. Vérifiez la page **Partitions**, puis ouvrez une ou deux partitions.

Si l’import s’interrompt (réseau, onglet fermé), relancez-le avec le même fichier : les partitions déjà copiées sont reconnues par leur empreinte et ignorées. Aucun doublon n’est créé.

Si vous utilisiez l’édition locale sur plusieurs appareils, exportez depuis chacun et importez chaque fichier : les doublons sont ignorés de la même façon.

## Garanties

- **La source n’est jamais modifiée** : l’édition locale et le fichier ZIP restent intacts.
- **Chaque fichier est vérifié** : lecture du ZIP contrôlée par SHA-256, taille confirmée par le serveur après l’envoi, empreinte comparée à celle d’origine. Une partition dont la vérification échoue est comptée « en échec » et peut être relancée.
- **Envoi direct et privé** : les fichiers vont du navigateur à votre bucket Cloud Storage à Paris, sans intermédiaire, et ne sont lisibles que par votre compte.

## Cas particulier : même adresse

Si l’édition locale a été utilisée à la même adresse que la version cloud (par exemple en développement), la ligne **Partitions de cet appareil** de Paramètres → Migration et sauvegardes les détecte directement : **Copier dans mon compte** fait la même copie vérifiée, sans fichier intermédiaire.

## Vérifié par les tests

Les tests de bout en bout (`tests/e2e/08-migration.spec.ts`) refont ce parcours sur les émulateurs : import d’une partition dans l’édition locale, mise en favori, export du ZIP, import dans le compte cloud, contrôle de l’empreinte du fichier stocké, puis second import qui ne copie rien. Le cas « même adresse » est testé aussi, avec une collection et la vitesse de défilement.

## Après la migration

Gardez le fichier ZIP en lieu sûr. Quand la version cloud vous convient, vous pouvez désactiver le site GitHub Pages (voir [DEPLOIEMENT.md](DEPLOIEMENT.md), étape 9).
