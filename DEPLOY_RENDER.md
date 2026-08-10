# Deploy gratis med Render

Målet är att lägga spelet på internet utan löpande kostnad för en första publik testversion.

## Viktigt

Render Free kan köra Node/Socket.IO, men det är inte en produktionsmiljö:

- tjänsten kan somna efter 15 minuter utan trafik
- första besökaren efter vila kan få vänta cirka en minut
- gratisnivån skalar inte till flera instanser
- 500 samtidiga spelare är inte garanterat på gratisnivån

För ett lugnt test, vänner, itch.io-länk och tidig publik version är det ändå en bra start.

## Steg

1. Skapa ett nytt GitHub-repo.
2. Lägg innehållet i mappen `KajFiske` i repots rot.
3. Gå till Render Dashboard.
4. Välj `New` -> `Blueprint`.
5. Koppla GitHub-repot.
6. Render läser `render.yaml` och skapar webbtjänsten.
7. När deployen är klar får du en publik `https://...onrender.com`-länk.

## Filer som redan är förberedda

- `render.yaml` beskriver tjänsten.
- `/health` används som health check.
- `.gitignore` hindrar att `node_modules` och testbilder laddas upp.
- `package.json` har `npm start` och Node-version.

## När det fungerar

Lägg Render-länken på itch.io och GitHub Pages som spelets publika ingång.
