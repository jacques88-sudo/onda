# App Android

L'app apre il sito pubblicato di Onda e gli presta quello che un browser non può fare:

- legge la cartella Music con un permesso dato una volta sola (`Library.java`);
- continua a suonare a schermo spento e risponde a blocco schermo, cuffie e auto (`Playback.java`, `PlaybackService.java`);
- mette sulla schermata iniziale i widget e le icone delle playlist (`Widget.java`, `ClockWidget.java`, `Shortcuts.java`);
- salva i backup tra i download (`Downloads.java`);
- scarica in Music/Onda i brani che Navidrome offre dal computer di chi ascolta (`Mac.java`). Indirizzo e
  accesso si scrivono nelle Impostazioni e restano sul telefono: mai qui.

Dal lato del sito tutto passa da `src/lib/native.ts`. Le novità del sito arrivano nell'app da sole:
un nuovo file da installare serve solo quando cambia qualcosa in questa cartella.

GitHub costruisce l'app, la prova su un telefono simulato e lascia il file non firmato nel ramo
`android-build`. La firma si fa altrove, sempre con la stessa chiave, che non va mai messa qui.
