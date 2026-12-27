import { randomBytes } from 'node:crypto';

const LANGS = { de: 'Deutsch', en: 'English', fr: 'Français', es: 'Español', it: 'Italiano', nl: 'Nederlands', pt: 'Português', pl: 'Polski', ru: 'Русский', ja: '日本語', ko: '한국어', tr: 'Türkçe', sv: 'Svenska', da: 'Dansk', no: 'Norsk', fi: 'Suomi' };
const json = v => JSON.stringify(v).replace(/</g, '\\u003c');

/** The set-up page: one self-contained document without external resources. */
export function page(state) {
  const nonce = randomBytes(16).toString('base64');
  const body = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Easynews Ultra</title>
<style nonce="${nonce}">
:root{--bg:#f4f5f2;--card:#fff;--ink:#1c211d;--soft:#5b655d;--line:#cfd5cf;--key:#12664a;--on:#fff;--bad:#a3261c}
@media(prefers-color-scheme:dark){:root{--bg:#121613;--card:#1b211d;--ink:#e9eee9;--soft:#a0aca3;--line:#38423b;--key:#5fd0a3;--on:#0c1a14;--bad:#ff9a8f}}
*{box-sizing:border-box}[hidden]{display:none!important}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,sans-serif}
main{max-width:640px;margin:0 auto;padding:32px 16px 64px}
header{display:flex;justify-content:space-between;align-items:baseline;gap:16px}
h1{font-size:1.75rem;margin:0;letter-spacing:-.02em}h2{font-size:1.05rem;margin:0 0 12px}
p{margin:4px 0 16px;color:var(--soft)}
section{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:20px;margin:16px 0}
label{display:block;font-weight:600;margin:12px 0 4px}
input[type=text],input[type=password],input[type=number],select{width:100%;font:inherit;color:inherit;background:var(--bg);border:1px solid var(--line);border-radius:6px;padding:10px}
.two{display:grid;grid-template-columns:1fr 1fr;gap:0 16px}@media(max-width:480px){.two{grid-template-columns:1fr}}
.chips{display:flex;flex-wrap:wrap;gap:8px}
.chips button{background:none;color:inherit;border:1px solid var(--line);font-weight:400;padding:6px 12px}
.chips button[aria-pressed=true]{border-color:var(--key);color:var(--key);font-weight:600}
.check{display:flex;gap:10px;align-items:center;font-weight:400}.check input{flex:none;width:18px;height:18px;accent-color:var(--key)}
button,.button{font:inherit;font-weight:600;border:0;border-radius:6px;padding:10px 16px;background:var(--key);color:var(--on);cursor:pointer;text-decoration:none;display:inline-block}
button.plain{background:none;color:var(--key);border:1px solid var(--line)}button:disabled{opacity:.55;cursor:wait}
:focus-visible{outline:3px solid var(--key);outline-offset:2px}
.row{display:flex;flex-wrap:wrap;gap:10px;margin-top:16px}.small{font-size:.875rem;color:var(--soft)}
section>p:last-child{margin-bottom:0}
#message{min-height:1.5em;margin:12px 0 0}.bad{color:var(--bad)}
.hit{border-top:1px solid var(--line);padding:10px 0;font-size:.875rem;overflow-wrap:anywhere;white-space:pre-line}
</style></head><body><main>
<header><h1>Easynews Ultra</h1><button class="plain" id="ui" type="button"></button></header>
<p data-t="intro"></p>
<form id="setup" method="post" novalidate>
<section><h2 data-t="account"></h2>
<label for="username" data-t="user"></label><input id="username" name="username" type="text" autocomplete="username" autocapitalize="none" spellcheck="false">
<label for="password" data-t="pass"></label><input id="password" name="password" type="password" autocomplete="current-password">
<p class="small" data-t="safe"></p></section>
<section><h2 data-t="langs"></h2><p class="small" data-t="langsHelp"></p><div class="chips" id="languages"></div>
<label class="check"><input id="languageOnly" type="checkbox"><span data-t="only"></span></label></section>
<section><h2 data-t="list"></h2><div class="chips" id="qualities"></div>
<label for="sort" data-t="sort"></label><select id="sort"><option value="quality" data-t="sQuality"></option><option value="size" data-t="sSize"></option><option value="date" data-t="sDate"></option></select>
<div class="two"><div><label for="perQuality" data-t="per"></label><input id="perQuality" type="number" min="0" max="500"></div>
<div><label for="maxSizeGB" data-t="max"></label><input id="maxSizeGB" type="number" min="0" max="500" step="0.5"></div></div>
<p class="small" data-t="zero"></p></section>
<button id="save" type="submit" data-t="save"></button><p id="message" role="status"></p>
</form>
<section id="done" hidden><h2 data-t="ready"></h2><p class="small" data-t="link"></p>
<label for="address" data-t="address"></label><input id="address" type="text" readonly>
<div class="row"><a class="button" id="install" data-t="install"></a><button class="plain" id="copy" type="button" data-t="copy"></button></div></section>
<section><h2 data-t="test"></h2><p class="small" data-t="testHelp"></p>
<label for="id" data-t="id"></label><input id="id" type="text" value="tt0903747:1:2" autocapitalize="none" spellcheck="false">
<div class="row"><button class="plain" id="run" type="button" data-t="run"></button><button class="plain" id="report" type="button" data-t="report" hidden></button></div>
<div id="result" aria-live="polite"></div></section>
<p class="small">Easynews Ultra ${state.version}. <span data-t="free"></span></p>
</main>
<script nonce="${nonce}">
const S=${json(state)},LANGS=${json(LANGS)},Q=['2160p','1080p','720p','576p','480p'];
const T={en:{intro:'Watch from your own Easynews account in Stremio, Nuvio and AIOStreams.',account:'Easynews login',user:'User name',pass:'Password',safe:'The login is encrypted with a key that only this server has. It is used for Easynews and nothing else.',langs:'Languages',langsHelp:'Tap in order of preference. These languages are always at the top of the list, in this order.',only:'Hide files that are only in other languages',list:'Results',sort:'Sort within each language',sQuality:'Best resolution first',sSize:'Largest file first',sDate:'Newest first',per:'Entries per resolution',max:'Largest file (GB)',zero:'0 means no limit.',save:'Check login and create link',ready:'Ready to install',link:'Anyone with this address can use your Easynews account. Do not share it.',address:'Add-on address',install:'Open in Stremio',copy:'Copy address',copied:'Copied',test:'Try a search',testHelp:'Shows what is found, what is sorted out and how long it takes.',id:'IMDb number, with :season:episode for series',run:'Search',report:'Copy report',free:'Free software, not affiliated with Easynews or Stremio.',busy:'Checking…',eLogin:'Easynews rejected this login. Check user name and password.',eMissing:'Enter user name and password first.',eLimit:'Too many attempts. Wait a minute.',eDown:'The server of this add-on could not reach Easynews. Try again.',eServer:'The add-on itself did not answer. Is it still running?',eStorage:'Your login is fine, but the add-on cannot save its key in the data folder. Set the environment variable SECRET to a long random text and create the container again, or make the folder writable.',eId:'That is not a valid number. Example: tt0903747:1:2',eNone:'No title was found for this number.',keep:'saved, leave empty to keep it',sum:(r)=>r.title+': '+r.matched+' matching files, '+r.shown+' shown, out of '+r.read+' read. '+(r.totalMs/1000).toFixed(1)+' s. '+r.playable.working+' of the first '+r.playable.checked+' can be played.'},
de:{intro:'Aus deinem eigenen Easynews-Account in Stremio, Nuvio und AIOStreams schauen.',account:'Easynews-Zugang',user:'Benutzername',pass:'Passwort',safe:'Die Zugangsdaten werden mit einem Schlüssel verschlüsselt, den nur dieser Server hat. Sie werden nur für Easynews verwendet.',langs:'Sprachen',langsHelp:'In der gewünschten Reihenfolge antippen. Diese Sprachen stehen immer ganz oben, genau in dieser Reihenfolge.',only:'Dateien ausblenden, die es nur in anderen Sprachen gibt',list:'Ergebnisse',sort:'Innerhalb jeder Sprache sortieren',sQuality:'Beste Auflösung zuerst',sSize:'Größte Datei zuerst',sDate:'Neueste zuerst',per:'Einträge pro Auflösung',max:'Größte Datei (GB)',zero:'0 bedeutet keine Grenze.',save:'Zugang prüfen und Link erstellen',ready:'Bereit zum Installieren',link:'Wer diese Adresse hat, kann deinen Easynews-Account nutzen. Gib sie nicht weiter.',address:'Add-on-Adresse',install:'In Stremio öffnen',copy:'Adresse kopieren',copied:'Kopiert',test:'Suche ausprobieren',testHelp:'Zeigt, was gefunden und was aussortiert wird und wie lange es dauert.',id:'IMDb-Nummer, bei Serien mit :Staffel:Folge',run:'Suchen',report:'Bericht kopieren',free:'Freie Software, nicht mit Easynews oder Stremio verbunden.',busy:'Wird geprüft…',eLogin:'Easynews hat diesen Zugang abgelehnt. Prüfe Benutzername und Passwort.',eMissing:'Gib zuerst Benutzername und Passwort ein.',eLimit:'Zu viele Versuche. Warte eine Minute.',eDown:'Der Server dieses Add-ons konnte Easynews nicht erreichen. Versuche es noch einmal.',eServer:'Das Add-on selbst hat nicht geantwortet. Läuft es noch?',eStorage:'Dein Zugang stimmt, aber das Add-on kann seinen Schlüssel nicht im Datenordner speichern. Setze die Umgebungsvariable SECRET auf einen langen, zufälligen Text und erstelle den Container neu, oder gib dem Ordner Schreibrechte.',eId:'Das ist keine gültige Nummer. Beispiel: tt0903747:1:2',eNone:'Zu dieser Nummer wurde kein Titel gefunden.',keep:'gespeichert, leer lassen zum Behalten',sum:(r)=>r.title+': '+r.matched+' passende Dateien, '+r.shown+' angezeigt, '+r.read+' gelesen. '+(r.totalMs/1000).toFixed(1).replace('.',',')+' s. '+r.playable.working+' der ersten '+r.playable.checked+' sind abspielbar.'}};
const $=i=>document.getElementById(i);let c={...S.config},token=S.token,ui=token?c.ui:(navigator.language||'').startsWith('de')?'de':'en',last;
function chips(id,all,name){const box=$(id);box.textContent='';for(const k of all){const b=document.createElement('button');b.type='button';const at=c[id].indexOf(k);b.setAttribute('aria-pressed',at>=0);b.textContent=(id==='languages'&&at>=0?'⭐ '+(at+1)+'. ':'')+name(k);b.onclick=()=>{c[id]=at>=0?c[id].filter(x=>x!==k):[...c[id],k];chips(id,all,name);[...box.children][all.indexOf(k)].focus()};box.append(b)}}
function draw(){document.documentElement.lang=ui;for(const e of document.querySelectorAll('[data-t]'))e.textContent=T[ui][e.dataset.t];$('ui').textContent=ui==='de'?'English':'Deutsch';$('password').placeholder=token?T[ui].keep:'';chips('languages',Object.keys(LANGS),k=>LANGS[k]);chips('qualities',Q,k=>k==='2160p'?'4K':k)}
for(const k of['username','sort','perQuality','maxSizeGB'])$(k).value=c[k]??'';$('languageOnly').checked=!!c.languageOnly;
const read=()=>({...c,ui,username:$('username').value,password:$('password').value,sort:$('sort').value,perQuality:+$('perQuality').value,maxSizeGB:+$('maxSizeGB').value,languageOnly:$('languageOnly').checked});
async function post(path,extra){let r;try{r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({config:read(),token,...extra})})}catch{throw T[ui].eServer}const j=await r.json().catch(()=>({}));if(r.ok)return j;throw T[ui][{login:'eLogin',missing:'eMissing',limit:'eLimit',id:'eId','not found':'eNone',storage:'eStorage',down:'eDown'}[j.error]||'eServer']+(j.detail?' ('+j.detail+')':'')}
function say(el,text,bad){el.textContent=text;el.className=bad?'bad':''}
$('ui').onclick=()=>{ui=ui==='de'?'en':'de';draw()};
function show(){const a=(S.publicUrl||location.origin)+'/'+token+'/manifest.json';$('address').value=a;$('install').href=a.replace(/^https?:/,'stremio:');$('done').hidden=false}
$('setup').onsubmit=async e=>{e.preventDefault();$('save').disabled=true;say($('message'),T[ui].busy);try{token=(await post('/api/config')).token;say($('message'),'');$('password').value='';$('password').placeholder=T[ui].keep;show();$('done').scrollIntoView({block:'nearest'});$('address').focus()}catch(e){say($('message'),String(e),true)}$('save').disabled=false};
const copy=async(b,text)=>{try{await navigator.clipboard.writeText(text)}catch{const t=document.createElement('textarea');t.value=text;document.body.append(t);t.select();document.execCommand('copy');t.remove()}const old=b.dataset.t;b.textContent=T[ui].copied;setTimeout(()=>b.textContent=T[ui][old],1500)};
$('copy').onclick=()=>copy($('copy'),$('address').value);
$('run').onclick=async()=>{const out=$('result');$('run').disabled=true;out.replaceChildren();const p=document.createElement('p');out.append(p);say(p,T[ui].busy);try{last=await post('/api/test',{id:$('id').value.trim()});say(p,T[ui].sum(last));for(const f of last.files){const d=document.createElement('div');d.className='hit';d.textContent=f.name.replace('Easynews Ultra\\n','')+'\\n'+f.description;out.append(d)}$('report').hidden=false}catch(e){say(p,String(e),true)}$('run').disabled=false};
$('report').onclick=()=>copy($('report'),JSON.stringify(last,null,1));
draw();if(token)show();
</script></body></html>`;
  return { body, nonce };
}
