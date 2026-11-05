// node tests/ui.mjs; open the printed URL and inspect #ui-test-result after the fixture runs.
// Uses fixture API/audio; does not contact the database, MQTT broker or hardware.

import http from 'node:http';
import fs from 'node:fs/promises';

import path from 'node:path';


const root = path.resolve(import.meta.dirname, '..');
let html = await fs.readFile(path.join(root, 'index.html'), 'utf8');
html = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '');
const fixture = `
window.uiErrors = [];
window.addEventListener('error', e => uiErrors.push(e.message));
let session = {user: {displayName:'Operador de prueba'}};
window.SasFieAuth = {getUser:()=>session?.user, isAuthenticated:()=>!!session, getSession:()=>session, logout:async()=>{session=null;dispatchEvent(new Event('sasfie:auth-changed'));}};
window.audioStarts=0;window.audioStops=0;
window.AudioContext=class{state='running';currentTime=0;destination={};resume(){return Promise.resolve();}createOscillator(){return {frequency:{value:0,setValueAtTime(){}},connect(){},disconnect(){},start(){audioStarts++},stop(){audioStops++}}}createGain(){return {gain:{value:0},connect(){},disconnect(){}}}};
let fixtureSnapshot={drills:[], activeDrill:null, workerOnline:true, serverNowMs:Date.now()};
window.requests=[];
window.fetch=async(url, options={})=>{if(url!='/api/drills.php')throw Error('Unexpected request '+url);const body=options.body?JSON.parse(options.body):null;requests.push({method:options.method,body});if(options.method==='POST'){const drill={id:1,name:body.name,status:'IN_PROGRESS',duration_seconds:body.durationSeconds,started_at:'2026-11-05 12:00:00',stops_at_ms:Date.now()+body.durationSeconds*1000,administrator_name:'Operador de prueba',targets:body.deviceCodes.map(code=>({code,start_status:'SENT',stop_status:'PENDING'}))};fixtureSnapshot={drills:[drill],activeDrill:drill,workerOnline:true};}if(options.method==='PATCH'){fixtureSnapshot.drills[0].status='COMPLETED';fixtureSnapshot.activeDrill=null;}fixtureSnapshot.serverNowMs=Date.now();return {ok:true,status:200,json:async()=>structuredClone(fixtureSnapshot)};};
`;
const test = `
(async()=>{const wait=()=>new Promise(r=>setTimeout(r,80));const check=(ok,label)=>{if(!ok)throw Error(label);};
document.getElementById('openDrills').click();await wait();
check(document.getElementById('drillDialog').open,'dialog opens');
check(document.querySelectorAll('[name=drillNode]').length===8,'eight alarm choices');
check(document.querySelectorAll('[name=drillNode]:disabled').length===8,'all mode locks individual choices');
document.querySelector('[name=drillScope][value=selected]').click();
document.querySelectorAll('[name=drillNode]').forEach(i=>i.checked=['A2','A5'].includes(i.value));
document.querySelector('[name=drillNode]').dispatchEvent(new Event('change'));
document.getElementById('drillName').value='Evacuación de prueba';
document.getElementById('drillDuration').value='60';
document.getElementById('drillConfirmation').checked=true;
document.getElementById('drillForm').requestSubmit();await wait();
check(requests.find(r=>r.method==='POST').body.deviceCodes.join(',')==='A2,A5','selected alarm payload');
check(!document.getElementById('activeDrillPanel').hidden,'active panel shown');
check(audioStarts===1,'local sound restored');
check(document.getElementById('drillFields').disabled,'no overlapping execution');
document.getElementById('muteDrill').click();check(audioStops>=1,'mute local sound');
document.getElementById('listenDrill').click();await wait();check(audioStarts===2,'resume local sound');
document.getElementById('stopDrill').click();await wait();
check(requests.some(r=>r.method==='PATCH'&&r.body.action==='stop'),'stop request');
check(document.getElementById('activeDrillPanel').hidden,'active panel cleared');
check(!document.getElementById('drillFields').disabled,'form enabled after stop');
check(audioStops>=2,'sound stops with drill');
check(!document.getElementById('drillConfirmation').checked,'confirmation reset');
check(document.getElementById('drillHistory').textContent.includes('Finalizado'),'history updated');
check(document.getElementById('drillDialog').scrollWidth<=document.getElementById('drillDialog').clientWidth+1,'dialog has no horizontal overflow');
check(!uiErrors.length,uiErrors.join(';'));
document.querySelector('[name=drillScope][value=all]').click();
const result=document.createElement('pre');result.id='ui-test-result';result.textContent='PASS: selection, audio, start/stop, history, layout';document.body.append(result);
})().catch(error=>{const result=document.createElement('pre');result.id='ui-test-result';result.textContent='FAIL: '+error.stack;document.body.append(result);});`;
html = html.replace('</body>', `<script>${fixture}</script><script src="/sound.js"></script><script src="/drills.js"></script><script>${test}</script></body>`);
const server = http.createServer(async (req, res) => {
  const files = {'/style.css':'style.css', '/drills.js':'drills.js', '/sound.js':'sound.js', '/assets/plano.png':'assets/plano.png'};
  if (req.url === '/') {res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html);return;}
  const file = files[req.url];
  if (!file) {res.statusCode=404;res.end();return;}
  res.setHeader('Content-Type', file.endsWith('.css')?'text/css':file.endsWith('.js')?'text/javascript':'image/png');
  res.end(await fs.readFile(path.join(root,file)));
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
console.log(`UI fixture: http://127.0.0.1:${server.address().port}/`);
console.log("The page must show PASS in #ui-test-result. API and audio are simulated.");
