# avisos de clases suspendidas y cortes de luz
import sys,os,json,io; os.environ.setdefault("APP_URL","http://x"); os.environ.setdefault("CLAVE_VIGIA","x"); sys.path.insert(0, "vigia"); sys.stdout.reconfigure(encoding='utf-8')
from datetime import datetime,timedelta,timezone,date
import comunicados as C, vigia as V
ok=lambda n,c,x='':print('BIEN' if c else 'MAL ',n,'' if c else x)
EC=C.EC; T=lambda *a:datetime(2026,12,*a,tzinfo=EC); C.time.sleep=lambda s:None
def cl(**k): return dict(dict(quien='utmach',estado='virtual',desde='2026-12-07',hasta='2026-12-07',jornada='matutina',motivo='lluvias',t='2026-12-07T06:00-05:00',pubs=2,seria=False,fuentes=[dict(de='Facebook',url='https://a',t='2026-12-07T06:00-05:00')]),**k)
# notificaciones
e,m=C.avisos(dict(clases=[cl()]),{},T(7,6,10)); ok('confirmado: avisa',len(e)==1 and e[0]['titulo']=='UTMACH: clases virtuales' and 'Hoy, lunes 7 de diciembre. Solo jornada matutina. Motivo: lluvias.' in e[0]['texto'],e); print('   ',e[0]['titulo'],'|',e[0]['texto'])
ok('una sola vez',C.avisos(dict(clases=[cl(pubs=5)]),m,T(7,6,20))[0]==[])
ok('una publicacion de redes: no avisa',C.avisos(dict(clases=[cl(pubs=1)]),{},T(7,6,10))[0]==[])
ok('un medio conocido basta',len(C.avisos(dict(clases=[cl(pubs=1,seria=True)]),{},T(7,6,10))[0])==1)
ok('amenaza en un titular: no avisa',C.avisos(dict(clases=[cl(quien='planteles',motivo='seguridad',pubs=1,seria=True)]),{},T(7,6,10))[0]==[])
ok('jornada pasada: no avisa',C.avisos(dict(clases=[cl()]),{},T(7,12,5))[0]==[])
tar=cl(jornada='vespertina y nocturna',t='2026-12-07T11:00-05:00'); e,_=C.avisos(dict(clases=[cl(),tar]),m,T(7,11,30)); ok('se extiende a la tarde: segundo aviso',len(e)==1 and 'jornadas vespertina y nocturna' in e[0]['texto'],e)
H=date(2026,12,7); ok('conviven mañana y tarde',len(C.actuales([cl(),tar],H))==2)
ok('gana el confirmado',[x['estado'] for x in C.actuales([cl(),cl(estado='suspendidas',jornada='toda',pubs=1,t='2026-12-07T08:00-05:00')],H)]==['virtual'])
ab=cl(desde='2026-12-07',hasta='',jornada='toda'); vu=cl(estado='presencial',desde='2026-12-09',hasta='',jornada='toda',t='2026-12-08T18:00-05:00')
ok('antes del regreso se ven los dos',len(C.actuales([ab,vu],date(2026,12,8)))==2); ok('el dia del regreso queda solo el regreso',[x['estado'] for x in C.actuales([ab,vu],date(2026,12,9))]==['presencial'])
ok('la suspension no reaparece',C.actuales([cl(desde='2026-12-07',hasta='2026-12-12',jornada='toda'),vu],date(2026,12,10))==[])
print('   ',C.frase(ab,H),C.frase(cl(hasta='2026-12-12',jornada='toda'),date(2026,12,6)),C.frase(vu,date(2026,12,8)))
# silencio y opciones
hora=lambda h,envios,**u:V.para(dict(dict(lugares=['machala'],preguntas=False,resumen=False),**u),envios,h)
av=[dict(tipo='clases',lugar='machala',nivel=2,titulo='t',texto='x')]; re_=[dict(av[0],repite=23)]
ok('normal',hora(6,av)==['clases']); ok('apagado',hora(6,av,clases=False)==[]); ok('otra ciudad',hora(6,av,lugares=['cuenca'])==[]); ok('en silencio espera',hora(23,av,silencio=[22,6])==[])
ok('al terminar el silencio llega',hora(6,re_,silencio=[22,6])==['clases']); ok('solo en esa hora',hora(7,re_,silencio=[22,6])==[]); ok('sin silencio no se repite',hora(6,re_)==[]); ok('si ya lo recibio no se repite',hora(6,[dict(av[0],repite=21)],silencio=[22,6])==[])
mm=C.avisos(dict(clases=[cl(desde='2026-12-08',hasta='2026-12-08')]),{},T(7,23,30))[1]; ok('pendientes de la noche',[x['repite'] for x in C.pendientes(mm,T(8,6,1))]==[23] and C.pendientes(mm,T(8,12,1))==[])
# luz
lz=lambda **k:dict(dict(tipo='corte',lugares=[dict(id='a',n='A'),dict(id='b',n='B')],t='2026-12-07T06:00-05:00',de='X',url='https://x',seria=False),**k)
r=C.luz_vigente([lz(),lz(tipo='repuesto',lugares=[dict(id='a',n='A')],t='2026-12-07T08:00-05:00')],T(7,9)); ok('vuelve en un barrio',[[y['id'] for y in x['lugares']] for x in r if x['tipo']=='corte']==[['b']],r)
ok('vuelve en toda la ciudad',not any(x['tipo']=='corte' for x in C.luz_vigente([lz(),lz(tipo='repuesto',lugares=[],t='2026-12-07T08:00-05:00')],T(7,9)))); ok('caduca a las 6 horas',C.luz_vigente([lz()],T(7,12,1))==[])
pr=lz(tipo='programado',fecha='2026-12-09',desde='08:00',hasta='12:00',seria=True); e,m=C.avisos(dict(luz=[pr]),{},T(7,9)); ok('corte programado avisa',len(e)==1 and e[0]['tipo']=='luz','x'); print('   ',e[0]['titulo'],'|',e[0]['texto']); ok('una vez',C.avisos(dict(luz=[pr]),m,T(7,10))[0]==[]); ok('de una cuenta cualquiera no avisa',C.avisos(dict(luz=[dict(pr,seria=False)]),{},T(7,9))[0]==[]); ok('corte de ahora no avisa',C.avisos(dict(luz=[lz(seria=True)]),{},T(7,9))[0]==[])
# lectura con la pagina de la UTMACH y respuestas malas
from PIL import Image
b=io.BytesIO(); Image.new('RGB',(3000,2000),'white').save(b,'PNG'); vio=[]
def pedir(u,**k):
    if 'google' in u: raise OSError('429')
    if '/posts' in u: return b'[]'
    if '/media' in u: return json.dumps([dict(date='2026-12-06T21:00:00',source_url='https://www.utmachala.edu.ec/portalwp/wp-content/uploads/Texto-del-p\u00e1rrafo.png'),dict(date='2026-12-06T21:00:00',source_url='https://malo.com/x.png')]).encode()
    vio.append(u); return b.getvalue()
C.sat.pedir=pedir
def api(r,d,malas=[0]):
    if r.endswith('leer'): return dict(texto='La UTMACH informa que las clases del lunes 7 de diciembre seran virtuales por las lluvias')
    malas[0]+=1
    if malas[0]==1: return dict(error='JSON',neuronas=10)
    return dict(respuesta=dict(publicaciones=[dict(n=0,quien='utmach',estado='virtual',desde='2026-12-07',hasta='',jornadas=[],motivo='lluvias'),dict(n=7),dict(n=0,quien='utmach',estado='virtual',desde='2031-01-01',hasta='',jornadas=[],motivo='otro')]),neuronas=50)
q=dict(vistas={},clases=[],luz=[]); C.google=lambda *a:[]; C.leer_clases(T(6,21,30),q,api)
ok('comunicado en imagen de la UTMACH',len(q['clases'])==1 and q['clases'][0]['seria'] and q['clases'][0]['hasta']=='2026-12-07' and len(vio)==1 and vio[0].isascii(),(q,vio)); ok('reintenta y cuenta el gasto',q['ia']['clases']['n']==60,q['ia'])
C.leer_clases(T(6,22),q,api); ok('no la lee dos veces',len(vio)==1 and q['clases'][0]['pubs']==1)
r=C.actualizar(T(6,22),dict(q,h_luz=T(6,21,59).isoformat()),lambda *a:dict(error='cuota')); ok('sin nada nuevo no gasta',r['h_clases'][:16]=='2026-12-06T22:00')
def rota(*a): raise OSError('x')
C.google=rota; r=C.actualizar(T(6,23),dict(clases=[cl()]),api); ok('si falla, conserva y reintenta',len(r['clases'])==1 and 'h_clases' not in r and 'h_luz' not in r)
r=C.actualizar(T(6,23),{},api,libre=False); ok('espera turno',r['ver']==[] and 'h_clases' not in r)
