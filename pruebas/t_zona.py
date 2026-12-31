# zona activa y zona exterior de una tormenta
import sys; sys.path.insert(0, "vigia")
import numpy as np, analisis as a, vigia as v
from datetime import datetime as D,timedelta as TD,timezone as Z
from scipy import ndimage as ndi
print("grilla",a.ALTO,a.ANCHO,round(a.KM_PX,2)); t0=D(2026,12,26,4,0,tzinfo=Z.utc); la,lo=-3.2386,-79.83
def caso(n,frio,dx_km,rayo_dx=None,vel=30,tope=-55,corte=None):
    c,f=(float(x) for x in a.a_pixel(la,lo)); yy,xx=np.mgrid[0:a.ALTO,0:a.ANCHO]
    def im(h):
        d=vel*h/a.KM_PX; T=np.full((a.ALTO,a.ANCHO),5.0); r=np.hypot(yy-f,xx-(c-dx_km/a.KM_PX+d))*a.KM_PX
        if corte is None: T[r<130]=tope
        else: T[r<corte]=tope
        T[r<25]=frio; return ndi.gaussian_filter(T,2)
    ims=[(t0+TD(minutes=10*i-60),im(i/6-1)) for i in range(7)]
    R=np.array([[1.0,la,lo-rayo_dx/111.1]]*4) if rayo_dx is not None else np.empty((0,3))
    s=a.tormentas(ims,R); e=a.evaluar(s,ims[-1][1],R,la,lo,0,True); e["brote"]=False
    print(f"{n:34s}",e["nivel"],e.get("clase"),"eta",e["eta"],"activa",e.get("activa"),"grado",e.get("grado"),"|",*v.mensaje("El Guabo",e,t0,None)[1:]); return e
e=caso("encima con rayos",-75,0,3); assert e["nivel"]==3 and not e.get("clase") and e["grado"]==4
e=caso("exterior, activa viene",-75,85,85); assert e["clase"]=="exterior" and e["activa"]
e=caso("exterior, activa se aleja",-75,-85,-85); assert e["clase"]=="exterior" and not e["activa"]
e=caso("en camino completa",-75,60,60,corte=40); assert e["eta"] and not e.get("clase")
e=caso("sin rayos cerca, encima frio",-68,0); assert e["nivel"]==3 and e["grado"]==3
print("zona ok")
