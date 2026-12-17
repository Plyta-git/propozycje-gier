# 🎮 Propozycje Gier

Strona dla streamerów do wybierania gier proponowanych przez widzów na czacie Twitch.

**Strona:** https://plyta-git.github.io/propozycje-gier/

## Jak to działa
1. Wpisz nick swojego kanału Twitch i kliknij **Połącz z czatem** (bez logowania, czat jest tylko czytany).
2. Widzowie piszą na czacie: `!gs https://store.steampowered.com/app/632470/Disco_Elysium_The_Final_Cut/`
3. Gra trafia do puli z trailerem, galerią, tagami, opisem i informacją, kto ją dodał.
4. Wybierasz grę jednym z trybów:
   - **⭐ Przegląd** – po kolei przez wszystkie gry; Ty dajesz 1–5 gwiazdek, widzowie głosują osobno na czacie.
   - **📊 Wyniki** – ranking sortowany wg oceny streamera, widzów lub wyniku łącznego.
   - **🏆 Turniej** – drabinka 1 na 1. Widzowie piszą 1 lub 2 (w kolejnym meczu 3 lub 4 itd.), Ty decydujesz.
   - **👑 Król wzgórza** – zwycięzca zostaje na tronie i broni się przed kolejnymi pretendentami.
   - **🔥 Eliminacje** – wszystkie gry naraz, widzowie głosują na ulubione, Ty wyrzucasz najsłabsze co rundę.
   - **🎡 Koło fortuny** – losowanie, opcjonalnie z szansami zależnymi od ocen.

Numery do głosowania nigdy nie powtarzają się w dwóch głosowaniach z rzędu, więc spóźnione wiadomości nie liczą się do następnej gry.
Gry NSFW (wg oznaczeń treści i tagów Steam) są całkowicie ocenzurowane — widać tylko tytuł po najechaniu. Każdą grę można też ręcznie oznaczyć przyciskiem 🔞.

Wszystko zapisuje się w przeglądarce (localStorage); w Ustawieniach jest eksport/import do pliku.

## Proxy Steam (wymagane do trailerów, tagów i opisów)
Steam nie pozwala stronom pobierać danych bezpośrednio z przeglądarki, więc w folderze `worker/` jest mały darmowy proxy na Cloudflare Workers (limit darmowy: 100 000 zapytań dziennie).

```
cd worker
npx wrangler login
npx wrangler deploy
```
Proxy działa pod adresem `https://steam-proxy-gry.plyta-git.workers.dev` i jest już wpisane w `js/config.js` — streamerzy nic nie ustawiają. Odpowiada tylko stronie `plyta-git.github.io` (i localhostowi) i tylko na adresy Steam. Własne proxy można podać w **Ustawienia → Adres proxy Steam**.

Jeśli forkujesz projekt: wdroż własny worker poleceniami powyżej i zmień `ALLOWED_ORIGINS` w `worker/worker.js` na swoją domenę.

## Uruchomienie lokalnie
```
python -m http.server 5510
```
i otwórz http://localhost:5510. Do testów bez czatu w konsoli: `gsSimulate('widz', '!gs https://store.steampowered.com/app/1145360/Hades/')`.
