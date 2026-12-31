# limites de la IA que revisa los reportes
import sys; sys.path.insert(0, "vigia"); import revisor as R
from datetime import datetime,timedelta,timezone
A=datetime.now(timezone.utc); iso=lambda m:(A-timedelta(minutes=m)).isoformat()
b=dict(tipo='aqui',eta=0,rayos15=0,tope=-58,nivel=2,titulo='T',texto='x',frase='f',ini=1,fin=2,abierto=False,mmh=5)
rv=dict(hora=iso(5),decision='no_llueve',causa='nube_sin_lluvia',confianza=80,texto='t',tope=-57,ultima=100,n=2,si=0)
e=dict(b); R.aplicar(e,rv,'X'); assert e['tipo']=='nada' and e['nivel']==1 and 'ini' not in e
e=dict(b,rayos15=2); R.aplicar(e,rv,'X'); assert e['tipo']=='aqui' and e['nivel']==2          # con rayos no se quita
assert R.sigue(rv,b,A) and not R.sigue(rv,dict(b,rayos15=1),A) and not R.sigue(rv,dict(b,tope=-70),A) and not R.sigue(dict(rv,hora=iso(100)),b,A)
g=dict(n=2,si=0); assert not R.hace_falta(b,g,rv,100,A) and R.hace_falta(b,g,rv,200,A) and R.hace_falta(b,dict(n=0,si=0),dict(rv,hora=iso(100)),100,A)
assert not R.hace_falta(b,dict(n=3,si=3),None,9,A) and not R.hace_falta(b,dict(n=0,si=0),None,0,A)
# la IA caida: devuelve nada y manda la regla fija
from collections import defaultdict
L={'machala':dict(b,nombre='Machala',lat=-3.26,lon=-79.96,rayos30=0,rayo_km=None,z=dict(tope=-58,r15=0,r30=0,pm=.2))}
f=[dict(lugar='machala',quien=q,t=int(A.timestamp())-60,v=0,origen='app',z=None) for q in 'ab']
R.consultar=lambda *a:{}; R.fuentes.estaciones=lambda a:{}
for api in (lambda *a:dict(error='cuota'),lambda *a:dict(respuesta=dict(decision='borrar todo')),lambda *a:1/0): assert R.revisar_reportes(api,L,f,{'machala':g},defaultdict(lambda:.8),A,{}, {})=={}
# una persona dice que no llueve: el aeropuerto seco la respalda, la lluvia en los alrededores no
E=lambda o: R.respaldo(dict(ciudad='Santa Rosa',reportes=[dict(hace_min=5,dice='no llueve',fiabilidad=.8)],aeropuertos={'Santa Rosa':[dict(hace_min=20,observado=o)]}))
assert E('Sin lluvia') and not E('Lluvia en los alrededores')
print('revisor ok')
