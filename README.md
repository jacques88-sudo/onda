# Onda

Lettore per ascoltare i brani che hai già sul telefono o sul computer. È una PWA: si apre dal
browser, si installa come un'app e funziona anche senza rete. La musica non lascia il dispositivo.
Con un account facoltativo, playlist, preferiti e ascolti sono gli stessi su più dispositivi.

## Sviluppo

Serve Node.js 22.

```sh
npm install
npm run dev      # prova in locale
npm test         # test
npm run build    # sito pronto in dist/
npm run test:pages  # apre ogni pagina del sito pronto in Chrome, a misura di telefono
```

Se il sito sta in una sottocartella (per esempio GitHub Pages) indicala con
`BASE_PATH=/onda/ npm run build`.
