// Che cosa è configurato su questo deploy, detto dal server stesso.
//
// Perché esiste: quando l'editor non salva, le cause possibili stanno TUTTE nella configurazione del
// progetto Pages (binding del bucket, variabili di Access, parola d'ordine) e nessuna si vede da fuori.
// Senza questo indirizzo l'unico modo di sapere quale mancava era aprire il pannello, premere Salva e
// leggere una riga di stato: un giro che richiede il browser di chi è autorizzato. Qui la stessa risposta
// si ottiene con una richiesta sola, da chiunque, anche prima di aver fatto il login.
//
//   GET /api/stato -> { r2, accessTeam, accessAud, parolaDOrdine, scrive, manca: [...] }
//
// Che cosa si espone, e perché si può:
//   - `accessTeam` e `accessAud` in chiaro: NON sono segreti. Cloudflare Access li mette nell'URL di login
//     che serve a qualunque visitatore passi su un percorso protetto (il nome del team nel dominio, l'AUD
//     nel parametro `kid`). Scriverli qui non aggiunge niente a chi guarda, e permette di verificare che
//     siano quelli giusti senza entrare in Zero Trust.
//   - `EDIT_TOKEN`: solo la PRESENZA (`parolaDOrdine: true`), mai il valore. Sapere che una serratura c'è
//     non aiuta ad aprirla.
// Niente qui dice chi è autorizzato, né permette di scrivere: le scritture restano quelle di
// `api/authoring/*`, dietro `verifyWriter` (src/server/access.js).
export async function onRequest({ env }) {
  const team = env.ACCESS_TEAM || null;
  const aud = env.ACCESS_AUD || null;
  const access = !!(team && aud);
  const parola = !!env.EDIT_TOKEN;

  // Frasi già pronte da leggere: le legge una persona che sta cercando di capire perché non salva, e il
  // pannello dell'editor le mostra tali e quali.
  const manca = [];
  if (!env.AUTHORING) manca.push('il binding R2 `AUTHORING` (Settings -> Bindings -> R2, bucket aikido-pixel-authoring)');
  if (!access && !parola) {
    manca.push(team || aud
      ? `Access è configurato a metà: c'è ${team ? 'ACCESS_TEAM' : 'ACCESS_AUD'}, manca ${team ? 'ACCESS_AUD' : 'ACCESS_TEAM'}`
      : 'come autorizzare chi scrive: o ACCESS_TEAM + ACCESS_AUD (Cloudflare Access), o EDIT_TOKEN (parola d\'ordine)');
  }

  return new Response(`${JSON.stringify({
    r2: !!env.AUTHORING,
    accessTeam: team,
    accessAud: aud,
    parolaDOrdine: parola,
    // Chi può scrivere, secondo la precedenza di `verifyWriter`.
    scrive: access ? 'access' : (parola ? 'parola d\'ordine' : 'nessuno'),
    manca,
  }, null, 2)}\n`, {
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}
