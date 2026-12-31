// cuidado automatico: avisa al dueño si la app se detiene o si vence el permiso de GitHub
import { cargar, claves } from "./worker.mjs";
const m=await cargar(),ok=(n,c,x)=>console.log(c?"BIEN":"MAL ",n,c?"":JSON.stringify(x));
const ya=Date.parse("2027-02-27T15:03:00Z")/1000,H=s=>new Date((ya-s)*1000).toISOString(),R=(g,o)=>m.revisarGuardia(g,{ya,hora:H(300),estado:204,vence:null,...o}),V=d=>new Date((ya+d*86400-60)*1000).toISOString().slice(0,19).replace("T"," ")+" UTC";
let r=R({}, {});ok("normal: nada",!r.avisos.length&&!Object.keys(r.g).length,r);
r=R({}, {hora:H(2300)});ok("38 minutos: nada",!r.avisos.length,r);
r=R({}, {hora:H(2500)});ok("mas de 40 minutos: avisa y abre el panel",r.avisos.length===1&&r.g.caida===ya&&r.avisos[0].panel&&/instrucción para Gemini/.test(r.avisos[0].texto),r);console.log("  ",r.avisos[0]);
let q=R(r.g,{ya:ya+600,hora:H(2500)});ok("no repite a los 10 min",!q.avisos.length,q);
q=R({caida:ya-43200},{hora:H(50000)});ok("repite a las 12 h",q.avisos.length===1,q);
q=R({caida:ya-3600},{});ok("avisa que volvio",q.avisos.length===1&&!q.g.caida,q);console.log("  ",q.avisos[0]);
q=R({}, {ya:Date.parse("2027-02-27T08:03:00Z")/1000,hora:"2027-02-27T05:00:00Z"});ok("a las 3 am calla y no se pierde",!q.avisos.length&&!q.g.caida,q);
let g={},c=[];for(let d=40;d>=0.5;d-=0.5){const z=m.revisarGuardia(g,{ya,hora:H(300),estado:204,vence:V(d)});g=z.g;z.avisos.forEach(a=>c.push(a.texto.match(/\d+/)[0]))}ok("vencimiento: 30,14,7,3,1",c.join()==="30,14,7,3,1",c);
q=R({plazo:3},{vence:V(360)});ok("permiso nuevo limpia",!q.g.plazo,q);q=R({plazo:3},{});ok("sin vencimiento limpia",!q.g.plazo&&!q.avisos.length,q);
q=R({}, {estado:401});ok("permiso muerto avisa",q.avisos.length===1&&q.g.permiso===ya,q);q=R(q.g,{ya:ya+600,hora:H(-300),estado:401});ok("una vez al dia",!q.avisos.length,q);
q=R({}, {estado:401,hora:H(9000)});ok("caida y permiso: un solo aviso",q.avisos.length===1&&/permiso/.test(q.avisos[0].texto),q);
q=R({plazo:7,permiso:5},{estado:undefined});ok("GitHub sin respuesta no borra lo anotado",q.g.plazo===7&&q.g.permiso===5,q);
// arranque con un GitHub simulado
const env={GITHUB_TOKEN:"x",GITHUB_REPO:"a/b"},dia=new Date("2027-02-27T15:03:00Z");let l,on;
let rota=false;globalThis.fetch=async(u,o)=>{const k=u.split("/").pop(),ref=o.body&&JSON.parse(o.body).ref;l.push(ref||k);if(rota&&ref==="estable")return new Response("no se entiende",{status:422});if(k==="enable"){on=true;return new Response(null,{status:204})}return on?new Response("{}",{status:200,headers:{"github-authentication-token-expiration":"2027-12-25 05:00:00 UTC"}}):new Response("disabled",{status:422})};
l=[];on=false;q=await m.arrancar(env,dia);ok("apagada: enciende y reintenta",l.join()==="estable,anterior,enable,estable"&&q.estado===200&&q.vence,[l,q]);
l=[];on=true;await m.arrancar(env,dia);ok("normal: un solo pedido",l.join()==="estable",l);l=[];rota=true;q=await m.arrancar(env,dia);rota=false;ok("arranque roto en la estable: usa el de la anterior",l.join()==="estable,anterior"&&q.estado===200,l);
l=[];await m.arrancar(env,new Date("2027-02-27T09:03:00Z"));ok("4 am: confirma encendida",l.join()==="enable,estable",l);
// completo: solo a los equipos del dueño
const b=x=>Buffer.from(x).toString("base64url"),kp=await crypto.subtle.generateKey({name:"ECDH",namedCurve:"P-256"},true,["deriveBits"]),pub=b(await crypto.subtle.exportKey("raw",kp.publicKey)),sub=n=>({endpoint:"https://falso/"+n,p256dh:pub,auth:b(crypto.getRandomValues(new Uint8Array(16))),lugares:["machala"]});
const kv={estado:{hora:"2027-02-27T13:00:00Z"},duenos:["sub:yo"],"sub:yo":sub("yo"),"sub:otro":sub("otro")},pone=[],env2={...env,...await claves(),ORIGEN:"https://x",DATOS:{get:async k=>kv[k]??null,put:async(k,v)=>{pone.push(k);kv[k]=JSON.parse(v)},list:async()=>({keys:[],list_complete:true})},REPORTES:{prepare:()=>{const p={bind:()=>p,all:async()=>({results:[]}),first:async()=>null,run:async()=>({meta:{}})};return p},batch:async l=>l.map(()=>({results:[]}))}};
const van=[],f0=globalThis.fetch;globalThis.fetch=async(u,o)=>{if(String(u).startsWith("https://falso/")){van.push(u);return new Response("",{status:201})}return f0(u,o)};l=[];on=true;
console.error=(...a)=>console.log("   err",...a);
await m.default.scheduled({scheduledTime:+dia},env2);ok("llega solo al dueño",van.join()==="https://falso/yo"&&pone.join()==="guardia",[van,pone]);
await m.default.scheduled({scheduledTime:+dia+6e5},env2);ok("la siguiente no repite",van.length===1&&pone.length===1,[van,pone]);
