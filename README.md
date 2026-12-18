# Propozycje Gier

[Otwórz aplikację](https://plyta-git.github.io/propozycje-gier/) · [Wersja klasyczna](https://plyta-git.github.io/propozycje-gier/legacy.html)

Aplikacja do wyboru gier z widzami Twitch. Działa w przeglądarce. Nie wymaga logowania i nie wysyła wiadomości na czat.

## Prowadzenie wyboru

1. **Zbieranie.** Na początku wpisz nick kanału Twitch lub wybierz **Pomiń**. Przy kolejnej wizycie aplikacja automatycznie połączy się z zapamiętanym kanałem. Kliknij nick na górnym pasku, aby zmienić kanał lub go rozłączyć. Widz zgłasza grę komendą `!gra https://store.steampowered.com/app/1145360/` lub `!gra 1145360`. Komenda `!gra cofnij` wycofuje ostatnie zgłoszenie widza. Powtórzenie gry przez inną osobę dodaje poparcie. Jeśli zgłaszający się wycofa, jego miejsce zajmuje pierwsza osoba popierająca. Możesz również ręcznie wpisać link lub ID. Limit 2–24 zmienisz obok licznika. Filtry dotyczą nowych zgłoszeń.
2. **Przegląd.** Sprawdź szczegóły, oznacz gry już ograne i usuń niechciane propozycje. Gra zachowuje literę przez cały udział w puli. Można wznowić zbieranie albo od razu wybrać jedyną grę.
3. **Wybór.** Wybierz format. Prowadzący może wstrzymać głosowanie, wrócić do wyboru formatu i cofnąć ostatnią decyzję przyciskiem lub Ctrl+Z.
4. **Finał.** Przycisk **Gramy!** dopisuje grę do ogranych. Link do Steam i kopiowanie wyniku działają osobno. Nowa pula zachowuje ustawienia i listy.

## Formaty

- **Ocena.** Prowadzący ocenia klawiszami 1–5, widzowie komendami od `!A1` do `!A5` dla aktualnej gry A. Ranking łączy ocenę prowadzącego i średnią czatu po połowie, a przy braku jednego wyniku używa dostępnego.
- **Drabinka** i **Król wzgórza.** Widzowie wpisują kod gry, np. `!B`. Prowadzący wskazuje zwycięzcę kliknięciem lub klawiszem 1 albo 2.
- **Eliminacja.** Widzowie głosują na ulubioną grę. Automatyczne zaznaczenie wstrzymuje głosy. Przy remisie na granicy odrzucenia rozstrzyga prowadzący.
- **Koło fortuny.** W trybie **Losuj zwycięzcę** trafiona gra wygrywa, a prowadzący może przyjąć wynik albo powtórzyć losowanie. W trybie **Ostatnia zostaje** trafiona gra znika z koła. Ostatnia automatycznie trafia do finału. Cofnięcie przywraca poprzedni stan. Przy ważeniu połowa prawdopodobieństwa jest rozdzielana równo, druga część proporcjonalnie do wagi lub jej odwrotności w eliminacji. Brakujące oceny zastępuje średnia. W trybie eliminacji procenty określają ryzyko odpadnięcia w najbliższym obrocie.

## Dane i moderacja

Stan zapisywany jest w localStorage w tej przeglądarce. Wyeksportuj osobno pulę z ocenami i listy ogranych oraz zablokowanych gier. Pliki mogą zawierać nazwy i identyfikatory widzów. Import puli nie przywraca trwającej drabinki. Historia cofania jest tymczasowa i resetuje się po zmianie puli przez zgłoszenia.

Przy pierwszym uruchomieniu wersja Broadcast kopiuje pulę do 24 gier, oceny i obsługiwane preferencje z wersji klasycznej. Większe pule oraz rozgrywki rozpoczęte w poprzednim interfejsie są nadal dostępne w **Ustawienia → Wersja klasyczna**. Obie wersje zapisują odtąd zmiany niezależnie.

Oznaczenia treści Steam służą do ukrywania gier 18+. Można włączyć ostrzejszy filtr oraz ręcznie oznaczyć grę w przeglądzie. Automatyczne oznaczenia mogą być niepełne. Dane o cenach w złotych wymagają polskiego języka Steam.

## Uruchomienie lokalne

W katalogu głównym uruchom `python -m http.server 5510 --bind 127.0.0.1` i otwórz [lokalną stronę](http://127.0.0.1:5510/). Testy logiki działają przez `node --test tests/broadcast.test.mjs` w Node.js 22.18+.


## Proxy Steam (wymagane do trailerów, tagów i opisów)
Steam nie pozwala stronom pobierać danych bezpośrednio z przeglądarki, więc w folderze `worker/` jest mały darmowy proxy na Cloudflare Workers (limit darmowy: 100 000 zapytań dziennie).

```
cd worker
npx wrangler login
npx wrangler deploy
```
Proxy działa pod adresem `https://steam-proxy-gry.plyta-git.workers.dev` i jest już wpisane w `js/config.js` — streamerzy nic nie ustawiają. Odpowiada tylko stronie `plyta-git.github.io` (i localhostowi) i tylko na adresy Steam. Własne proxy można podać w **Ustawienia → Adres proxy Steam**.

Jeśli forkujesz projekt: wdroż własny worker poleceniami powyżej i zmień `ALLOWED_ORIGINS` w `worker/worker.js` na swoją domenę.
