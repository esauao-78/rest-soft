import json,sys,os,glob
from multiprocessing import Pool
P=1e5
def simp(pts,tol):
    keep=[False]*len(pts);keep[0]=keep[-1]=True;st=[(0,len(pts)-1)]
    while st:
        a,b=st.pop()
        ax,ay=pts[a];dx,dy=pts[b][0]-ax,pts[b][1]-ay;L=dx*dx+dy*dy;m=-1;k=0
        for i in range(a+1,b):
            x,y=pts[i][0]-ax,pts[i][1]-ay
            t=max(0,min(1,(x*dx+y*dy)/L)) if L else 0
            d=(x-t*dx)**2+(y-t*dy)**2
            if d>m:m=d;k=i
        if m>tol*tol:keep[k]=True;st+=[(a,k),(k,b)]
    return [p for p,q in zip(pts,keep) if q]
def area(r): return abs(sum(a[0]*b[1]-b[0]*a[1] for a,b in zip(r,r[1:])))/2
def work(f):
    out={};bad=0
    for ft in json.load(open(f,encoding='utf-8'))['features']:
        c=ft['properties'].get('d_codigo') or ft['properties'].get('d_cp')
        g=ft['geometry']
        try: c='%05d'%int(c)
        except Exception: bad+=1;continue
        if not g: bad+=1;continue
        polys=[g['coordinates']] if g['type']=='Polygon' else g['coordinates']
        rings=[[(p[0],p[1]) for p in q[0]] for q in polys]
        out.setdefault(c,[]).extend(rings)
    res={}
    for c,rs in out.items():
        rs=[r for r in rs if len(r)>3]
        if not rs: bad+=1;continue
        big=max(map(area,rs))
        enc=[]
        for r in rs:
            if area(r)<big*.01: continue
            xs=[p[0] for p in r];ys=[p[1] for p in r]
            size=max(max(xs)-min(xs),max(ys)-min(ys))
            s=simp(r,max(.00008,size*.012))
            if len(s)<4: s=simp(r,0) if len(r)<12 else simp(r,size*.004)
            flat=[];px=py=0
            for x,y in s[:-1]:
                a,b=round(y*P),round(x*P);flat+=[a-px,b-py];px,py=a,b
            enc.append(flat)
        res[c]=enc
    return os.path.basename(f),res,bad
if __name__=='__main__':
    src,dst=sys.argv[1:];allc={}
    with Pool(4) as p:
        for n,r,b in p.imap_unordered(work,sorted(glob.glob(src+'/*.geojson'),key=os.path.getsize,reverse=True)):
            print(n,len(r),'bad',b)
            for c,e in r.items(): allc.setdefault(c,[]).extend(e)
    g={}
    for c in sorted(allc): g.setdefault(c[:2],{})[c]=allc[c]
    for k,v in g.items(): open(f'{dst}/{k}.json','w',newline='\n').write(json.dumps(v,separators=(',',':')))
    print(len(allc),'82120' in allc,'82190' in allc,allc.get('82190'))
