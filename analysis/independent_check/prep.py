import pandas as pd, numpy as np, json, sys
from shapely.geometry import shape
D='/mnt/user-data/uploads/law-impact-map/data/'
t=pd.read_csv(D+'namgu_title.csv',dtype=str,encoding='utf-8-sig')
g=json.load(open(D+'namgu_parcels.geojson'))
rows=[]
for f in g['features']:
    s=shape(f['geometry']); c=s.centroid
    lat0=35.84
    kx=111320*np.cos(np.radians(lat0)); ky=110540
    # area/perimeter in m (approx)
    from shapely.affinity import scale
    sm=scale(s,xfact=kx,yfact=ky,origin=(0,0))
    jm=f['properties']['jibun'].split()[-1] if ' ' in f['properties']['jibun'] else ''
    rows.append((f['properties']['pnu'],c.x*kx,c.y*ky,sm.area,sm.length,jm))
p=pd.DataFrame(rows,columns=['pnu','x','y','p_area','p_len','jimok']).drop_duplicates('pnu')
d=t.merge(p,on='pnu',how='left')
print(len(t),len(d),d.x.isna().sum(),'no parcel')
for c in ['tot_area','vl_rat_area','grnd_flr','ugrnd_flr','hhld_cnt','ho_cnt','fmly_cnt']: d[c]=pd.to_numeric(d[c],errors='coerce')
def yr(s):
    if not isinstance(s,str) or len(s)<8 or not s.isdigit(): return np.nan,np.nan
    y,m,dd=int(s[:4]),int(s[4:6]),int(s[6:8])
    if y<1900 or y>2026 or m<1 or m>12 or dd<1 or dd>31: return np.nan,np.nan
    return y, y+(m-1)/12+(dd-1)/365
yy=d.useapr_day.map(yr); d['year']=[a for a,b in yy]; d['yfrac']=[b for a,b in yy]
sc=d.strct_cd.fillna('')
def sgrp(c):
    if c=='' : return np.nan
    if c in('21','41','42') or c.startswith('3'): return 'RC강'
    if c.startswith('1'): return '조적'
    if c.startswith('5'): return '목조'
    return '그밖'
d['sgrp']=sc.map(sgrp)
apt=d.main_purps_cd.fillna('').str.startswith('02')
BASE=2026+11/12+15/365
def limit(r):
    if pd.isna(r.year) or pd.isna(r.sgrp): return np.nan
    if r.apt:
        if r.year>=1994: return 30
        if r.year>=1985: return 21+(r.year-1985)
        return 20
    return 30 if r.sgrp=='RC강' else 20
d['apt']=apt
d['limit']=d.apply(limit,axis=1)
d['old']=np.where(d.limit.isna(),np.nan,(d.yfrac+d.limit<=BASE).astype(float))
d['old30']=np.where(d.yfrac.isna(),np.nan,(d.yfrac+30<=BASE).astype(float))
print(d.old.notna().sum(),'labeled', d.old.mean(), 'unknown',d.old.isna().sum(), 'old30',d.old30.mean())
print(d.sgrp.value_counts(dropna=False).to_dict()); print(d.jimok.value_counts().head(6).to_dict())
d.to_pickle('out/d.pkl')
