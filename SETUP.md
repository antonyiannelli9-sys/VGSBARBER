# Configurazione prenotazioni VG's Barber

Il sito resta HTML/CSS/JavaScript statico; gli endpoint sotto `api/` sono Vercel Functions Node.js. Le chiavi Supabase e Google sono lette solo dai processi server-side. Il frontend non contiene credenziali e non usa dati simulati.

## 1. Configurare servizi e orari

Modificare `config/booking.js` prima del deploy:

- I nomi e i prezzi iniziali riprendono il listino già pubblicato e sono modificabili. Le descrizioni sono lasciate vuote e non sono stati aggiunti servizi.
- Impostare `durationMinutes` per ciascun servizio, con la durata reale in minuti.
- Configurare `openingHours` usando la numerazione ISO (1=lunedì, …, 7=domenica), intervalli aperti e pause. Esempio di forma, da sostituire con gli orari reali:

  ```js
  1: [
    { open: "09:00", close: "13:00", breaks: [] },
    { open: "14:00", close: "18:00", breaks: [{ start: "16:00", end: "16:15" }] },
  ],
  ```

- Lasciare un giorno con `[]` per indicarlo come chiuso. Inserire le chiusure straordinarie in `closedDates` con formato `YYYY-MM-DD`.
- `slotTimesByWeekday` contiene gli orari di inizio ammessi per ciascun giorno ISO; disponibilità e prenotazione validano entrambe questa lista. `maxAdvanceDays` limita quanto in avanti accettare prenotazioni.

La configurazione attuale usa Europe/Rome, appuntamenti di 60 minuti, lunedì/martedì/giovedì/venerdì 09:30–13:00 e 14:30–19:00, sabato 09:00–18:30 continuato, mercoledì e domenica chiusi. Gli slot prenotabili sono esplicitati in `slotTimesByWeekday`; il server non genera orari intermedi. Prezzi e catalogo pubblicati non sono una conferma che siano ancora quelli desiderati: verificarli prima del deploy.

## 2. Configurare Supabase

1. Creare un progetto Supabase e aprire **SQL Editor**.
2. Eseguire `db/migrations/202612280001_booking_system.sql`.
3. Da **Project Settings → API** copiare Project URL e `service_role` key. La chiave `service_role` è un segreto: inserirla solo nelle variabili server-side Vercel, mai nel codice, nel browser o in variabili `VITE_*`/`NEXT_PUBLIC_*`.
4. La migration abilita RLS e non crea policy pubbliche. Le tabelle sono accessibili alle funzioni tramite `service_role`; non concedere accesso anonimo/autenticato alle prenotazioni.

La tabella conserva una copia dei dati del servizio al momento della prenotazione. Un vincolo PostgreSQL di esclusione impedisce sovrapposizioni tra prenotazioni attive anche quando arrivano richieste simultanee. La prenotazione resta `pending_sync`/`sync_failed` e continua a occupare l'intervallo finché non viene sincronizzata o annullata da un operatore tramite Supabase.

## 3. Configurare Google Calendar

1. In Google Cloud creare/selezionare un progetto, abilitare **Google Calendar API** e creare un Service Account.
2. Generare la chiave JSON del Service Account in un ambiente amministrativo sicuro. Non aggiungere il JSON al repository.
3. Condividere il calendario del salone con l'indirizzo email del Service Account, assegnando il permesso di apportare modifiche agli eventi.
4. Usare l'ID del calendario (da **Impostazioni calendario → Integra calendario**), non l'indirizzo email dell'account, come `GOOGLE_CALENDAR_ID`.
5. Impostare `GOOGLE_SERVICE_ACCOUNT_EMAIL` con l'email del Service Account e `GOOGLE_PRIVATE_KEY` con il valore `private_key` del JSON. Vercel accetta la chiave PEM multilinea; se incollata con `\n` letterali, il backend li converte in newline.

Il server usa OAuth con scope Calendar, legge gli orari occupati tramite FreeBusy e crea eventi con fuso `Europe/Rome`. L'ID evento è deterministico per prenotazione: un tentativo di recupero non crea eventi duplicati se Google ha salvato l'evento ma la risposta si è persa.

## 4. Environment Variables Vercel

In **Project → Settings → Environment Variables** aggiungere le variabili seguenti per Production e, se necessario, Preview/Development:

| Variabile | Valore |
| --- | --- |
| `SUPABASE_URL` | URL del progetto Supabase |
| `SUPABASE_SERVICE_ROLE_KEY` | Chiave `service_role` Supabase |
| `GOOGLE_SERVICE_ACCOUNT_EMAIL` | Email del Service Account |
| `GOOGLE_PRIVATE_KEY` | Chiave privata PEM corrispondente |
| `GOOGLE_CALENDAR_ID` | ID del calendario condiviso |
| `CRON_SECRET` | Segreto casuale robusto per proteggere il recupero; ad esempio generarlo con `openssl rand -hex 32` |

Non aggiungere queste chiavi ai file pubblici `.env`, HTML, JavaScript o CSS. Dopo ogni modifica alle variabili, ridistribuire il progetto affinché le funzioni le ricevano. Le credenziali Google non sono incluse nel repository: finché non sono impostate, gli endpoint di disponibilità/prenotazione restituiscono un errore esplicito, non una disponibilità simulata.

## 5. Deploy su Vercel

1. Collegare questo repository al progetto Vercel (preset **Other**/statico; nessun build command o dipendenza npm è richiesto).
2. Impostare le variabili d'ambiente, eseguire la migration e configurare `config/booking.js`.
3. Fare deploy e verificare che `/api/services` risponda con il catalogo configurato.
4. Impostare un dominio HTTPS per il progetto. Le pagine statiche sono servite dalla root e Vercel rileva automaticamente le funzioni in `api/`.

## 6. Recupero sincronizzazione Calendar

Se il salvataggio su Supabase riesce ma Google Calendar non è raggiungibile, la prenotazione **non viene mostrata come confermata**. Rimane in stato `sync_failed`, riserva lo slot e conserva un codice di errore non sensibile. Quando le credenziali/il calendario tornano disponibili, richiamare l'endpoint protetto:

```sh
curl -H "Authorization: Bearer $CRON_SECRET" \
  "https://IL-TUO-DOMINIO/api/reconcile"
```

Il risultato riporta prenotazioni elaborate, sincronizzate e ancora fallite. È possibile pianificare questa chiamata da un cron esterno o da Vercel Cron compatibilmente con il piano scelto. L'endpoint usa `CRON_SECRET` come Bearer token e può elaborare in sicurezza richieste ripetute.

Una prenotazione rimasta non confermata può anche essere ritentata dal cliente reinviando lo stesso modulo; se il browser è stato chiuso, l'operatore deve prima verificare e recuperare lo stato in Supabase tramite l'endpoint protetto.

## 7. Test

Test locali senza dipendenze aggiuntive:

```sh
node --test tests/booking.test.js
```

Verificare inoltre sul deploy:

1. Senza credenziali Calendar, la UI mostra un errore e non conferma alcuna prenotazione.
2. Dopo aver configurato servizi/orari e tutte le chiavi, controllare che le disponibilità escludano eventi Calendar, pause, chiusure e prenotazioni esistenti.
3. Inviare una prenotazione di prova e controllare lo stato `confirmed` in Supabase e l'evento corrispondente nel calendario.
4. Inviare richieste concorrenti sullo stesso intervallo: deve essere confermata al massimo una prenotazione.
5. Disattivare temporaneamente l'accesso del Service Account al calendario, verificare che non appaia la conferma, ripristinare l'accesso e richiamare `/api/reconcile`.

La vecchia area admin era una demo locale in `localStorage` e non un'autenticazione sicura. È stata disattivata; la consultazione/gestione amministrativa si effettua tramite Supabase con un account autorizzato. Non è stato aggiunto un pannello admin pubblico.
