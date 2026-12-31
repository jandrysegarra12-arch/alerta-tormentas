// saludo de año nuevo: una vez por persona, y a quien tiene silencio le llega a las nueve
import { cargar, claves } from "./worker.mjs";
const m=await cargar(),ok=(n,c,x)=>console.log(c?"BIEN":"MAL ",n,c?"":JSON.stringify(x));
const b=x=>Buffer.from(x).toString("base64url"),te=new TextEncoder(),kp=await crypto.subtle.generateKey({name:"ECDH",namedCurve:"P-256"},true,["deriveBits"]),pub=new Uint8Array(await crypto.subtle.exportKey("raw",kp.publicKey)),auth=crypto.getRandomValues(new Uint8Array(16));
const hk=async(sal,ikm,info,n)=>new Uint8Array(await crypto.subtle.deriveBits({name:"HKDF",hash:"SHA-256",salt:sal,info},await crypto.subtle.importKey("raw",ikm,"HKDF",false,["deriveBits"]),n*8));
const abrir=async d=>{const sal=d.subarray(0,16),sp=d.subarray(21,86),c=d.subarray(86),k=await crypto.subtle.importKey("raw",sp,{name:"ECDH",namedCurve:"P-256"},false,[]),co=new Uint8Array(await crypto.subtle.deriveBits({name:"ECDH",public:k},kp.privateKey,256)),ikm=await hk(auth,co,Buffer.concat([te.encode("WebPush: info\0"),pub,sp]),32),cek=await hk(sal,ikm,te.encode("Content-Encoding: aes128gcm\0"),16),no=await hk(sal,ikm,te.encode("Content-Encoding: nonce\0"),12),t=new Uint8Array(await crypto.subtle.decrypt({name:"AES-GCM",iv:no},await crypto.subtle.importKey("raw",cek,"AES-GCM",false,["decrypt"]),c));return JSON.parse(Buffer.from(t.subarray(0,t.length-1)).toString())};
const kv={};for(let i=0;i<12;i++)kv["sub:p"+i]={endpoint:"https://falso/p"+i,p256dh:b(pub),auth:b(auth),lugares:["machala"],...(i>9&&{silencio:[22,6]})};
const hechos=new Set(),cuenta=[];
const env={...await claves(),ORIGEN:"https://x",DATOS:{get:async k=>kv[k]??null,put:async()=>{},list:async()=>({keys:Object.keys(kv).map(name=>({name,metadata:{silencio:kv[name].silencio}})),list_complete:true})},
 REPORTES:{prepare:q=>{let a=[];const p={bind:(...x)=>(a=x,p),all:async()=>({results:[]}),first:async()=>null,run:async()=>{if(!/IGNORE/.test(q))return{meta:{}};const n=!hechos.has(a[1]);hechos.add(a[1]);return{meta:{changes:n?1:0}}},get a(){return a}};return p},batch:async l=>{l.forEach(p=>cuenta.push(p.a));return[]}}};
env.YO={fetch:(u,o)=>m.default.fetch(new Request(u,o),env,{waitUntil(){}})};
let van=[];globalThis.fetch=async(u,o)=>{van.push({u:String(u).slice(14),ttl:o.headers.TTL,d:await abrir(Buffer.from(o.body))});return new Response("",{status:201})};console.log2=console.log;const cl=console.log,ce=console.error;
const corre=async(t,cron="3-59/10 * * * *")=>{van=[];console.log=()=>{};console.error=()=>{};await m.default.scheduled({scheduledTime:Date.parse(t),cron},env);console.log=cl;console.error=ce;return van};
await corre("2026-12-31T05:03:00Z");ok("un dia antes: nada",!van.length,van);
await corre("2027-01-01T04:53:00Z");ok("23:53: nada",!van.length,van);
await corre("2027-01-01T05:00:00Z","0 5 1 1 *");ok("00:00: a los 10 sin silencio, una vez cada uno",van.length===10&&new Set(van.map(x=>x.u)).size===10&&van.every(x=>x.ttl==="10800"),van);cl("  ",JSON.stringify(van[0].d));
ok("se cuenta aparte",cuenta.some(a=>a[1]==="aviso:saludo")&&!cuenta.some(a=>a[1]==="aviso:calle"),cuenta);
await corre("2027-01-01T05:03:00Z");ok("00:03: no repite",!van.length,van);
await corre("2027-01-01T14:03:00Z");ok("9:03: a los 2 con silencio",van.map(x=>x.u).sort().join()==="p10,p11",van);
await corre("2027-01-01T14:03:00Z");ok("no repite",!van.length,van);
await corre("2028-01-01T05:00:00Z","0 5 1 1 *");ok("el año siguiente: nada",!van.length,van);
