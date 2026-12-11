# Changelog

Všechny významné změny v projektu BTC Cykly jsou zaznamenány zde.

Formát vychází z [Keep a Changelog](https://keepachangelog.com/cs/1.1.0/),
projekt používá [Semantic Versioning](https://semver.org/lang/cs/).

## [2.2.1] - 2026-12-11

### 🎨 Změněno
- Pruh „Ukazatele dna" na přehledu je čitelnější: dílky jsou seřazené a barevné (zelená = ano, oranžová = napůl, červená = ne) a text vedle má stejné barvy. Dřív byly „napůl" dílky vyplněné jen z poloviny a vypadalo to jako chyba vykreslení.

### 🔧 Technické
- Cache verze v service workeru: `btc-cykly-v2.2.1`

## [2.2.0] - 2026-12-11

### ✨ Přidáno
- **Přiblížení a posun v obou grafech**: kolečko myši přibližuje kolem kurzoru, tažením se graf posouvá, na dotykové obrazovce dva prsty, dvojklik vrací původní pohled
- **Vlastní rozsah** velkého grafu: pole „Od" a „Do" (libovolné období 2010–2045), tlačítka + a −, tlačítko „Původní pohled"; vlastní rozsah se pamatuje
- Časová osa se přizpůsobí přiblížení: roky, měsíce nebo jednotlivé dny
- Malý graf na přehledu má nově bublinu s detailem jako velký graf

### 🎨 Změněno
- Kolečko nad grafem přibližuje jen tehdy, když nad ním kurzor stojí; při projíždění stránky kolečkem se stránka posouvá dál
- Oprava textu v bublině („dní před halvingem")

### 🔧 Technické
- Cache verze v service workeru: `btc-cykly-v2.2.0`

## [2.1.0] - 2026-12-11

Odhad budoucí ceny přepracován: místo ručně zadaných scénářů se počítá z dat a sám se zpětně testuje.

### ✨ Přidáno
- **Odhad z dat** na 1–18 měsíců: v historii se najdou situace nejpodobnější dnešku (poloha v cyklu, odchylka od dlouhodobého trendu, MVRV, Mayerův násobek) a vezme se, co po nich následovalo – přepočtené na dnešní kolísavost a pomalejší růst trendu
- **Zpětný test přímo v aplikaci**: pro každý týden od roku 2014 odhad jen z tehdy známých dat; z jeho chyb jsou pásma „polovina případů" a „8 z 10 případů", šance růstu a verdikt, na jakém horizontu metoda pomáhá
- Karta „Kam ukazují data" na přehledu, vějíř odhadu v obou grafech, odstavec o dlouhodobém trendu
- Sekce **Chování trhu**: nálada (Fear & Greed), podíl agresivních nákupů, toky BTC na burzy, BTC na burzách, aktivní adresy, objem – živě, s výsledkem zpětného testu u každého ukazatele

### 🎨 Změněno
- Plán modelu uvádí ceny jen tam, kam odhad z dat dosáhne; u vzdálených oken už jen data
- Tabulka „Síla výkyvů slábne" bez ručních odhadů pro další cyklus

### 🗑️ Odstraněno
- Ruční scénáře do roku 2034 (pesimistický / střední / optimistický) převzaté z artefaktu

### 🔧 Technické
- Nový soubor `forecast.js`; CSP rozšířena o `api.alternative.me` a `data-api.binance.vision`
- Výzkumné skripty v `tools/research/` (v testu neuspěly: objemy, toky na burzy, nálada, aktivita sítě, hashrate, stablecoiny)
- Cache verze v service workeru: `btc-cykly-v2.1.0`

## [2.0.0] - 2026-12-11

Sloučení aplikace s artefaktem „BTC: nákup a prodej“ a kompletní redesign.

### ✨ Přidáno
- Verdikt modelu na přehledu: nákupní zóna (MVRV pod 1) / držet / prodejní zóna (500–560 dní po halvingu nebo přehřátý trh)
- Sedm ukazatelů dna počítaných živě z dat a porovnaných s dny 2015, 2018 a 2022: dní od vrcholu, dní do halvingu, propad, MVRV, cena / 200týdenní průměr, Mayer, Pi Cycle Bottom
- Záložka **Nákup a prodej**: plán modelu, pravidelnost časování, slábnutí výkyvů, zpětný test, scénáře do roku 2034, limity a daně v ČR
- Jeden velký log graf 2010–2040 se zapínatelnými vrstvami a rozsahy; mini graf posledních dvou let na přehledu
- Realizovaná cena a MVRV z Coin Metrics Community (denně, zdarma)
- Halving podle živé výšky bloku z mempool.space, průběh epochy, kalendář všech 33 halvingů se signálem ±500 dní
- Cena v korunách, změna za 24 h, záloha ceny z Krakenu
- Kontrola Lukyho cyklu proti skutečným vrcholům a dnům 2013–2022 a upozornění, když se trh za modelem zpožďuje
- „Co přijde dál“ – přehled nejbližších událostí podle modelů
- Upozornění na změnu zóny modelu

### 🎨 Změněno
- Nový vzhled: šest záložek, velká čísla, systémové písmo, na mobilu spodní navigační lišta
- Jediný frontend pro web i Windows (`BTC_Cykly_PWA`); Tauri už nemá vlastní kopii `index.html`
- Frontend rozdělen na `index.html`, `app.css`, `app.js` a generovaný `data.js`
- Vestavěná historie je denní (dříve týdenní) a obsahuje i realizovanou cenu
- Tray menu „Nastavení“ a „O aplikaci“ míří na nový panel

### 🗑️ Odstraněno
- Padající ₿ animace na pozadí
- Posuvníky grafu (nahrazeny tlačítky rozsahu)
- Odhad ceny ATH z horní hrany Power Law v tabulce cyklů (byl zavádějící)
- Zdroj blockchain.info a skript `tools/gen_btc_hist.py` (nahrazeny `tools/gen_btc_data.py`)

### 🔧 Technické
- CSP: přidány `community-api.coinmetrics.io`, `mempool.space`, `api.kraken.com`; odebrán `api.blockchain.info`
- Nové klíče `localStorage`: `btcCyklyLive`, `btcCyklyDaily2`, `btcCyklyBlocks`, `btcCyklyZone`; nastavení `btcCykly` zůstává kompatibilní
- Cache verze v service workeru: `btc-cykly-v2.0.0`

## [1.1.1] - 2026-11-11

### 🎨 Vylepšeno
- Graf Power Law se udržuje aktuální sám: živá cena je posledním bodem historie a počítá se i do přehledu „pod supportem" (včetně stavu „právě teď")
- Denní historie se obnovuje každou hodinu (dřív po 12 hodinách) a stažené dny se v zařízení hromadí, takže graf nezestárne ani bez nové verze aplikace
- Pod grafem je řádek se stavem dat (čas načtení ceny, datum poslední historie)
- Správné skloňování délky období (1 den, 2 dny, 5 dní)

### 🔧 Technické
- Záložní zdroj historie `api.blockchain.info` pro případ mezery delší než rok (přidán do CSP ve Windows verzi)
- Cache verze v service workeru: `btc-cykly-v1.1.1`

## [1.1.0] - 2026-11-11

### ✨ Přidáno
- Graf Power Law zobrazuje skutečnou historii ceny BTC od 18. 8. 2010 (týdenní data vestavěná v aplikaci, funguje offline)
- Poslední rok historie se doplňuje denními cenami z CoinGecko (cache 12 hodin)
- Zvýraznění míst, kde cena klesla pod support (červené pruhy a body v grafu)
- Karta „Cena pod supportem" s přehledem období, délkou a hloubkou propadu
- Tooltip grafu ukazuje historickou cenu a její odchylku od fair value

### 🎨 Vylepšeno
- Graf Power Law je čitelný i ve světlém tématu (mřížka, popisky, čára DNES)
- Značky halvingů v grafu odpovídají skutečným datům halvingů

### 🐛 Opraveno
- Windows: nastavení „zavírat do tray" se po restartu aplikace nepřeneslo do backendu
- Tray menu „Aktualizovat" obnoví data bez znovunačtení celé stránky
- Power Law už neposílá vlastní dotaz na cenu, když ji má karta s živou cenou

### 🔧 Technické
- Verze sjednocena na 1.1.0 včetně `package.json`
- Cache verze v service workeru: `btc-cykly-v1.1.0`

## [1.0.1] - 2026-05-06

### ✨ Přidáno
- Live BTC cena z CoinGecko API s automatickým refreshem každých 5 minut
- Zobrazení posledního ATH (cena + datum) v záložce CYKLUS
- Vizuální progress bar vzdálenosti od ATH
- Push notifikace při překonání ATH (Tauri Windows + PWA Android)
- Anti-spam ochrana notifikací (reset při poklesu pod 95% ATH)
- 24-hodinová změna ceny (zelená/červená)
- Vibrace při ATH notifikaci na mobilu

### 🎨 Vylepšeno
- Mobilní layout karty s cenou (vertikální zobrazení na úzkých obrazovkách)
- Cache verze v service workeru: `btc-cykly-v1.0.1`

### 🔧 Technické
- Verze v `tauri.conf.json`, `Cargo.toml`, `manifest.json` sjednocena
- Verze viditelná v footer aplikace + Settings panelu

## [1.0.0] - 2026-04-30

### ✨ Přidáno
- První release: Tauri Windows aplikace + PWA verze
- 4letý Bitcoin cyklus (1064 dní býk + 364 dní medvěd)
- Power Law model (kalibrace na Bitbo live chart)
- Halving countdown
- Vizuální časová osa pro budoucí cykly
- Settings panel (vlastní délky cyklu, fonty, téma)
- Lokální ukládání nastavení (localStorage)
- Offline režim přes service worker (PWA)
- Native Windows notifikace (Tauri)
- System tray ikona (Tauri)
- Autostart Windows (Tauri)

---

## Konvence verzování

Projekt používá [Semantic Versioning](https://semver.org/lang/cs/):

```
MAJOR.MINOR.PATCH
  │     │     │
  │     │     └── opravy bugů, drobné úpravy (1.0.X)
  │     └── nové funkce zpětně kompatibilní (1.X.0)
  └── velké změny, nekompatibility (X.0.0)
```

### Kdy zvedat verzi

- **PATCH (1.0.X)** — oprava bugu, drobná úprava UI, optimalizace
- **MINOR (1.X.0)** — nová funkce (přidaná karta, nový tab, nová API integrace)
- **MAJOR (X.0.0)** — kompletní redesign, breaking change v ukládání nastavení

### Při jakékoli změně se musí aktualizovat

1. `tauri.conf.json` — Tauri verze
2. `Cargo.toml` — Rust package verze
3. `manifest.json` — PWA manifest
4. `service-worker.js` — `CACHE_NAME` (jinak uživatelé nedostanou novou verzi!)
5. `index.html` — `<div class="sg-row">Verze</div>` (Settings panel)
6. `index.html` — footer s `v1.X.X`
7. `make-portable.bat` — README.txt template
8. `README.md` — sekce **Aktuální verze** + **Changelog**
9. `CHANGELOG.md` — nová sekce s detaily
