# Silnik (`szs_engine`)

Wskaźniki napędu hybrydowego na iDrive 7 (MGU), pisane pod X5 xDrive45e (G05, silnik B58). Na górze pięć okrągłych
zegarów w stylu M, w środku największy: **MOC**. Na dole kafle z temperaturami.

![W trakcie jazdy](docs/preview-hard.png)

Przy każdym otwarciu ekranu wskazówki robią „check”: wychodzą do końca skali i wracają (`config.js` → `sweepMs`).

## Kolory według trybu jazdy

Ekran zmienia kolory razem z przełącznikiem trybu jazdy (FES `statusFESVehicleDynamicSwitchHMI`, na aucie działa): **Sport**
(wszystkie warianty, też Boost) czerwonawe tło i pierścienie, **Hybrid** (i Comfort, Eco Pro, Adaptive) jak zawsze,
**Electric** niebieskawe. Ostrzeżenia zostają w swoich kolorach. Wyłączenie: `config.js` → `modeThemes: false`.

| Sport | Hybrid | Electric |
|---|---|---|
| ![Sport](docs/theme-sport.png) | ![Hybrid](docs/theme-hybrid.png) | ![Electric](docs/theme-electric.png) |

## Zegary (od lewej, `config.js` → `layout`)

| Zegar | Skąd wartość |
|---|---|
| **Doładowanie**, bar nad ciśnieniem otoczenia | FES `statusSwitchDriveDynamicSport2.displayBoostPressure`; jeśli auto go nie podaje: DME (OBD 0x70 / 0x0B minus ciśnienie otoczenia 0x33) |
| **Olej silnika**, °C (zimny: „do 4000 obr.”) | CDS `statusEngineTemperature`; zapasowo DME OBD 0x5C |
| **Moc** (środek), kW albo KM (`powerUnit`): **zewnętrzny pierścień** w kolorach M = silnik spalinowy, **wewnętrzny niebieski** = elektryk, każdy ze swoją białą wskazówką; **szara kreska** na wewnętrznym = limit, ile bateria może teraz oddać. W środku suma (im więcej kW, tym bardziej czerwonawa), pod nią dwie liczby: silnik na szaro, elektryk na niebiesko, pod pierścieniem napis MOC. Przy hamowaniu wewnętrzny świeci na jasnoniebiesko jako **odzysk** | silnik: moment na wale (FES `statusActualValueTorque2`) × obroty ÷ 9549; elektryk: napięcie × prąd baterii HV ze sterownika baterii SME (`DDB4` × `DD69`); limit: prąd rozładowania SME `DD7D` × napięcie. Tylko odczyt, przy otwartym ekranie. Moc baterii to elektryk plus elektryczne grzanie i klimatyzacja |
| **Płyn chłodzący**, °C | CDS `statusEngineTemperature`; zapasowo DME OBD 0x05 |
| **Bateria HV**: naładowanie w % (stan naładowania, nie pojemność), obok napięcie HV, pod spodem najniższe napięcie z jazdy albo „zimna / ciepła: mniej mocy” | `Efficiencytainment2.statusChargeOfBatteryHybrid` (surowe 0–255 = 0–100 %; surowe 115 przy 21 km zasięgu na prądzie); napięcie z SME `DDB4` (potwierdzone na X5 45e w aplikacji eDrive z repo kitu) |

Boczne zegary mają ten sam rozmiar, a odstęp między każdymi dwoma pierścieniami jest taki sam (`pages.js` →
`LAYOUTS`). Strefy (zimny, gorący, czerwone pole) i zakresy skal: `config.js` → `gauges`.

## Kafle (`config.js` → `tiles`)

**Dolot** (DME OBD 0x0F) · **Skrzynia** (`BasicDataSet.valueTemperatureTransmissionOil`, pokazywana dopiero, gdy wartość się
zmienia; na aucie działa) · **Temp. baterii** HV (`Efficiencytainment2.statusBatteryTemperature`; poniżej 10 °C i powyżej
40 °C elektryk daje mniej mocy, `config.js` → `hvTemp`) · **Turbo**: „OK” albo sekundy do odczekania przed wyłączeniem, w rogu ciepło turbo w %, pasek = ciepło (model z ZASADY.md) · **Zapłon**: wyprzedzenie z DME (OBD 0x0E), poniżej 0° „cofnięty” (spalanie stukowe). Każdy kafel:
liczba, w rogu zakres normy (poza normą: stan w kolorze, np. „gorący”) i pasek z segmentów w kolorach M. Do wstawienia też: `energy` (kWh w baterii), `avail` (limit mocy baterii jako kafel),
`rpm`, `soc`, `hvv`.

## Dochładzanie turbo

Kafel **Turbo** pokazuje „OK” albo, po mocnej jeździe, pomarańczowe sekundy do odczekania przed wyłączeniem (pasek = ciepło
turbo). Ten sam komunikat może też stać pod zegarem mocy (`config.js` → `coolBanner`). Zasada: [ZASADY.md](ZASADY.md).

![Postój po mocnej jeździe](docs/preview-stop.png)

## Sterownik silnika (DME): tylko odczyt

Aplikacja pyta DME (adres 0x12) tylko o to, czego nie wysyła samo auto, tylko gdy ekran jest otwarty, i tylko
odczytem: łącze `kit/runtime/readonly-diag.js` przepuszcza wyłącznie usługi 0x22 (ReadDataByIdentifier) i OBD 0x01.
Każde inne żądanie (zapis, sesje, kasowanie błędów, sterowanie) jest odrzucane, zanim cokolwiek wyjdzie z head unitu;
test `test/szs_engine/dme.test.js` to sprawdza. Ustawienie **Odczyt ze sterownika silnika → Nigdy** wyłącza DME
całkiem (wtedy brak zegara dolotu).

## Pliki

- `apps/szs_engine/main.js`: sygnały, DME, odświeżanie ekranu, log. Każdy callback w `guard()` (3 awarie w ~30 s
  kasują wszystkie aplikacje).
- `cooldown.js`: zasada dochładzania turbo (czysta funkcja, testy w `test/szs_engine/cooldown.test.js`); jej stan
  jest zapisywany w `cooldown.json` w folderze danych, więc przetrwa restart.
- `vitals.js`: skalowanie sygnałów, co mówi każdy zegar i gotowość silnika. `dme.js`: odczyty z DME. `pages.js`: rysowanie.
- `config.js`: wszystkie liczby do strojenia.
- Czcionka liczb: Manrope 800, pochylona i zwężona (`kit/runtime/fonts/dial.json`, robiona przez
  `python3 -I tools/bake_dial_font.py tools/fonts/Manrope-wght.ttf kit/runtime/fonts/dial.json 800 0.2 0.88`).
  Inne warianty do wyboru: `docs/fonts-compare.png` (A: obecna, B: cienka pochylona, C: prosta wąska).

## Testy i podgląd (na komputerze, bez auta)

```bash
node test/run.js
```

```bash
node tools/preview.js docs/preview-hard.png hard
```

Sceny podglądu: `hard`, `ok`, `cold`, `none`, `sweep`. Budowanie paczki jak w Store: `python3 kit/tools/build.py
szs_engine` w kopii z folderem `oap-sdk/` (index.js + package.json), którego nie ma w repo.

## Status: niesprawdzone na aucie

- **Doładowanie z FES** (skala 0,01 bar) i **moment z FES** to skale z innych aut; w logu są pierwsze surowe wartości
  (`raw FES boost`, `raw engine temperatures`) do sprawdzenia. Auto ustawione na psi: jeszcze nieobsługiwane.
- **Olej w skrzyni** z `BasicDataSet`: skala (+48) wzięta z innych aut; czy 45e go wysyła, pokaże log (`raw gearbox oil`).
- **DME B58 w 45e**: czy odpowiada na identyfikatory OBD F470 / F40B / F40F / F433 przez head unit, nie wiadomo.
  Odmowa jest w logu (`dme: boost not read (...)`) i wtedy zegar pokazuje „brak danych”.
- **Liczby dochładzania** (`config.js` → `cooldown`) to rozsądne założenia, nie dane BMW; B58 ma elektryczną pompę,
  która po zgaszeniu sama chłodzi turbo, więc podpowiedź jest raczej ostrożna.
- Co 5 minut linia `status:` w logu aplikacji: wartości, źródła, stan dochładzania i liczniki DME.

## Instalacja (przez MGU Store, gdy będziesz gotów)

Repozytorium na GitHubie z `mgu-repo.json`, w Store **Add source** → `<login>/<repo>` → **Silnik**. Wymaga
`idrive7-renderd` i `mgu-inputgate`. Nigdy nie zabijaj aplikacji ani MainApp ręcznie.
