import pandas as pd, numpy as np, json, warnings, time
warnings.filterwarnings('ignore')
from sklearn.neighbors import KDTree
from sklearn.ensemble import HistGradientBoostingClassifier as HGB, HistGradientBoostingRegressor as HGR, RandomForestClassifier as RF
from sklearn.linear_model import LogisticRegression
from sklearn.neural_network import MLPClassifier
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.impute import SimpleImputer
from sklearn.metrics import roc_auc_score, accuracy_score, f1_score, confusion_matrix
SEED=20261216; rng=np.random.RandomState(SEED)
d=pd.read_pickle('out/d.pkl'); d=d[d.x.notna()].reset_index(drop=True)
lab=d[d.old.notna()].reset_index(drop=True); unk=d[d.old.isna()].reset_index(drop=True)
print('labeled',len(lab),'unknown',len(unk),'old rate',round(lab.old.mean(),4))
GRID=250
cell=(np.floor(lab.x/GRID).astype(int).astype(str)+'_'+np.floor(lab.y/GRID).astype(int).astype(str)).values
cells=np.unique(cell); perm=rng.permutation(len(cells)); fc={cells[i]:k%5 for k,i in enumerate(perm)}
fold_sp=np.array([fc[c] for c in cell]); fold_rd=rng.randint(0,5,len(lab))
purp=lab.main_purps_cd.fillna('').str[:2]; top=purp.value_counts().index[:12]
def base_feats(df):
    X=pd.DataFrame({'area_log':np.log1p(df.tot_area.fillna(0)),'grnd':df.grnd_flr,'ugrnd':df.ugrnd_flr,'hhld':df.hhld_cnt.fillna(0)+df.fmly_cnt.fillna(0),'ho':df.ho_cnt.fillna(0),
      'p_area_log':np.log1p(df.p_area),'p_shape':df.p_len/np.sqrt(df.p_area.clip(lower=1)),'far':df.tot_area.fillna(0)/df.p_area.clip(lower=1),'main':(df.main_atch=='주건축물').astype(int)})
    pc=df.main_purps_cd.fillna('').str[:2]
    for c in top: X['pu_'+c]=(pc==c).astype(int)
    return X
def nb_feats(tr,q,same):
    """tr: train frame with labels; q: query frame. same=True → exclude self (index-aligned)."""
    txy=tr[['x','y']].values; tree=KDTree(txy); qxy=q[['x','y']].values
    k=9 if same else 8
    dist,idx=tree.query(qxy,k=k)
    if same: dist,idx=dist[:,1:],idx[:,1:]
    o=tr.old.values[idx]; yr=tr.year.values[idx]; sg=tr.sgrp.astype(object).to_numpy(); ms=(sg[idx]=='조적'); rc=(sg[idx]=='RC강')
    out={'nb8_old':o.mean(1),'nb8_year':np.nanmedian(yr,1),'nb8_mason':ms.mean(1),'nb8_rc':rc.mean(1),'nb8_dist':dist.mean(1)}
    for r in (50,100):
        ind=tree.query_radius(qxy,r=r)
        oo=[];nn=[];yy=[]
        for i,ix in enumerate(ind):
            if same: ix=ix[ix!=i]
            nn.append(len(ix)); oo.append(tr.old.values[ix].mean() if len(ix) else np.nan); yy.append(np.nanmedian(tr.year.values[ix]) if len(ix) else np.nan)
        out[f'r{r}_old']=oo; out[f'r{r}_n']=nn; out[f'r{r}_year']=yy
    return pd.DataFrame(out)
B=base_feats(lab)
def build(fold):
    Xs=[None]*5
    for k in range(5):
        tr=lab[fold!=k].reset_index(drop=True); te=lab[fold==k].reset_index(drop=True)
        Xtr=pd.concat([B[fold!=k].reset_index(drop=True),nb_feats(tr,tr,True)],axis=1)
        Xte=pd.concat([B[fold==k].reset_index(drop=True),nb_feats(tr,te,False)],axis=1)
        Xs[k]=(Xtr,Xte)
    return Xs
t0=time.time(); XS={'sp':build(fold_sp),'rd':build(fold_rd)}; print('feats',round(time.time()-t0),'s')
y=lab.old.values.astype(int)
MODELS={'로지스틱':lambda:make_pipeline(SimpleImputer(strategy='median'),StandardScaler(),LogisticRegression(max_iter=500)),
 '랜덤포레스트':lambda:make_pipeline(SimpleImputer(strategy='median'),RF(n_estimators=200,min_samples_leaf=3,n_jobs=2,random_state=SEED)),
 '부스팅':lambda:HGB(max_iter=300,learning_rate=0.05,random_state=SEED),
 '신경망':lambda:make_pipeline(SimpleImputer(strategy='median'),StandardScaler(),MLPClassifier((128,64),max_iter=80,early_stopping=True,random_state=SEED))}
def cv(fold,Xs,mk,cols=None):
    p=np.zeros(len(lab)); aucs=[]
    for k in range(5):
        Xtr,Xte=Xs[k]
        if cols is not None: Xtr,Xte=Xtr[cols],Xte[cols]
        m=mk().fit(Xtr,y[fold!=k]); pk=m.predict_proba(Xte)[:,1]; p[fold==k]=pk; aucs.append(roc_auc_score(y[fold==k],pk))
    return p,aucs
res={}
def summ(name,p,aucs):
    hi=p>=0.9
    res[name]={'auc':round(roc_auc_score(y,p),4),'auc_fold':[round(a,4) for a in aucs],'auc_sd':round(float(np.std(aucs)),4),'acc':round(accuracy_score(y,p>=0.5),4),'p90_n':int(hi.sum()),'p90_old':round(float(y[hi].mean()),4) if hi.any() else None}
    print(name,res[name])
# baselines
p=np.full(len(lab),y.mean()); res['전부 노후로 찍기']={'auc':0.5,'acc':round(float(y.mean()),4)}; print('전부 노후',res['전부 노후로 찍기'])
pk=np.zeros(len(lab)); a=[]
for k in range(5):
    pk[fold_sp==k]=XS['sp'][k][1]['nb8_old'].values; a.append(roc_auc_score(y[fold_sp==k],pk[fold_sp==k]))
summ('이웃 8동 비율',pk,a)
P={}
for n,mk in MODELS.items():
    t0=time.time(); p,a=cv(fold_sp,XS['sp'],mk); P[n]=p; summ(n+' (격자)',p,a); print('  ',round(time.time()-t0),'s')
p,a=cv(fold_rd,XS['rd'],MODELS['부스팅']); summ('부스팅 (무작위 분할)',p,a)
allc=list(XS['sp'][0][0].columns); nbc=[c for c in allc if c.startswith(('nb8','r50','r100'))]; shp=['p_area_log','p_shape','far']
for nm,cols in [('이웃 통계 제외',[c for c in allc if c not in nbc]),('필지 모양 제외',[c for c in allc if c not in shp]),('이웃 통계만',nbc)]:
    p,a=cv(fold_sp,XS['sp'],MODELS['부스팅'],cols); summ('부스팅: '+nm,p,a)
pb=P['부스팅']
res['confusion_0.5']=confusion_matrix(y,pb>=0.5).tolist()
bins=np.linspace(0,1,11); cal=[]
for i in range(10):
    m=(pb>=bins[i])&(pb<bins[i+1] if i<9 else pb<=1)
    cal.append([round(bins[i],1),int(m.sum()),round(float(y[m].mean()),4) if m.any() else None])
res['calibration']=cal
# conformal (cross, 90%)
cov=[];sing=[];both=[];empty=[];correct_sing=[]
for k in range(5):
    Xtr,Xte=XS['sp'][k]; ytr=y[fold_sp!=k]; ctr=cell[fold_sp!=k]; uc=np.unique(ctr); r2=np.random.RandomState(k).permutation(len(uc)); calc=set(uc[r2[:len(uc)//4]])
    isc=np.array([c in calc for c in ctr])
    m=HGB(max_iter=300,learning_rate=0.05,random_state=SEED).fit(Xtr[~isc],ytr[~isc])
    pc=m.predict_proba(Xtr[isc]); s=1-pc[np.arange(isc.sum()),ytr[isc]]; q=np.quantile(s,min(1,np.ceil((len(s)+1)*0.9)/len(s)))
    pt=m.predict_proba(Xte); S=(1-pt)<=q; yt=y[fold_sp==k]
    cov.append(S[np.arange(len(yt)),yt].mean()); n1=S.sum(1)
    sing.append((n1==1).sum()); both.append((n1==2).sum()); empty.append((n1==0).sum()); correct_sing.append((S[np.arange(len(yt)),yt]&(n1==1)).sum())
res['conformal90']={'coverage':round(float(np.mean(cov)),4),'단정':int(sum(sing)),'단정 중 맞음':int(sum(correct_sing)),'보류(둘 다)':int(sum(both)),'빈 집합':int(sum(empty))}
print('conformal',res['conformal90'])
# importance (permutation on one spatial fold)
from sklearn.inspection import permutation_importance
Xtr,Xte=XS['sp'][0]; m=HGB(max_iter=300,learning_rate=0.05,random_state=SEED).fit(Xtr,y[fold_sp!=0])
pi=permutation_importance(m,Xte,y[fold_sp==0],scoring='roc_auc',n_repeats=5,random_state=SEED,n_jobs=2)
imp=sorted(zip(Xte.columns,pi.importances_mean),key=lambda t:-t[1])[:8]; res['importance']=[[a,round(float(b),4)] for a,b in imp]; print(res['importance'])
# worst errors
err=np.abs(pb-y); w=np.argsort(-err)[:10]
res['worst']=[{'addr':lab.plat_plc[i],'용도':lab.main_purps_nm[i],'구조':lab.strct_nm[i],'승인':lab.useapr_day[i],'실제노후':int(y[i]),'추정':round(float(pb[i]),3),'이웃노후':round(float(pk[i]),2)} for i in w]
np.save('out/pb.npy',pb); np.save('out/y.npy',y)
# (b) structure 3-class, (c) year quantiles
s=lab.sgrp.astype(object).where(lab.sgrp.isin(['조적','RC강','목조']),'목조').to_numpy()
ps=np.empty(len(lab),dtype=object); base=np.empty(len(lab),dtype=object)
for k in range(5):
    Xtr,Xte=XS['sp'][k]; m=HGB(max_iter=300,learning_rate=0.05,random_state=SEED).fit(Xtr,s[fold_sp!=k]); ps[fold_sp==k]=m.predict(Xte)
    base[fold_sp==k]=np.where(Xte.nb8_mason.values>=Xte.nb8_rc.values,'조적','RC강')
res['구조 분류']={'정확도':round(accuracy_score(s,ps),4),'macroF1':round(f1_score(s,ps,average='macro'),4),'기준선(이웃 다수) 정확도':round(accuracy_score(s,base),4),'다수 범주 비율':round(float((s=='조적').mean()),4)}
yr=lab.yfrac.values; q={}
for qq in (0.1,0.5,0.9):
    pr=np.zeros(len(lab))
    for k in range(5):
        Xtr,Xte=XS['sp'][k]; pr[fold_sp==k]=HGR(loss='quantile',quantile=qq,max_iter=300,learning_rate=0.05,random_state=SEED).fit(Xtr,yr[fold_sp!=k]).predict(Xte)
    q[qq]=pr
bm=np.zeros(len(lab))
for k in range(5): bm[fold_sp==k]=XS['sp'][k][1]['nb8_year'].fillna(np.nanmedian(yr)).values
res['연도 추정']={'중앙값 절대오차(년)':round(float(np.median(np.abs(q[0.5]-yr))),2),'평균 절대오차(년)':round(float(np.mean(np.abs(q[0.5]-yr))),2),'기준선(이웃 중앙값) 평균 절대오차':round(float(np.mean(np.abs(bm-yr))),2),'10~90% 구간 포함률':round(float(((yr>=q[0.1])&(yr<=q[0.9])).mean()),4),'구간 폭 중앙값(년)':round(float(np.median(q[0.9]-q[0.1])),1)}
print(res['구조 분류']); print(res['연도 추정'])
res['n']={'labeled':len(lab),'unknown':len(unk),'old_rate':round(float(y.mean()),4),'cells':len(cells)}
json.dump(res,open('out/res.json','w'),ensure_ascii=False,indent=1)
