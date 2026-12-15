import pandas as pd, numpy as np, json, warnings, sys
warnings.filterwarnings('ignore')
from sklearn.neighbors import KDTree
from sklearn.ensemble import HistGradientBoostingClassifier as HGB
SEED=20261216; rng=np.random.RandomState(SEED)
d=pd.read_pickle('out/d.pkl'); d=d[d.x.notna()].reset_index(drop=True)
lab=d[d.old.notna()].reset_index(drop=True)
GRID=250
cell=(np.floor(lab.x/GRID).astype(int).astype(str)+'_'+np.floor(lab.y/GRID).astype(int).astype(str)).values
cells=np.unique(cell); perm=rng.permutation(len(cells)); fc={cells[i]:k%5 for k,i in enumerate(perm)}
fold=np.array([fc[c] for c in cell]); y=lab.old.values.astype(int)
purp=lab.main_purps_cd.fillna('').str[:2]; top=purp.value_counts().index[:12]
def base_feats(df):
    X=pd.DataFrame({'area_log':np.log1p(df.tot_area.fillna(0)),'grnd':df.grnd_flr,'ugrnd':df.ugrnd_flr,'hhld':df.hhld_cnt.fillna(0)+df.fmly_cnt.fillna(0),'ho':df.ho_cnt.fillna(0),
      'p_area_log':np.log1p(df.p_area),'p_shape':df.p_len/np.sqrt(df.p_area.clip(lower=1)),'far':df.tot_area.fillna(0)/df.p_area.clip(lower=1),'main':(df.main_atch=='주건축물').astype(int)})
    pc=df.main_purps_cd.fillna('').str[:2]
    for c in top: X['pu_'+c]=(pc==c).astype(int)
    return X
B=base_feats(lab).values
def nb(tr_idx,q_idx,same):
    tree=KDTree(lab[['x','y']].values[tr_idx]); k=9 if same else 8
    dist,idx=tree.query(lab[['x','y']].values[q_idx],k=k)
    if same: dist,idx=dist[:,1:],idx[:,1:]
    return np.c_[y[tr_idx][idx].mean(1),dist.mean(1)]
mk=lambda:HGB(max_iter=300,learning_rate=0.05,random_state=SEED)
def run(variant,alpha=0.1,mondrian=False):
    cov=[];n1=[];ok1=[];n2=[];n0=[];covc={0:[],1:[]};cnt={0:0,1:0}
    for k in range(5):
        tr=np.where(fold!=k)[0]; te=np.where(fold==k)[0]
        uc=np.unique(cell[tr]); r=np.random.RandomState(k).permutation(len(uc)); calc=set(uc[r[:len(uc)//4]])
        isc=np.array([c in calc for c in cell[tr]]); fit=tr[~isc]; cal=tr[isc]
        if variant=='leak':      # 옛 방식: 보정 행의 이웃에 같은 격자 정답이 섞임
            Xf=np.c_[B[tr],nb(tr,tr,True)][~isc]; Xc=np.c_[B[tr],nb(tr,tr,True)][isc]; Xt=np.c_[B[te],nb(tr,te,False)]
        elif variant=='fixed':   # 보정 행도 시험 행과 같은 조건(자기 격자 정답 없음)
            Xf=np.c_[B[fit],nb(fit,fit,True)]; Xc=np.c_[B[cal],nb(fit,cal,False)]; Xt=np.c_[B[te],nb(fit,te,False)]
        else:                    # 이웃 통계 제외(채택 모델)
            Xf,Xc,Xt=B[fit],B[cal],B[te]
        m=mk().fit(Xf,y[fit]); pc=m.predict_proba(Xc); pt=m.predict_proba(Xt); yt=y[te]
        s=1-pc[np.arange(len(cal)),y[cal]]
        if mondrian:
            q=np.array([np.quantile(s[y[cal]==c],min(1,np.ceil(((y[cal]==c).sum()+1)*(1-alpha))/(y[cal]==c).sum())) for c in (0,1)])
        else:
            q=np.repeat(np.quantile(s,min(1,np.ceil((len(s)+1)*(1-alpha))/len(s))),2)
        S=(1-pt)<=q[None,:]; hit=S[np.arange(len(yt)),yt]; n=S.sum(1)
        cov.append(hit.mean()); n1.append((n==1).sum()); ok1.append((hit&(n==1)).sum()); n2.append((n==2).sum()); n0.append((n==0).sum())
        for c in (0,1): covc[c].append(hit[yt==c].sum()); cnt[c]+=(yt==c).sum()
    N=len(lab)
    return {'포함률':round(float(np.average(cov,weights=[(fold==k).sum() for k in range(5)])),4),'겹별':[round(float(c),3) for c in cov],
            '노후 아님 포함률':round(sum(covc[0])/cnt[0],4),'노후 포함률':round(sum(covc[1])/cnt[1],4),
            '단정':int(sum(n1)),'단정 중 맞음':int(sum(ok1)),'단정 정확도':round(sum(ok1)/max(1,sum(n1)),4),'보류':int(sum(n2)),'빈 집합':int(sum(n0)),'단정 비율':round(sum(n1)/N,4)}
res={}
for v in ('leak','fixed','nonb'):
    for mo in (False,True):
        key=v+('_mondrian' if mo else ''); res[key]=run(v,mondrian=mo); print(key,res[key],flush=True)
res['nonb_95']=run('nonb',alpha=0.05); print('nonb_95',res['nonb_95'])
json.dump(res,open('conf/res_conf.json','w'),ensure_ascii=False,indent=1)
