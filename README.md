# Bédéthèque — appli

PWA 100 % vanilla (HTML/CSS/modules ES) : aucune dépendance, aucun build.

## Lancer en local (design / dev)
```sh
cd ~/Projects/bdlib
python3 -m http.server 8765
```
Puis ouvrir <http://localhost:8765/app/>. En mode « Fichier local », l'appli lit `../collection.json`
et `../covers/<id album>.jpg`. Les notes saisies restent dans le navigateur (bouton « Exporter le JSON »).

## Fichiers
| Fichier | Rôle |
|---|---|
| `js/store.js` | chargement, surcouche des modifs locales, index, synchro |
| `js/github.js` | client API GitHub (lecture/écriture de `collection.json`, couvertures) |
| `js/covers.js` | couvertures paresseuses + cache, placeholder généré sinon |
| `js/views.js` | Collection, Série, Album, Auteur |
| `js/more.js` | Kallax, Stats, Réglages |
| `sw.js` | hors ligne (coquille de l'appli) |

## Règle de cohabitation avec l'agent données
L'appli n'écrit **que** ces champs : albums `rating`, `loaned_to`, `to_check` ; séries `rating`, `follow`, `tracked`
(+ `updated_at`). Elle commit via l'API GitHub avec contrôle de version (sha) : en cas de conflit elle relit
la dernière version et réapplique ses modifs. L'agent données doit faire `git pull` avant de modifier et ne pas
écraser ces champs.
